# Test fixtures

Fixtures are consumed by `tests/unit/*.test.mjs` to exercise parser, validator,
config loader, path resolver, indexer, and CLI error paths without touching
`content/articles/`.

- `valid/`: corpus filename families, safe links, multi-delimiter titles, uppercase `.MD`.
- `invalid/`: missing `--` separator, impossible/out-of-range dates, unsafe links, unterminated frontmatter.
- `edge-cases/`: BOM/whitespace-only empty docs, duplicate slugs, unknown metadata fields.
  Oversized documents are generated in memory against the configured `maxFileBytes` limit
  so the repository does not carry a >1 MiB fixture file.
