import fs from 'node:fs/promises';
import path from 'node:path';
import {
  InventoryError,
  ERROR_CODES,
} from './errors.mjs';
import {
  MANIFEST_PATH,
  buildManifest,
  parseManifest,
  indexById,
  indexByOldPath,
} from './manifest.mjs';
import { isManagedRootFile, normalizeSourceKey, sha256Text } from './ids.mjs';

async function exists(target) {
  try {
    await fs.access(target);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

function isMarkdownName(name) {
  return name.toLowerCase().endsWith('.md');
}

/**
 * Read root-level Markdown corpus files and build the baseline manifest.
 */
export async function scanRootCorpus(rootDir) {
  const names = (await fs.readdir(rootDir, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && isMarkdownName(entry.name) && !isManagedRootFile(entry.name))
    .map((entry) => entry.name)
    .sort();

  const files = await Promise.all(
    names.map(async (name) => ({
      path: name,
      content: await fs.readFile(path.join(rootDir, name), 'utf8'),
    })),
  );
  return buildManifest(files);
}

/**
 * Verify that the on-disk layout matches config/manifest.json exactly:
 * every article exists at its new path with the recorded checksum, no
 * source file remains at the old path, and no untracked Markdown files exist
 * in the managed directories.
 */
export async function verifyMigration(rootDir, manifest = null) {
  const manifestFile = path.join(rootDir, MANIFEST_PATH);
  if (!(await exists(manifestFile))) {
    throw new InventoryError(
      ERROR_CODES.MANIFEST_MISSING,
      `Manifest not found at ${MANIFEST_PATH}; run "npm run inventory" first`,
    );
  }
  const current = manifest ?? parseManifest(await fs.readFile(manifestFile, 'utf8'));
  const byId = indexById(current);
  const byOld = indexByOldPath(current);
  const issues = [];

  for (const entry of current.entries) {
    const target = path.join(rootDir, ...entry.new_path.split('/'));
    if (!(await exists(target))) {
      issues.push({
        code: ERROR_CODES.SOURCE_MISSING,
        path: entry.new_path,
        message: `Missing migrated article for ${entry.old_path}`,
      });
      continue;
    }
    const content = await fs.readFile(target, 'utf8');
    const digest = sha256Text(content);
    if (digest !== entry.sha256) {
      issues.push({
        code: ERROR_CODES.CHECKSUM_MISMATCH,
        path: entry.new_path,
        message: `Checksum mismatch for ${entry.new_path}`,
      });
    }
    const source = path.join(rootDir, entry.old_path);
    if (await exists(source)) {
      issues.push({
        code: ERROR_CODES.TARGET_CONFLICT,
        path: entry.old_path,
        message: `Old source still exists at ${entry.old_path}`,
      });
    }
  }

  const articleDir = path.join(rootDir, ...current.articles_dir.split('/'));
  if (await exists(articleDir)) {
    const present = (await fs.readdir(articleDir, { withFileTypes: true }))
      .filter((item) => item.isFile() && isMarkdownName(item.name))
      .map((item) => item.name);
    for (const name of present) {
      if (!byId.has(path.basename(name, path.extname(name)))) {
        issues.push({
          code: ERROR_CODES.UNTRACKED_FILE,
          path: `${current.articles_dir}/${name}`,
          message: `Untracked article in managed directory: ${name}`,
        });
      }
    }
  }

  const rootNames = (await fs.readdir(rootDir, { withFileTypes: true }))
    .filter((item) => item.isFile() && isMarkdownName(item.name) && !isManagedRootFile(item.name))
    .map((item) => item.name);
  for (const name of rootNames) {
    if (!byOld.has(normalizeSourceKey(name))) {
      issues.push({
        code: ERROR_CODES.UNTRACKED_FILE,
        path: name,
        message: `Untracked root Markdown file: ${name}`,
      });
    }
  }

  return { ok: issues.length === 0, count: current.entries.length, issues };
}

/**
 * Move root corpus files into content/articles/ using stable IDs and write
 * config/manifest.json. Supports --dry-run and --verify modes.
 */
export async function runInventory(rootDir, options = {}) {
  const { dryRun = false, verifyOnly = false } = options;

  if (verifyOnly) {
    return verifyMigration(rootDir);
  }

  const manifest = await scanRootCorpus(rootDir);

  // Idempotency: when all corpus files are already migrated, keep the existing
  // manifest rather than replacing it with an empty one.
  if (manifest.count === 0 && !dryRun) {
    const manifestFile = path.join(rootDir, MANIFEST_PATH);
    if (await exists(manifestFile)) {
      const check = await verifyMigration(rootDir);
      return {
        mode: 'migrate',
        ok: check.ok,
        count: check.count,
        moved: 0,
        issues: check.issues,
      };
    }
  }

  if (dryRun) {
    return {
      mode: 'dry-run',
      ok: true,
      count: manifest.count,
      manifest,
      issues: [],
    };
  }

  // Guard: never overwrite an existing migrated file with different content.
  for (const entry of manifest.entries) {
    const target = path.join(rootDir, ...entry.new_path.split('/'));
    if (await exists(target)) {
      const existing = sha256Text(await fs.readFile(target, 'utf8'));
      if (existing !== entry.sha256) {
        throw new InventoryError(
          ERROR_CODES.TARGET_CONFLICT,
          `Refusing to overwrite existing article with different content: ${entry.new_path}`,
          { newPath: entry.new_path, oldPath: entry.old_path },
        );
      }
    }
  }

  const articleDir = path.join(rootDir, ...manifest.articles_dir.split('/'));
  await fs.mkdir(articleDir, { recursive: true });
  await fs.mkdir(path.join(rootDir, 'config'), { recursive: true });

  let moved = 0;
  for (const entry of manifest.entries) {
    const source = path.join(rootDir, entry.old_path);
    const target = path.join(rootDir, ...entry.new_path.split('/'));
    if (await exists(source)) {
      await fs.copyFile(source, target);
      await fs.unlink(source);
      moved += 1;
    } else if (!(await exists(target))) {
      throw new InventoryError(
        ERROR_CODES.SOURCE_MISSING,
        `Neither source nor target exists for ${entry.id}: ${entry.old_path}`,
        { oldPath: entry.old_path, newPath: entry.new_path },
      );
    } else {
      moved += 1;
    }
  }

  await fs.writeFile(
    path.join(rootDir, MANIFEST_PATH),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8',
  );

  const check = await verifyMigration(rootDir, manifest);
  return { mode: 'migrate', ok: check.ok, count: manifest.count, moved, issues: check.issues };
}
