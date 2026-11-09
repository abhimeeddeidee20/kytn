/**
 * Catalog index generation CLI.
 *
 * Usage:
 *   node scripts/generate-index.mjs [--root <dir>] [--force] [--dry-run]
 *                                   [--catalog <path>] [--cache <path>]
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateCatalog } from '../src/core/catalog/index.mjs';
import { InventoryError, ERROR_CODES } from './lib/errors.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const defaultRoot = path.resolve(here, '..');

export function parseIndexArgs(argv) {
  const options = { root: defaultRoot, force: false, dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--force') {
      options.force = true;
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--catalog' || arg === '--cache' || arg === '--root') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) {
        throw new InventoryError(ERROR_CODES.INVALID_INPUT, `${arg} requires a path`);
      }
      const key = arg === '--catalog' ? 'catalogPath' : arg === '--cache' ? 'cachePath' : 'root';
      options[key] = arg === '--root' ? path.resolve(value) : value;
      i += 1;
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else {
      throw new InventoryError(ERROR_CODES.INVALID_INPUT, `Unknown argument: ${arg}`, { arg });
    }
  }
  return options;
}

async function main() {
  const options = parseIndexArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(
      'Usage: node scripts/generate-index.mjs [--root <dir>] [--force] [--dry-run] [--catalog <path>] [--cache <path>]\n',
    );
    return 0;
  }
  const result = await generateCatalog(options);
  const { stats } = result;
  process.stdout.write(
    `Catalog: ${stats.total} entries (reused ${stats.reused}, rebuilt ${stats.rebuilt}, ` +
    `added ${stats.added}, changed ${stats.changed}, removed ${stats.removed}); ` +
    `${result.catalog.duplicate_groups.length} duplicate group(s).${options.dryRun ? ' [dry-run]' : ''}\n`,
  );
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    process.stderr.write(`Index generation failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}
