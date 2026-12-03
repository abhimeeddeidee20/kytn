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

