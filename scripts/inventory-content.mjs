#!/usr/bin/env node
/**
 * Baseline inventory and directory migration CLI.
 *
 * Usage:
 *   node scripts/inventory-content.mjs [--dry-run] [--verify] [--root <dir>]
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInventory } from './lib/migration.mjs';
import { InventoryError } from './lib/errors.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const defaultRoot = path.resolve(here, '..');

export function parseArgs(argv) {
  const options = { root: defaultRoot, dryRun: false, verifyOnly: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--verify') {
      options.verifyOnly = true;
    } else if (arg === '--root') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) {
        throw new InventoryError('INVALID_INPUT', '--root requires a directory path');
      }
      options.root = path.resolve(value);
      i += 1;
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else {
      throw new InventoryError('INVALID_INPUT', `Unknown argument: ${arg}`, { arg });
    }
  }
  if (options.dryRun && options.verifyOnly) {
    throw new InventoryError(
      'INVALID_INPUT',
      '--dry-run and --verify cannot be combined',
    );
  }
  return options;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(
      'Usage: node scripts/inventory-content.mjs [--dry-run] [--verify] [--root <dir>]\n',
    );
    return 0;
  }
  const result = await runInventory(options.root, options);
  if (result.mode === 'dry-run') {
    process.stdout.write(
      `Dry run: ${result.count} articles would be migrated to content/articles/\n`,
    );
  } else if (result.verifyOnly) {
    process.stdout.write(
      result.ok
        ? `Verified ${result.count} migrated articles.\n`
        : `Verification failed with ${result.issues.length} issue(s):\n` +
          result.issues.map((issue) => `  [${issue.code}] ${issue.message}`).join('\n') +
          '\n',
    );
  } else {
    process.stdout.write(
      `Migrated ${result.moved} article(s); manifest tracks ${result.count} entries.\n`,
    );
  }
  return result.ok ? 0 : 1;
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  try {
    process.exitCode = await main();
  } catch (error) {
    const code = error instanceof InventoryError ? error.code : 'UNEXPECTED_ERROR';
    process.stderr.write(`[${code}] ${error.message}\n`);
    process.exitCode = 1;
  }
}
