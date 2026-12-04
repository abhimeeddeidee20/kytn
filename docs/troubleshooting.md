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

