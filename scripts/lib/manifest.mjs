import { InventoryError, ERROR_CODES } from './errors.mjs';
import {
  computeStableId,
  normalizeSourceKey,
  assertSafeRelativePath,
  sha256Text,
  isManagedRootFile,
} from './ids.mjs';

export const MANIFEST_VERSION = 1;
export const ARTICLES_DIR = 'content/articles';
export const MANIFEST_PATH = 'config/manifest.json';

/**
 * Build a manifest from a list of root-relative filenames and their contents.
 * Entries are sorted by normalized old path so generation is byte-stable.
 */
export function buildManifest(files, options = {}) {
  if (!Array.isArray(files)) {
    throw new InventoryError(
      ERROR_CODES.INVALID_INPUT,
      'files must be an array of { path, content } records',
    );
  }
  const { articlesDir = ARTICLES_DIR, version = MANIFEST_VERSION } = options;
  assertSafeRelativePath(articlesDir, 'articlesDir');

  const seenOldKeys = new Map();
  const seenIds = new Map();
  const seenTargets = new Map();
  const entries = [];

  for (const file of files) {
    if (!file || typeof file !== 'object') {
      throw new InventoryError(ERROR_CODES.INVALID_INPUT, 'Each file must be an object');
    }
    const oldPath = assertSafeRelativePath(file.path, 'file.path');
    if (oldPath.includes('/') || !oldPath.endsWith('.md')) {
      throw new InventoryError(
        ERROR_CODES.INVALID_INPUT,
        `Only root-level .md files can be inventoried: ${oldPath}`,
        { oldPath },
      );
    }
    if (isManagedRootFile(oldPath)) {
      continue;
    }
    if (typeof file.content !== 'string') {
      throw new InventoryError(
        ERROR_CODES.INVALID_INPUT,
        `Missing content for ${oldPath}`,
        { oldPath },
      );
    }

    const oldKey = normalizeSourceKey(oldPath);
    if (seenOldKeys.has(oldKey)) {
      throw new InventoryError(
        ERROR_CODES.TARGET_CONFLICT,
        `Normalized path collision between ${seenOldKeys.get(oldKey)} and ${oldPath}`,
        { oldPath, conflictWith: seenOldKeys.get(oldKey) },
      );
    }
    seenOldKeys.set(oldKey, oldPath);

    let id = computeStableId(oldPath);
    let suffix = 2;
    while (seenIds.has(id)) {
      id = `${computeStableId(oldPath)}-${suffix}`;
      suffix += 1;
    }
    seenIds.set(id, oldPath);

    const newPath = `${articlesDir}/${id}.md`;
    if (seenTargets.has(newPath)) {
      throw new InventoryError(
        ERROR_CODES.TARGET_CONFLICT,
        `Duplicate target path ${newPath}`,
        { newPath, conflictWith: seenTargets.get(newPath) },
      );
    }
    seenTargets.set(newPath, oldPath);

    entries.push({
      id,
      old_path: oldPath,
      new_path: newPath,
      sha256: sha256Text(file.content),
      bytes: Buffer.byteLength(file.content, 'utf8'),
    });
  }

  entries.sort((a, b) =>
    normalizeSourceKey(a.old_path).localeCompare(normalizeSourceKey(b.old_path), 'en'),
  );

  return {
    version,
    generated_by: 'scripts/inventory-content.mjs',
    articles_dir: articlesDir,
    count: entries.length,
    entries,
  };
}

