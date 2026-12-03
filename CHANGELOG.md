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

