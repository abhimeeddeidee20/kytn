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

