/**
 * Release-hardening CLI: root hygiene, deterministic catalog output, and
 * golden/snapshot verification for generated metadata and diagnostics.
 *
 * Usage:
 *   node scripts/release-check.mjs --check-root
 *   node scripts/release-check.mjs --check-catalog
 *   node scripts/release-check.mjs --check-snapshots [--update-snapshots]
 *   node scripts/release-check.mjs --check-all [--update-snapshots]
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { InventoryError, ERROR_CODES } from './lib/errors.mjs';
import { assertSafeRelativePath, sha256Text } from './lib/ids.mjs';
import { parseManifest } from './lib/manifest.mjs';
import { generateCatalog, renderCatalog } from '../src/core/catalog/index.mjs';
import { DiagnosticCollector, createDiagnostic, formatDiagnostics } from '../src/core/diagnostics/index.mjs';
import { assertSnapshot, renderSnapshot, snapshotPath } from './lib/snapshots.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const defaultRoot = path.resolve(here, '..');

export const ALLOWED_ROOT_FILES = Object.freeze([
  'CHANGELOG.md',
  'README.md',
  'package.json',
]);

export const ALLOWED_ROOT_DIRS = Object.freeze([
  'ci',
  'config',
  'content',
  'docs',
  'scripts',
  'src',
  'test',
  'tests',
]);

export const GOLDEN_FILES = Object.freeze([
  'catalog-summary.json',
  'diagnostics-report.txt',
  'manifest-summary.json',
]);

export function parseReleaseArgs(argv) {
  const options = {
    root: defaultRoot,
    checkRoot: false,
    checkCatalog: false,
    checkSnapshots: false,
    updateSnapshots: false,
  };
  let selected = 0;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--check-root') {
      options.checkRoot = true;
      selected += 1;
    } else if (arg === '--check-catalog') {
      options.checkCatalog = true;
      selected += 1;
    } else if (arg === '--check-snapshots') {
      options.checkSnapshots = true;
      selected += 1;
    } else if (arg === '--check-all') {
      options.checkRoot = true;
      options.checkCatalog = true;
      options.checkSnapshots = true;
      selected += 1;
    } else if (arg === '--update-snapshots') {
      options.updateSnapshots = true;
    } else if (arg === '--root') {
      const value = argv[i + 1];
      if (!value || value.startsWith('--')) {
        throw new InventoryError(ERROR_CODES.INVALID_INPUT, '--root requires a path');
      }
      options.root = path.resolve(value);
      i += 1;
    } else if (arg === '--help' || arg === '-h') {
      options.help = true;
    } else {
      throw new InventoryError(ERROR_CODES.INVALID_INPUT, `Unknown argument: ${arg}`, { arg });
    }
  }
  if (selected > 1) {
    throw new InventoryError(
      ERROR_CODES.INVALID_INPUT,
      'Choose at most one of --check-root, --check-catalog, --check-snapshots, --check-all',
    );
  }
  if (options.updateSnapshots && !options.checkSnapshots) {
    throw new InventoryError(
      ERROR_CODES.INVALID_INPUT,
      '--update-snapshots requires --check-snapshots or --check-all',
    );
  }
  if (!selected && !options.help) {
    options.checkAll = true;
    options.checkRoot = true;
    options.checkCatalog = true;
    options.checkSnapshots = true;
  }
  return options;
}

/** Fail if unexpected migrated clutter exists in the repository root. */
