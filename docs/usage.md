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

### Catalog generation

```bash
npm run index:dry-run           # compute stats without writing files
npm run index                   # write config/catalog.json + config/index-cache.json
node scripts/generate-index.mjs --force --root /path/to/archive
```

| Flag | Effect |
| --- | --- |
| `--dry-run` | Skip writing catalog and cache |
| `--force` | Rebuild entries instead of reusing unchanged cached records |
| `--root <dir>` | Alternative repository root |
| `--catalog <path>` | Override `config/catalog.json` output |
| `--cache <path>` | Override `config/index-cache.json` input/output |
| `--help`, `-h` | Print usage and exit 0 |

Output reports totals for `reused`, `rebuilt`, `added`, `changed`, `removed`,
and `duplicate_groups`.

### Migration map regeneration

```bash
node scripts/generate-migration-map.mjs
```

Reads `config/manifest.json` (v1) and rewrites `docs/migration-map.md` with one
row per baseline article: `ID | Old Root Path | New Path | Title | Source |
SHA-256 (first 12)`. Regenerate whenever the manifest changes.

### Tests and CI

| Script | Command | Purpose |
| --- | --- | --- |
| `npm test` | `node --test test/*.test.mjs tests/unit/*.test.mjs` | Unit and CLI tests |
| `npm run test:coverage` | `node --test --experimental-test-coverage ...` | Coverage thresholds (lines 70%, branches 50%, functions 70%) |
| `npm run test:ci` | `npm test && npm run test:coverage && npm run index:dry-run` | Full local gate |

All CLIs exit `0` on success and `1` on failure. Errors are written to stderr
as `[ERROR_CODE] message` (or `Index generation failed: message`).

## Programmatic APIs

All modules are ESM and take plain values, making them easy to unit test without
disk I/O.

| Module | Key exports |
| --- | --- |
| `scripts/lib/errors.mjs` | `InventoryError`, `ERROR_CODES` |
| `scripts/lib/ids.mjs` | `computeStableId`, `normalizeSourceKey`, `parseArticleFilename`, `assertSafeRelativePath`, `sha256Text`, `isManagedRootFile` |
| `scripts/lib/manifest.mjs` | `buildManifest`, `validateManifest`, `parseManifest`, `indexByOldPath`, `indexById` |
| `scripts/lib/migration.mjs` | `scanRootCorpus`, `verifyMigration`, `runInventory` |
| `src/core/reader/index.mjs` | `splitFrontmatter`, `readArticle` |
| `src/core/parser/index.mjs` | `parseCorpusFilename`, `parseManifestFilename` |
| `src/core/metadata/schema.mjs` | `loadContentSchema`, `loadContentSchemaSync`, `getCachedSchema`, `setCachedSchema` |
| `src/core/metadata/index.mjs` | `normalizeMetadata`, `validateMetadata`, `serializeFrontmatter`, `normalizeTitle`, `normalizeSource`, `normalizeTags`, `formatYamlValue` |
| `src/core/diagnostics/index.mjs` | `createDiagnostic`, `getRule`, `mapErrorToRule`, `loadValidationRules` |
| `src/core/validator/links.mjs` | `extractLinks`, `checkLink`, `checkDocumentLinks` |
| `src/core/validator/index.mjs` | `validateDocument`, `validateDocuments`, `validateFilenameVariant`, `validateDate`, `slugifyTitle`, `collectManagedArticles` |
| `src/core/hash-cache/index.mjs` | `computeContentHash`, `createCacheEntry`, `assertCache`, `diffCache`, `loadCache`, `saveCache`, `stableStringify` |
| `src/core/catalog/index.mjs` | `indexDocument`, `buildCatalog`, `detectDuplicateGroups`, `makeStableSlug`, `extractDate`, `generateCatalog`, `renderCatalog` |

Example:

```js
import { computeStableId } from './scripts/lib/ids.mjs';
import { validateDocument } from './src/core/validator/index.mjs';
import { indexDocument } from './src/core/catalog/index.mjs';

const id = computeStableId('2026 年度科普--什邡财经.md');
// -> 'art-0ef69ad22686'
const diagnostics = validateDocument({ path: id + '.md', text: '# Body\n' });
const entry = indexDocument({ path: `content/articles/${id}.md`, text: '# Body\n' });
```

Precedence: frontmatter values win over `config/manifest.json` / filename
fallbacks for title, source, date, and tags. Body hashes always cover the
normalized body *without* frontmatter.

## Validation reference

### Limits (`config/validation-rules.json` → `limits`)

| Key | Value | Applies to |
| --- | --- | --- |
| `maxFileBytes` | `1048576` | UTF-8 byte length of the full document |
| `maxFileChars` | `1000000` | JavaScript string length |
| `maxFilenameLength` | `240` | Basename of the source/managed file |
| `maxTitleLength` | `300` | Parsed or frontmatter title |
| `maxSlugLength` | `200` | Derived URL-safe slug (including disambiguation suffix) |
| `maxTags` | `32` | Unique taxonomy tags |
| `minYear` / `maxYear` | `1900` / `2100` | Year prefix, `year:` field, ISO and Chinese date stamps |
| `maxLinkLength` | `2048` | Individual extracted URL |

### Link policy (`linkPolicy`)

