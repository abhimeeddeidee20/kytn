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

