# Troubleshooting

This guide turns error codes, diagnostics, and failed checks into concrete
recovery steps. For rule definitions, see [usage.md](usage.md#validation-reference).

## Reading an error

CLIs write `[ERROR_CODE] message` to stderr and exit with status `1`. Library
callers can catch `InventoryError` and branch on `error.code` /
`error.details`:

```js
import { InventoryError } from './scripts/lib/errors.mjs';

try {
  await runInventory(root, { verifyOnly: true });
} catch (error) {
  if (error instanceof InventoryError) {
    console.error(error.code, error.message, error.details);
  }
  process.exitCode = 1;
}
```

Validation pipelines emit diagnostics (`ruleId`, `path`, `line`, `column`,
`remediation`) instead of throwing on individual documents. Config and path
violations still throw typed errors.

## Error-code recovery table

| Code / Rule | Typical cause | Recovery |
| --- | --- | --- |
| `INVALID_INPUT` | Unknown flag, missing option value, `--dry-run` + `--verify`, non-string content, invalid `hashLength` or prefix | Run `--help` for supported flags; supply a value after `--root`/`--catalog`/`--cache`; use one mode at a time |
| `UNSAFE_PATH` / `VAL-UNSAFE-PATH` | `..` or `.` segment, absolute or `C:` prefix, reserved Windows name (`CON`, `NUL`, `COM1`, `LPT1`), empty path segment | Use a clean relative path such as `content/articles/art-0ef69ad22686.md` |
| `INVALID_MANIFEST` / `VAL-INVALID-METADATA` | Bad JSON, `version` != 1, `count` mismatch, duplicate IDs/paths, invalid `sha256`, non-root `old_path` | Repair `config/manifest.json` or regenerate with `npm run inventory:dry-run` on the original corpus |
| `MANIFEST_MISSING` / `VAL-MISSING-FILE` | No `config/manifest.json`, or a tracked file was deleted | Restore `config/manifest.json` and the missing article from the archive; remove stale entries only after confirming the loss |
| `SOURCE_MISSING` / `VAL-MISSING-FILE` | Source article missing during migration | Restore the root-level `.md` source or remove its stale manifest entry |
| `CHECKSUM_MISMATCH` / `VAL-CHECKSUM-MISMATCH` | `content/articles/<id>.md` differs from `manifest.sha256` | Run `npm run inventory:verify` to list affected IDs; restore the baseline file, or update `sha256`/`bytes` after an intentional edit |
| `TARGET_CONFLICT` / `VAL-DUPLICATE-ID` | Two source paths normalize to the same NFKC key, or managed target already exists with different content | Rename the colliding source, remove the conflicting target only after comparison, then rebuild the manifest |
| `UNTRACKED_FILE` / `VAL-UNTRACKED-FILE` (warning) | Extra `.md` file in `content/articles/` not present in manifest | Add it via a manifest rebuild or remove/relocate the untracked file |
| `INVALID_FRONTMATTER` / `VAL-INVALID-FRONTMATTER` | Unterminated `---`, duplicate key, malformed `key: value` line | Close the frontmatter block and ensure unique keys on separate lines |
| `INVALID_FILENAME` / `VAL-MALFORMED-FILENAME` | Missing `--`, empty title/source, non-`.md` extension, control chars, bad year prefix | Rename to `<YYYY >title--source.md` (or `YYYYtitle--source.md` / `title--source.md`) with ASCII `.md` |
| `INVALID_METADATA` / `VAL-INVALID-METADATA` | Wrong field type, over-long title/source, invalid pattern enum, bad `sha256` | Align with `config/content-schema.json` |
| `UNSUPPORTED_SCHEMA` / `VAL-INVALID-SCHEMA` | Malformed `config/content-schema.json` or `config/validation-rules.json` | Restore JSON syntax and required top-level keys (`rules`, `limits`, `linkPolicy`) |
| `INVALID_CACHE` | Cache version != 1, unsafe entry path, non-64-hex digest, negative/non-integer bytes | Delete `config/index-cache.json` (regenerated on next `npm run index`) or fix the malformed entry |
| `VAL-EMPTY-FILE` | Empty or BOM/whitespace-only document | Remove the file or restore article content |
| `VAL-OVERSIZED-DOCUMENT` | Document exceeds `maxFileBytes` (1 MiB) or `maxFileChars` (1e6) | Split the article or raise the limits in `config/validation-rules.json` |
| `VAL-INVALID-DATE` | Year outside 1900–2100, impossible date like `2026-02-30`, incomplete stamp | Use a four-digit year or a real calendar ISO date `YYYY-MM-DD` |
| `VAL-DUPLICATE-SLUG` | Two normalized titles produce the same slug | Disambiguate one title, or let `makeStableSlug` apply deterministic `-2`, `-3` suffixes |
| `VAL-MISSING-TITLE` / `VAL-MISSING-SOURCE` | Blank frontmatter field and no filename fallback | Add `title:`/`source:` frontmatter or rename the file with a non-empty `--` delimiter |
| `VAL-UNSAFE-LINK` | `javascript:`, `data:`, `file:`, `ftp:`, protocol-relative `//`, control/encoded chars, host on blocklist | Replace with an allowed `https://` URL or relative link; adjust `linkPolicy` only when the change is intentional |
| `VAL-UNKNOWN-FIELD` | Frontmatter key absent from `content-schema.json` | Remove the key or add it to the schema with a type/pattern |

## Symptom-based recipes

### `npm run inventory:verify` reports checksum mismatches

1. Inspect the issue lines: `[CHECKSUM_MISMATCH] ...` includes the affected path.
2. Compare the file against `config/manifest.json`'s `sha256` and `bytes`.
3. If the edit was unintended, restore the archived body so the SHA-256 matches.
4. If intentional, update that entry's `sha256` and `bytes` (computed over the
   body without frontmatter) and re-run `npm run inventory:verify`.

### Migration refuses to overwrite an existing target

`runInventory` fails with `TARGET_CONFLICT` when `content/articles/<id>.md`
already exists with different content. Verify whether the target is a valid
archived article; do not delete it blindly. Resolve the collision before
re-running `npm run inventory`.

### `npm run index:dry-run` fails or reports unexpected duplicate groups

- Check `config/index-cache.json` for `INVALID_CACHE` and remove it to force a
  clean rebuild; use `--force` to bypass reuse of cached records.
- Duplicate groups are classified as `slug`, `content`, and `source`. A `source`
  group is expected when many articles share a source tag; `slug` and `content`
  groups usually indicate duplicate titles or identical bodies.

### Coverage or CI gate fails

Run the stages individually:

```bash
npm test
npm run test:coverage
npm run index:dry-run
```

`test:coverage` enforces 70% lines, 50% branches, and 70% functions across
`src/core/**` and `scripts/**`. Add focused unit tests for the uncovered
boundary or error path rather than lowering thresholds.

### Garbled CJK text on Windows terminals

The corpus and fixtures are UTF-8. `git config core.quotepath false` and an
UTF-8 console (`chcp 65001`) make Chinese filenames readable in Git Bash and
CMD. File hashing and validation always operate on UTF-8 bytes, independent of
console encoding.

## Still stuck?

Include the exact command, the `[ERROR_CODE]` or `VAL-*` rule ID, the affected
relative path, your Node.js version, and whether `npm run inventory:verify`
passes when opening an issue.
