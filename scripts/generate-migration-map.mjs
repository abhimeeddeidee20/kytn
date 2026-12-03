#!/usr/bin/env node
/**
 * Generate docs/migration-map.md from config/manifest.json.
 * Keeps the human-readable old-to-new path table in sync with the manifest.
 *
 * Usage: node scripts/generate-migration-map.mjs
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseManifest, MANIFEST_PATH, MANIFEST_VERSION } from './lib/manifest.mjs';
import { parseArticleFilename } from './lib/ids.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const defaultRoot = path.resolve(here, '..');
export const MIGRATION_MAP_PATH = 'docs/migration-map.md';

function escapeCell(value) {
  return String(value).replace(/\|/g, '\\|');
}

export function renderMigrationMap(manifest) {
  const lines = [
    '# Migration Map',
    '',
    `This file is generated from \`${MANIFEST_PATH}\` (manifest v${manifest.version})`,
    `by \`node scripts/generate-migration-map.mjs\`. Do not edit the table by hand.`,
    '',
    `It records the old-to-new path mapping for all ${manifest.count} baseline articles.`,
    '',
    '## Columns',
    '',
    '- `ID`: stable `art-<12 hex>` identifier derived from the NFKC-normalized',
    '  lowercase `old_path` via SHA-256 (see `scripts/lib/ids.mjs`).',
    '- `Old Root Path`: original root-level `.md` filename recorded in `manifest.old_path`.',
    '- `New Path`: managed path under `content/articles/` recorded in `manifest.new_path`.',
    '- `Title` / `Source`: parsed from the final `--` delimiter of the old filename.',
    '- `SHA-256 (first 12)`: first 12 hex characters of the recorded body digest;',
    '  the full 64-character digest lives in `config/manifest.json`.',
    '',
    '## Lookup by ID or old path',
    '',
    'Use `indexById()` or `indexByOldPath()` from `scripts/lib/manifest.mjs` for',
    'programmatic lookups. Re-run the generator after any manifest change.',
    '',
    '## Baseline mappings',
    '',
    '| ID | Old Root Path | New Path | Title | Source | SHA-256 (first 12) |',
    '| --- | --- | --- | --- | --- | --- |',
  ];
  for (const entry of manifest.entries) {
    const { title, source } = parseArticleFilename(entry.old_path);
    lines.push(
      `| \`${entry.id}\` | \`${escapeCell(entry.old_path)}\` | \`${entry.new_path}\` | ` +
      `${escapeCell(title)} | ${escapeCell(source)} | \`${entry.sha256.slice(0, 12)}\` |`,
    );
  }
  lines.push('');
  return lines.join('\n');
}

async function main(rootDir = defaultRoot) {
  const text = await fs.readFile(path.join(rootDir, MANIFEST_PATH), 'utf8');
  const manifest = parseManifest(text);
  const outputDir = path.join(rootDir, 'docs');
  await fs.mkdir(outputDir, { recursive: true });
  await fs.writeFile(
    path.join(outputDir, path.basename(MIGRATION_MAP_PATH)),
    renderMigrationMap(manifest),
    'utf8',
  );
  return manifest.count;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const count = await main();
  process.stdout.write(`Wrote docs/migration-map.md with ${count} mappings.\n`);
}

export { main, MANIFEST_VERSION };
