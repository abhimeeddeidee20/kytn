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
export function buildGoldenArtifacts({ manifest, catalogSummary, diagnostics }) {
  const ordered = [...manifest.entries].sort((a, b) => a.id.localeCompare(b.id, 'en'));
  return {
    'catalog-summary.json': catalogSummary,
    'diagnostics-report.txt': formatDiagnostics(diagnostics),
    'manifest-summary.json': {
      version: manifest.version,
      count: manifest.count,
      articles_dir: manifest.articles_dir,
      id_sha256: sha256Text(ordered.map((e) => e.id).join('\n')),
      first_id: ordered[0]?.id ?? null,
      last_id: ordered[ordered.length - 1]?.id ?? null,
      total_bytes: manifest.entries.reduce((sum, e) => sum + (e.bytes ?? 0), 0),
    },
  };
}

/** Sample diagnostics spanning representative rule families and severities. */
export function buildDiagnosticFixture() {
  const collector = new DiagnosticCollector();
  const cases = [
    { ruleId: 'VAL-EMPTY-FILE', path: 'tests/fixtures/edge-cases/2026 空白文档--空白来源.md', line: 1, column: 1 },
    { ruleId: 'VAL-OVERSIZED-DOCUMENT', path: 'tests/fixtures/edge-cases/oversized.md', details: { bytes: 1048577, limit: 1048576 } },
    { ruleId: 'VAL-INVALID-DATE', path: 'tests/fixtures/invalid/2026-02-30 无效日期--测试来源.md', details: { value: '2026-02-30' } },
    { ruleId: 'VAL-DUPLICATE-SLUG', path: 'tests/fixtures/edge-cases/2026 重复标题--另一来源.md', details: { slug: '2026-重复标题' } },
    { ruleId: 'VAL-UNSAFE-LINK', path: 'tests/fixtures/invalid/2026 危险链接--测试来源.md', details: { url: 'javascript:alert(1)' } },
    { ruleId: 'VAL-UNSAFE-PATH', path: '../outside.md', details: { code: 'UNSAFE_PATH' } },
    { ruleId: 'VAL-UNKNOWN-FIELD', path: 'tests/fixtures/edge-cases/2026 未知字段--测试来源.md', details: { field: 'unknown' } },
    { ruleId: 'VAL-MISSING-FILE', path: 'content/articles/art-000000000000.md' },
    { ruleId: 'VAL-DUPLICATE-ID', path: 'content/articles/art-003af18b685d.md' },
    { ruleId: 'VAL-UNTRACKED-FILE', path: 'content/articles/art-untracked.md' },
  ];
  for (const item of cases) {
    const { ruleId, ...rest } = item;
    collector.diagnostics.push(createDiagnostic({ ruleId, ...rest, rules: collector.rules }));
  }
  return collector.diagnostics;
}

/** Compare (or update) all golden files against freshly generated artifacts. */
export async function checkSnapshots(options = {}) {
  const rootDir = options.root ?? defaultRoot;
  const baseDir = options.snapshotDir ?? path.join(rootDir, 'tests', 'snapshots');
  const manifest = parseManifest(await fs.readFile(path.join(rootDir, 'config/manifest.json'), 'utf8'));
  const catalogSummary = await checkCatalogDeterminism(rootDir);
  const diagnostics = buildDiagnosticFixture();
  const artifacts = buildGoldenArtifacts({ manifest, catalogSummary, diagnostics });

  const results = [];
  for (const name of GOLDEN_FILES) {
    const isText = name.endsWith('.txt');
    const result = await assertSnapshot(name, isText ? artifacts[name] : renderSnapshot(artifacts[name]), {
      baseDir,
      update: options.update === true,
    });
    results.push({ name, ...result });
  }
  return results;
}

export async function runReleaseCheck(options = {}) {
  const report = {};
  if (options.checkRoot) report.root = await checkRootClean(options.root);
  if (options.checkCatalog) report.catalog = await checkCatalogDeterminism(options.root);
  if (options.checkSnapshots) {
    report.snapshots = await checkSnapshots({
      root: options.root,
      update: options.updateSnapshots === true,
    });
    report.snapshotDir = path.resolve(options.snapshotDir ?? path.join(options.root, 'tests', 'snapshots'));
  }
  return report;
}

function formatReport(report) {
  const lines = [];
  if (report.root) {
    lines.push(`Root: clean (${report.root.files.length} files, ${report.root.dirs.length} dirs, ${report.root.manifestCount} manifest entries)`);
  }
  if (report.catalog) {
    const c = report.catalog;
    lines.push(`Catalog: deterministic (${c.count} entries, sha256 ${c.sha256}, ${c.duplicateGroups} duplicate group(s))`);
  }
  if (report.snapshots) {
    const checked = report.snapshots.filter((s) => s.matched).length;
    const updated = report.snapshots.filter((s) => s.updated).length;
    lines.push(`Snapshots: ${checked} matched, ${updated} updated (${report.snapshots.length} golden files)`);
  }
  return `${lines.join('\n')}\n`;
}

async function main() {
  const options = parseReleaseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(
      'Usage: node scripts/release-check.mjs [--check-root | --check-catalog | --check-snapshots | --check-all] [--update-snapshots] [--root <dir>]\n',
    );
    return 0;
  }
  const report = await runReleaseCheck(options);
  process.stdout.write(formatReport(report));
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await main();
  } catch (error) {
    process.stderr.write(`Release check failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}
