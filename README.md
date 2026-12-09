# kytn-content-archive

Stable-ID inventory, migration, validation, and catalog tooling for an archived
Markdown corpus of 500 articles with mixed CJK filename conventions.

The repository keeps the corpus in `content/articles/`, maps every archived
root-level filename to a deterministic ASCII ID in `config/manifest.json`, and
provides reusable core modules for reading, parsing, metadata normalization,
validation, diagnostics, catalog indexing, and incremental hash caching.

- **Runtime:** Node.js >= 20 (no third-party dependencies)
- **Package version:** 0.7.0
- **Manifest format:** v1 (`config/manifest.json`, 500 entries)
- **Catalog format:** v1 (`config/catalog.json`, generated)

> The archived articles are historical snapshots retained for integrity and
> traceability; their content is not endorsement or guidance of any kind.

## Quickstart

```bash
# 1. Inspect the migrated corpus without changing any files
npm run inventory:dry-run
npm run inventory:verify

# 2. Validate the current layout against config/manifest.json
npm run index:dry-run

# 3. Run the test suite (and coverage gate)
npm test
npm run test:coverage
```

For a fresh root-level corpus (files named `<YYYY title>--<source>.md` in the
repository root), run `npm run inventory` once to move them into
`content/articles/` and write `config/manifest.json`. On an already migrated
checkout, prefer `--dry-run` / `--verify` — do not re-run the destructive
migration command.

## Command reference

| Command | Purpose | Writes files |
| --- | --- | --- |
| `npm run inventory` | Move root-level `.md` files into `content/articles/` and write `config/manifest.json` | Yes |
| `npm run inventory:dry-run` | Preview the migration count without changing files | No |
| `npm run inventory:verify` | Check paths, checksums, leftovers, and untracked files | No |
| `npm run index` | Build `config/catalog.json` and `config/index-cache.json` | Yes |
| `npm run index:dry-run` | Compute catalog statistics without persisting outputs | No |
| `npm test` | Run all unit and CLI tests via `node --test` | No |
| `npm run test:coverage` | Enforce line/branch/function coverage thresholds | No |
| `npm run test:ci` | Run tests, coverage, and `index:dry-run` together | No |

Each CLI also accepts explicit flags:

```bash
node scripts/inventory-content.mjs [--dry-run] [--verify] [--root <dir>] [--help]
node scripts/generate-index.mjs [--root <dir>] [--force] [--dry-run] \
  [--catalog <path>] [--cache <path>] [--help]
node scripts/generate-migration-map.mjs
```

`--dry-run` and `--verify` are mutually exclusive for `inventory-content.mjs`;
unknown flags and missing option values exit with code `1`.
[Full command reference →](docs/usage.md)

## Repository layout

```text
config/
  content-schema.json     Frontmatter fields, patterns, and constraints
  manifest.json           500 stable ID -> old/new path + SHA-256 records
  validation-rules.json   Limits, link policy, filename policy, diagnostic catalog
content/articles/         Normalized article corpus (art-<12 hex>.md)
docs/
  usage.md                Command reference, API guide, validation tables
  troubleshooting.md      Error codes, diagnostics, and recovery recipes
  contributing.md         Development workflow and PR checklist
  migration-map.md        Generated 500-row old-to-new path lookup table
scripts/
  inventory-content.mjs   Migration CLI
  generate-index.mjs      Catalog index CLI
  generate-migration-map.mjs
  lib/                    errors, ids, manifest, migration helpers
src/core/
  reader/                 Raw I/O and frontmatter splitting
  parser/                 Corpus filename parsing (3 pattern families)
  metadata/               Schema loading, normalization, serialization
  validator/              Document/filename/date/link validation
  diagnostics/            Rule catalog and diagnostic records
  catalog/                Slug generation, duplicate groups, catalog build
  hash-cache/             SHA-256 incremental cache and diffing
test/                     CLI and library unit tests
tests/fixtures/           valid/, invalid/, edge-cases/ corpus samples
```

## Validation at a glance

| Area | Key limits / rules | Configuration |
| --- | --- | --- |
| File size | `maxFileBytes` 1,048,576; `maxFileChars` 1,000,000 | `config/validation-rules.json` |
| Names | `maxFilenameLength` 240; `maxTitleLength` 300; `maxSlugLength` 200 | `config/validation-rules.json` |
| Years | `minYear` 1900, `maxYear` 2100; ISO dates checked as real calendar dates | `config/validation-rules.json` |
| Tags | `maxTags` 32, unique trimmed strings of 1–64 chars | `config/content-schema.json` |
| Links | Allow `https`, `http`, `mailto`, relative; block `javascript`, `data`, `vbscript`, `file`, `ftp`, protocol-relative, control/encoded chars, `maxLinkLength` 2048 | `linkPolicy` |
| Filenames | `<YYYY >title--source.md`, `YYYYtitle--source.md`, or `title--source.md`; ASCII `.md` | `filenamePolicy` |

Every problem is reported as a diagnostic with a stable `VAL-*` rule ID, path,
optional line/column, and remediation text. Typed `InventoryError` instances
carry machine-readable codes such as `INVALID_INPUT`, `UNSAFE_PATH`,
`INVALID_MANIFEST`, `CHECKSUM_MISMATCH`, `TARGET_CONFLICT`, and `INVALID_CACHE`.

[Validation tables and error mapping →](docs/usage.md#validation-reference)
[Troubleshooting →](docs/troubleshooting.md)

## Migration map

`docs/migration-map.md` lists all 500 baseline articles with their ID, original
root filename, managed path, parsed title and source, and the first 12 hex digits
of the body SHA-256. It is generated from `config/manifest.json` by
`node scripts/generate-migration-map.mjs` and should be regenerated whenever the
manifest changes.

Stable IDs are derived from `sha256(NFKC + whitespace-collapsed + lowercased
old_path)` with the `art-` prefix and 12 hex characters, so renaming or
reordering files never changes an existing ID.

## Documentation

- [Usage, commands, and validation reference](docs/usage.md)
- [Troubleshooting and recovery](docs/troubleshooting.md)
- [Contributing workflow](docs/contributing.md)
- [Migration map](docs/migration-map.md)
- [Release history](CHANGELOG.md)

## License

Internal archive tooling; distribution and reuse follow the repository's
governance and the origins of the archived material.
