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

