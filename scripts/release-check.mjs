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