| Setting | Value |
| --- | --- |
| `allowedProtocols` | `https`, `http`, `mailto` (plus relative links) |
| `blockedProtocols` | `javascript`, `data`, `vbscript`, `file`, `ftp` |
| `requireHttps` | `false` |
| `allowProtocolRelative` | `false` (`//example.com` is rejected) |
| `allowRelativeLinks` | `true` |
| `blockedHosts` / `blockedHostPatterns` | empty by default |

Links containing control characters, whitespace-encoded payloads, or malformed
URLs are rejected as `VAL-UNSAFE-LINK`, with line numbers for inline, reference,
image, and autolink forms.

### Filename policy (`filenamePolicy`)

| Pattern | Form | Example |
| --- | --- | --- |
| `year-space` | `<YYYY> <title>--<source>.md` | `2026 年度科普排行榜--什邡财经.md` |
| `year-compact` | `<YYYY><title>--<source>.md` | `2026专业专刊：幸运快3回本导师--优享财经.md` |
| `no-year` | `<title>--<source>.md` | `一分钟看懂：快3平台下载官网--必应农业.md` |

`requireDelimiter: true`, `requireYear: false`, `allowUppercaseExtension: true`
(`.MD` is accepted). The `--` delimiter is the **last** occurrence in the
basename; titles may contain `--` as long as the final split yields a non-empty
title. Year prefixes must be four digits within 1900–2100; full dates such as
`2026-02-30` are checked against the real calendar.

### Frontmatter schema (`config/content-schema.json`)

`additionalProperties: false`; required fields: `id`, `title`, `source`, `year`.

| Field | Type | Constraint |
| --- | --- | --- |
| `id` | string | `^[a-z][a-z0-9_-]*$` |
| `title` | string | `minLength: 1` |
| `source` | string | `maxLength: 120` (empty allowed) |
| `year` | integer or null | 1900–2100 |
| `original_filename` | string | `minLength: 1` |
| `old_path` / `new_path` | string | `new_path` matches `^content/articles/[a-z][a-z0-9_-]*\.md$` |
| `sha256` | string | `^[a-f0-9]{64}$` |
| `bytes` | integer | `>= 0` |
| `pattern` | enum | `year-space`, `year-compact`, `no-year` |
| `tags` | string[] | unique, 1–64 chars each |

### Diagnostic rules and error-code mapping

Every diagnostic contains `ruleId`, `severity`, `category`, `path`, `message`,
`remediation`, `details`, and optional `line`/`column`.

| Rule ID | Severity | Category | Meaning |
| --- | --- | --- | --- |
| `VAL-EMPTY-FILE` | error | content | Empty or whitespace/BOM-only file |
| `VAL-OVERSIZED-DOCUMENT` | error | content | Byte or character limit exceeded |
| `VAL-INVALID-DATE` | error | metadata | Malformed, incomplete, or out-of-range year/date |
| `VAL-DUPLICATE-SLUG` | error | identity | Normalized title slug collision |
| `VAL-MISSING-TITLE` | error | metadata | Absent or blank title |
| `VAL-MISSING-SOURCE` | error | metadata | Absent or blank source tag |
| `VAL-UNSAFE-LINK` | error | security | Disallowed protocol, host, or encoded/control characters |
| `VAL-MALFORMED-FILENAME` | error | filename | Violates the naming contract |
| `VAL-INVALID-FRONTMATTER` | error | frontmatter | Unterminated block, bad lines, or duplicate keys |
| `VAL-UNSAFE-PATH` | error | security | Traversal, absolute prefix, or reserved Windows name |
| `VAL-UNKNOWN-FIELD` | error | metadata | Key absent from `content-schema.json` |
| `VAL-INVALID-METADATA` | error | metadata | Field fails schema constraint |
| `VAL-INVALID-SCHEMA` | error | config | Schema or rules config cannot be loaded |
| `VAL-MISSING-FILE` | error | content | Expected article file absent on disk |
| `VAL-DUPLICATE-ID` | error | identity | Two entries share the same stable ID |
| `VAL-CHECKSUM-MISMATCH` | error | integrity | Body SHA-256 differs from manifest |
| `VAL-UNTRACKED-FILE` | warning | integrity | Managed `.md` file not listed in manifest |

Typed errors map to diagnostics as follows:

| `InventoryError.code` | Diagnostic `ruleId` |
| --- | --- |
| `INVALID_INPUT`, `INVALID_FILENAME` | `VAL-MALFORMED-FILENAME` |
| `UNSAFE_PATH` | `VAL-UNSAFE-PATH` |
| `INVALID_MANIFEST`, `INVALID_METADATA`, `INVALID_CACHE` | `VAL-INVALID-METADATA` |
| `SOURCE_MISSING`, `MANIFEST_MISSING` | `VAL-MISSING-FILE` |
| `CHECKSUM_MISMATCH` | `VAL-CHECKSUM-MISMATCH` |
| `TARGET_CONFLICT` | `VAL-DUPLICATE-ID` |
| `UNTRACKED_FILE` | `VAL-UNTRACKED-FILE` |
| `INVALID_FRONTMATTER` | `VAL-INVALID-FRONTMATTER` |
| `UNSUPPORTED_SCHEMA` | `VAL-INVALID-SCHEMA` |

A diagnostic carrying an explicit `ruleId` always takes precedence over the
error-code mapping.
