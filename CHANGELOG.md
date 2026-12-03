# Changelog

All notable changes to `kytn-content-archive` are documented here. Versions
follow semantic versioning; dates use ISO `YYYY-MM-DD`. The current release is
**0.7.0** (2026-12-10), matching `package.json`.

## [0.7.0] - 2026-12-10 — Documentation and release guidance

**Theme:** 使用文档与变更日志完善

- Added `README.md` with quickstart, command reference, repository layout,
  validation summary, migration map explanation, and documentation index.
- Added `docs/usage.md` with full CLI flag tables, programmatic API examples,
  limits/link/filename policy tables, diagnostic rule catalog, and exit codes.
- Added `docs/troubleshooting.md` mapping error codes, `VAL-*` diagnostics,
  verification failures, and CI symptoms to concrete recovery steps.
- Added `docs/contributing.md` covering local setup, architecture boundaries,
  validation rule and fixture authoring, documentation updates, and PR checks.
- Extended `scripts/generate-migration-map.mjs` to emit a documented preamble
  (column legend, regeneration command, ID derivation notes) and regenerated
  `docs/migration-map.md` from `config/manifest.json`.
- Added `tests/unit/docs.test.mjs` to guard documentation consistency: every
  diagnostic rule ID, npm script, CLI entry point, and manifest ID is covered
  by the published docs.
- Bumped `package.json` version to `0.7.0` to match the changelog.

## [0.6.0] - 2026-12-10 — Unit tests and boundary fixtures

**Theme:** 单元测试与边界用例

- Added `test/hash-cache.test.mjs`, `test/ids.test.mjs`,
  `test/manifest.test.mjs`, and `test/migration.test.mjs` (21 passing tests).
- Added corpus fixtures under `tests/fixtures/valid/`, `invalid/`, and
  `edge-cases/` plus `tests/fixtures/edge-cases/README.md`.
- Covered filename families (`year-space`, `year-compact`, `no-year`),
  multi-delimiter and uppercase `.MD` variants, unsafe links, invalid dates,
  unclosed frontmatter, duplicate slugs, unknown fields, and empty documents.
- Added `npm test`, `npm run test:coverage`, and `npm run test:ci` scripts.

## [0.5.0] - 2026-12-10 — CLI ergonomics and error hardenings

**Theme:** 错误处理与命令行校验

- Introduced typed `InventoryError` and the `ERROR_CODES` catalog in
  `scripts/lib/errors.mjs` (13 machine-readable codes including `INVALID_CACHE`
  and `UNSAFE_PATH`).
- Added `parseArgs` / `parseIndexArgs` with `--dry-run`, `--verify`, `--force`,
  `--root`, `--catalog`, `--cache`, and `--help`, rejecting unknown or
  conflicting flags.
- Strengthened path containment checks against traversal, absolute prefixes,
  and reserved Windows device names.
- Added non-zero exit codes and actionable stderr messages for all CLIs.

## [0.4.0] - 2026-12-10 — Catalog index and hash cache

**Theme:** 结构优化与增量索引

- Added `src/core/catalog/index.mjs`: stable slug generation with deterministic
  collision disambiguation, date/year extraction, duplicate group detection,
  and `generateCatalog` output.
- Added `src/core/hash-cache/index.mjs`: versioned SHA-256 cache, schema
  assertions, canonical `stableStringify`, `diffCache` (added/changed/unchanged/
  removed), and metadata persistence/recovery.
- Added `scripts/generate-index.mjs` with `npm run index` and
  `npm run index:dry-run`.

## [0.3.0] - 2026-12-10 — Validation and diagnostics pipeline

**Theme:** 核心校验与诊断

- Added `config/validation-rules.json` with limits, link policy, filename
  policy, and 17 actionable `VAL-*` rules.
- Added `src/core/diagnostics/index.mjs` for rule loading, error-code to
  rule-ID mapping, diagnostic creation, deduplication, and readable reports.
- Added `src/core/validator/links.mjs` covering inline, reference, image, and
  autolinks with protocol/control-character/host checks.
- Added `src/core/validator/index.mjs` for file boundaries, filename variants,
  frontmatter, required fields, dates, slug uniqueness, and link safety.

## [0.2.0] - 2026-12-10 — Reader, parser, and metadata normalization

**Theme:** 核心模块拆分与规范化

- Added `config/content-schema.json` (draft 2020-12) describing canonical
  frontmatter and the three filename pattern families.
- Split `src/core/reader/`, `src/core/parser/`, and `src/core/metadata/` with
  strict path validation, BOM/encoding handling, NFKC normalization, tag
  normalization, and YAML-safe frontmatter serialization.

## [0.1.0] - 2026-12-10 — Baseline inventory and stable-ID migration

**Theme:** 基线迁移

- Added `scripts/inventory-content.mjs`, `scripts/lib/ids.mjs`,
  `scripts/lib/manifest.mjs`, `scripts/lib/migration.mjs`, and
  `scripts/generate-migration-map.mjs`.
- Migrated 500 root-level Markdown articles into `content/articles/` with
  NFKC-normalized SHA-256-derived stable IDs.
- Added `config/manifest.json` (v1) and the generated 500-row
  `docs/migration-map.md`.

[Unreleased]: #changelog
[0.7.0]: #070---2026-12-10--documentation-and-release-guidance
[0.6.0]: #060---2026-12-10--unit-tests-and-boundary-fixtures
[0.5.0]: #050---2026-12-10--cli-ergonomics-and-error-hardenings
[0.4.0]: #040---2026-12-10--catalog-index-and-hash-cache
[0.3.0]: #030---2026-12-10--validation-and-diagnostics-pipeline
[0.2.0]: #020---2026-12-10--reader-parser-and-metadata-normalization
[0.1.0]: #010---2026-12-10--baseline-inventory-and-stable-id-migration
