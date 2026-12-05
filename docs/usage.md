# Usage Guide

This guide covers the command-line workflows, programmatic APIs, and validation
contracts of `kytn-content-archive` (v0.7.0). See [README.md](../README.md) for
a short overview and [troubleshooting.md](troubleshooting.md) for recovery steps.

## Requirements

- Node.js >= 20 (tested on 22.x), ESM (`"type": "module"`), zero dependencies.
- Run all commands from the repository root unless `--root` is supplied.

## CLI commands

### Inventory and migration

```bash
npm run inventory:dry-run       # preview only
npm run inventory:verify        # verify layout, checksums, leftovers
npm run inventory               # move root .md files and write config/manifest.json
node scripts/inventory-content.mjs --root /path/to/archive --dry-run
node scripts/inventory-content.mjs --help
```

| Flag | Effect |
| --- | --- |
| `--dry-run` | Report how many articles would be migrated; no writes |
| `--verify` | Compare on-disk files against `config/manifest.json`; exit 1 on issues |
| `--root <dir>` | Operate on an alternative repository root |
| `--help`, `-h` | Print usage and exit 0 |

`--dry-run` and `--verify` cannot be combined (`INVALID_INPUT`).

Verification passes only when every manifest entry exists at `new_path` with a
matching SHA-256, no source file remains at `old_path`, and
`content/articles/` contains no untracked `.md` files (managed root docs such
as `README.md` and `CHANGELOG.md` are ignored).

