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

