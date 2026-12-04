# Contributing

Thank you for improving `kytn-content-archive`. This project has no runtime
dependencies; contributions should preserve deterministic output, strict path
handling, and actionable error messages.

## Local setup

```bash
git clone <repository-url>
cd kytn-content-archive
node --version          # >= 20 required
npm test
npm run inventory:verify
npm run index:dry-run
```

Do not run `npm run inventory` on a migrated checkout: it moves root-level
`.md` files into `content/articles/`. Use `--dry-run` and `--verify` for checks.

## Architecture boundaries

The pipeline is intentionally layered so each stage can be tested in memory:

```text
scripts/ (CLI + arg parsing, typed errors)
  └─ scripts/lib/ (IDs, manifest, migration orchestration)
       └─ src/core/reader/     raw I/O, path containment, frontmatter split
            └─ src/core/parser/     corpus filename families
                 └─ src/core/metadata/   schema, normalization, serialization
                      └─ src/core/validator/ + diagnostics/ + links/
                           └─ src/core/hash-cache/ + catalog/
```

Guidelines:

- Keep filesystem I/O in `reader/`, `hash-cache/`, `catalog/`, and
  `scripts/lib/migration.mjs`; core parsers and validators should accept plain
  strings and objects.
- Throw `InventoryError` with a code from `ERROR_CODES` for machine-readable
  failures; emit `VAL-*` diagnostics from `src/core/diagnostics/index.mjs` for
  per-document findings.
- Never silently truncate identifiers, slugs, or titles. Reject over-limit
  values instead.
- Sort entries and serialize JSON with stable key order so repeated runs are
  byte-identical.
- Validate all relative paths with `assertSafeRelativePath` before I/O.

## Adding or changing validation rules

1. Add the rule to `config/validation-rules.json` with `severity`, `category`,
   `title`, `message`, and `remediation`.
2. Implement the check in the appropriate `src/core/validator/` module and emit
   the diagnostic via `createDiagnostic`.
3. Add a fixture under `tests/fixtures/valid/`, `invalid/`, or `edge-cases/`,
   plus unit tests asserting the exact `ruleId` and remediation.
4. Update the diagnostic tables in `docs/usage.md` and
   `docs/troubleshooting.md`, and note the change in `CHANGELOG.md`.

To avoid committing a >1 MiB fixture, generate oversized documents in memory
using `limits.maxFileBytes` (see `tests/fixtures/edge-cases/README.md`).

## Updating the manifest or migration map

- `config/manifest.json` is v1 and must stay in sync with
  `content/articles/` (`npm run inventory:verify`).
- After any manifest change, regenerate documentation with
  `node scripts/generate-migration-map.mjs` and confirm the row count matches
  `manifest.count`.
- Stable IDs are derived from normalized `old_path`; never hand-edit an ID
  without updating its `new_path`, title, and diagnostics references.

## Documentation and changelog requirements

Every user-visible change should update the matching docs:

| Change | Docs to update |
| --- | --- |
| New CLI flag or command | `README.md`, `docs/usage.md` |
| New validation rule or limit | `docs/usage.md`, `docs/troubleshooting.md` |
| New error code or failure mode | `docs/troubleshooting.md` |
| New module or exported API | `docs/usage.md` |
| Manifest or path changes | `docs/migration-map.md` (generated) |
| Any release-worthy change | `CHANGELOG.md` under the current version and `package.json` version |

`tests/unit/docs.test.mjs` verifies that documented commands, rules, error
codes, and manifest IDs stay consistent with the repository configuration.

## Pull request checklist

- [ ] `npm test` passes, including new tests for the changed behavior.
- [ ] `npm run test:coverage` meets the thresholds (70% lines / 50% branches / 70% functions).
- [ ] `npm run index:dry-run` and `npm run inventory:verify` pass.
- [ ] New error paths use `InventoryError` + `ERROR_CODES` or `VAL-*` diagnostics.
- [ ] README, `docs/`, and `CHANGELOG.md` updated where relevant.
- [ ] No generated cache (`config/index-cache.json`), large fixture, or
      unrelated article content modified.
- [ ] Commit messages and changelog dates follow ISO `YYYY-MM-DD`.

## Release process

1. Bump `version` in `package.json`.
2. Consolidate the version section in `CHANGELOG.md` with the release date.
3. Run `npm run test:ci` and `npm run inventory:verify`.
4. Regenerate `docs/migration-map.md` if the manifest changed.
