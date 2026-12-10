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
export async function checkRootClean(rootDir = defaultRoot) {
  const entries = (await fs.readdir(rootDir, { withFileTypes: true }))
    .filter((e) => !e.name.startsWith('.'));
  const files = entries.filter((e) => e.isFile()).map((e) => e.name).sort();
  const dirs = entries.filter((e) => e.isDirectory()).map((e) => e.name).sort();
  const unexpectedFiles = files.filter((f) => !ALLOWED_ROOT_FILES.includes(f));
  const unexpectedDirs = dirs.filter((d) => !ALLOWED_ROOT_DIRS.includes(d));
  if (unexpectedFiles.length > 0 || unexpectedDirs.length > 0) {
    throw new InventoryError(
      ERROR_CODES.UNTRACKED_FILE,
      'Unexpected root clutter found; migrate or remove non-release entries',
      { unexpectedFiles, unexpectedDirs },
    );
  }
  // Managed root docs must be valid Markdown, and no root-level article may
  // collide with a manifest old_path (which would break migration verification).
  const manifest = parseManifest(await fs.readFile(path.join(rootDir, 'config/manifest.json'), 'utf8'));
  const oldPaths = new Set(manifest.entries.map((entry) => entry.old_path));
  const leftovers = files.filter((f) => f.toLowerCase().endsWith('.md') && oldPaths.has(f));
  if (leftovers.length > 0) {
    throw new InventoryError(
      ERROR_CODES.UNTRACKED_FILE,
      `Migrated article sources left in root: ${leftovers.join(', ')}`,
      { leftovers },
    );
  }
  return { files, dirs, manifestCount: manifest.count };
}

/** Verify that catalog generation is byte-deterministic across runs and options. */
export async function checkCatalogDeterminism(rootDir = defaultRoot) {
  const first = await generateCatalog({ rootDir, dryRun: true });
  const second = await generateCatalog({ rootDir, dryRun: true });
  const forced = await generateCatalog({ rootDir, dryRun: true, force: true });
  const textA = renderCatalog(first.catalog);
  const textB = renderCatalog(second.catalog);
  const textForced = renderCatalog(forced.catalog);
  if (textA !== textB || textA !== textForced) {
    throw new InventoryError(
      ERROR_CODES.CHECKSUM_MISMATCH,
      'Catalog output is not deterministic across repeated or forced runs',
      { sha256: sha256Text(textA), forcedSha256: sha256Text(textForced) },
    );
  }
  return {
    sha256: sha256Text(textA),
    count: first.catalog.count,
    reused: first.stats.reused,
    rebuilt: first.stats.rebuilt,
    duplicateGroups: first.catalog.duplicate_groups.length,
  };
}

/** Build deterministic golden fixtures for catalog, manifest, and diagnostics. */
