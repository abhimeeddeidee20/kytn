import { createHash } from 'node:crypto';
import path from 'node:path';
import { InventoryError, ERROR_CODES } from './errors.mjs';

export const DEFAULT_ID_PREFIX = 'art';
export const DEFAULT_HASH_LENGTH = 12;

/**
 * Managed repository docs are never part of the article corpus.
 */
export const MANAGED_ROOT_FILES = Object.freeze([
  'README.md',
  'CHANGELOG.md',
  'CONTRIBUTING.md',
  'LICENSE.md',
  'CODE_OF_CONDUCT.md',
]);

const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function assertString(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new InventoryError(
      ERROR_CODES.INVALID_INPUT,
      `${label} must be a non-empty string`,
      { label, value },
    );
  }
}

/**
 * Normalize a source path into a stable, platform-independent key.
 * NFKC unifies full-width and compatibility characters that otherwise
 * produce distinct names for visually identical titles.
 */
export function normalizeSourceKey(oldPath) {
  assertString(oldPath, 'oldPath');
  const unified = oldPath.normalize('NFKC').replace(/\\/g, '/').trim();
  const collapsed = unified.replace(/\s+/g, ' ');
  if (collapsed.split('/').some((segment) => segment === '..' || segment === '.')) {
    throw new InventoryError(
      ERROR_CODES.UNSAFE_PATH,
      `Source path must not contain traversal segments: ${oldPath}`,
      { oldPath },
    );
  }
  return collapsed.toLowerCase();
}

/**
 * Derive a deterministic, filesystem-safe article ID from the original path.
 * The hash keeps IDs short and ASCII-only regardless of CJK filenames.
 */
export function computeStableId(oldPath, {
  prefix = DEFAULT_ID_PREFIX,
  hashLength = DEFAULT_HASH_LENGTH,
} = {}) {
  assertString(prefix, 'prefix');
  if (!/^[a-z][a-z0-9_-]*$/i.test(prefix)) {
    throw new InventoryError(
      ERROR_CODES.INVALID_INPUT,
      `Invalid ID prefix: ${prefix}`,
      { prefix },
    );
  }
  if (!Number.isInteger(hashLength) || hashLength < 6 || hashLength > 32) {
    throw new InventoryError(
      ERROR_CODES.INVALID_INPUT,
      'hashLength must be an integer between 6 and 32',
      { hashLength },
    );
  }
  const digest = createHash('sha256')
    .update(normalizeSourceKey(oldPath), 'utf8')
    .digest('hex');
  return `${prefix}-${digest.slice(0, hashLength)}`;
}

/**
 * Extract a readable title and source tag from a corpus filename of the
 * form "<title>--<source>.md". Files without the separator still get a title.
 */
export function parseArticleFilename(filename) {
  assertString(filename, 'filename');
  const base = path.basename(filename, path.extname(filename)).trim();
  const separator = base.lastIndexOf('--');
  const title = (separator >= 0 ? base.slice(0, separator) : base).trim();
  const source = separator >= 0 ? base.slice(separator + 2).trim() : '';
  if (title === '') {
    throw new InventoryError(
      ERROR_CODES.INVALID_INPUT,
      `Cannot derive a title from filename: ${filename}`,
      { filename },
    );
  }
  return { title, source };
}

/**
 * Validate that a relative repository path stays inside its base directory
 * and does not use reserved Windows device names.
 */
export function assertSafeRelativePath(relativePath, label = 'relativePath') {
  assertString(relativePath, label);
  const normalized = relativePath.replace(/\\/g, '/');
  if (
    path.isAbsolute(normalized) ||
    /^[a-z]:/i.test(normalized) ||
    normalized.split('/').some((s) => s === '' || s === '.' || s === '..')
  ) {
    throw new InventoryError(
      ERROR_CODES.UNSAFE_PATH,
      `${label} must be a clean relative path without traversal: ${relativePath}`,
      { relativePath },
    );
  }
  for (const segment of normalized.split('/')) {
    if (WINDOWS_RESERVED.test(segment.split('.')[0])) {
      throw new InventoryError(
        ERROR_CODES.UNSAFE_PATH,
        `${label} uses a reserved Windows filename segment: ${relativePath}`,
        { relativePath },
      );
    }
  }
  return normalized;
}

export function isManagedRootFile(filename) {
  return MANAGED_ROOT_FILES.includes(filename);
}

export function sha256Text(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