export function validateManifest(manifest) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new InventoryError(ERROR_CODES.INVALID_MANIFEST, 'Manifest must be an object');
  }
  if (manifest.version !== MANIFEST_VERSION) {
    throw new InventoryError(
      ERROR_CODES.INVALID_MANIFEST,
      `Unsupported manifest version: ${manifest.version}`,
      { version: manifest.version },
    );
  }
  if (!Array.isArray(manifest.entries)) {
    throw new InventoryError(ERROR_CODES.INVALID_MANIFEST, 'manifest.entries must be an array');
  }
  if (typeof manifest.count === 'number' && manifest.count !== manifest.entries.length) {
    throw new InventoryError(
      ERROR_CODES.INVALID_MANIFEST,
      `Manifest count ${manifest.count} does not match entries length ${manifest.entries.length}`,
    );
  }
  const articlesDir = assertSafeRelativePath(
    typeof manifest.articles_dir === 'string' ? manifest.articles_dir : ARTICLES_DIR,
    'manifest.articles_dir',
  );

  const ids = new Set();
  const oldPaths = new Set();
  const newPaths = new Set();

  for (const [index, entry] of manifest.entries.entries()) {
    if (!entry || typeof entry !== 'object') {
      throw new InventoryError(ERROR_CODES.INVALID_MANIFEST, `Entry ${index} must be an object`);
    }
    for (const field of ['id', 'old_path', 'new_path', 'sha256']) {
      if (typeof entry[field] !== 'string' || entry[field].trim() === '') {
        throw new InventoryError(
          ERROR_CODES.INVALID_MANIFEST,
          `Entry ${index} has invalid or missing ${field}`,
          { index, field },
        );
      }
    }
    if (!/^[a-z][a-z0-9_-]*$/i.test(entry.id) || ids.has(entry.id)) {
      throw new InventoryError(
        ERROR_CODES.INVALID_MANIFEST,
        `Entry ${index} has invalid or duplicate id: ${entry.id}`,
        { index, id: entry.id },
      );
    }
    const oldPath = assertSafeRelativePath(entry.old_path, `entry[${index}].old_path`);
    const newPath = assertSafeRelativePath(entry.new_path, `entry[${index}].new_path`);
    if (oldPath.includes('/') || !oldPath.endsWith('.md')) {
      throw new InventoryError(
        ERROR_CODES.INVALID_MANIFEST,
        `Entry ${index} old_path must be a root-level .md file: ${oldPath}`,
      );
    }
    if (!newPath.startsWith(`${articlesDir}/`) || !newPath.endsWith('.md')) {
      throw new InventoryError(
        ERROR_CODES.INVALID_MANIFEST,
        `Entry ${index} new_path must live under ${articlesDir}/: ${newPath}`,
      );
    }
    if (!/^[a-f0-9]{64}$/.test(entry.sha256)) {
      throw new InventoryError(
        ERROR_CODES.INVALID_MANIFEST,
        `Entry ${index} has an invalid sha256 digest`,
      );
    }
    if (
      entry.bytes !== undefined &&
      (!Number.isInteger(entry.bytes) || entry.bytes < 0)
    ) {
      throw new InventoryError(
        ERROR_CODES.INVALID_MANIFEST,
        `Entry ${index} has an invalid byte size`,
      );
    }
    const oldKey = normalizeSourceKey(oldPath);
    if (oldPaths.has(oldKey)) {
      throw new InventoryError(
        ERROR_CODES.INVALID_MANIFEST,
        `Duplicate normalized old_path at entry ${index}: ${oldPath}`,
      );
    }
    if (newPaths.has(newPath)) {
      throw new InventoryError(
        ERROR_CODES.INVALID_MANIFEST,
        `Duplicate new_path at entry ${index}: ${newPath}`,
      );
    }
    ids.add(entry.id);
    oldPaths.add(oldKey);
    newPaths.add(newPath);
  }
  return manifest;
}

export function parseManifest(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (cause) {
    throw new InventoryError(
      ERROR_CODES.INVALID_MANIFEST,
      `Failed to parse manifest JSON: ${cause.message}`,
      { cause },
    );
  }
  return validateManifest(parsed);
}

export function indexByOldPath(manifest) {
  const index = new Map();
  for (const entry of manifest.entries) {
    index.set(normalizeSourceKey(entry.old_path), entry);
  }
  return index;
}

export function indexById(manifest) {
  const index = new Map();
  for (const entry of manifest.entries) {
    index.set(entry.id, entry);
  }
  return index;
}
