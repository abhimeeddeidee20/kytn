/**
 * Catalog indexing for normalized Markdown articles.
 *
 * Extracts stable slugs, titles, sources, dates and duplicate groups from
 * frontmatter (with manifest / filename fallback), and combines them with the
 * hash cache so unchanged articles reuse their previously indexed record.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { InventoryError, ERROR_CODES } from '../../../scripts/lib/errors.mjs';
import { assertSafeRelativePath, sha256Text } from '../../../scripts/lib/ids.mjs';
import { splitFrontmatter } from '../reader/index.mjs';
import { parseManifestFilename } from '../parser/index.mjs';
import { normalizeTitle, normalizeSource, normalizeTags } from '../metadata/index.mjs';
import { slugifyTitle, validateDate } from '../validator/index.mjs';
import { getValidationRules } from '../diagnostics/index.mjs';
import {
  assertCache,
  computeContentHash,
  createCacheFromFiles,
  createEmptyCache,
  diffCache,
  loadCache,
  saveCache,
  stableStringify,
} from '../hash-cache/index.mjs';

export const CATALOG_VERSION = 1;
export const DEFAULT_CATALOG_PATH = 'config/catalog.json';
export const DEFAULT_INDEX_CACHE_PATH = 'config/index-cache.json';

export {
  assertCache,
  computeContentHash,
  createCacheFromFiles,
  createEmptyCache,
  diffCache,
  loadCache,
  saveCache,
  stableStringify,
};

/**
 * Normalize a title into a stable, URL-safe slug with deterministic collision
 * disambiguation. Does not silently truncate: over-long slugs are rejected
 * against limits.maxSlugLength.
 */
export function makeStableSlug(title, { maxLength = 200, used = null } = {}) {
  const base = slugifyTitle(title);
  if (base === '') {
    throw new InventoryError(ERROR_CODES.INVALID_METADATA, 'Cannot derive a slug from title', { title });
  }
  if (base.length > maxLength) {
    throw new InventoryError(
      ERROR_CODES.INVALID_METADATA,
      `Slug exceeds max length ${maxLength}`,
      { slug: base, maxLength },
    );
  }
  if (!used || !used.has(base)) {
    if (used) used.add(base);
    return base;
  }
  let suffix = used.get(base) + 1;
  let candidate = `${base}-${suffix}`;
  while (used.has(candidate) || candidate.length > maxLength) {
    suffix += 1;
    candidate = `${base}-${suffix}`;
  }
  if (candidate.length > maxLength) {
    throw new InventoryError(
      ERROR_CODES.INVALID_METADATA,
      `Cannot disambiguate slug within ${maxLength} characters: ${base}`,
      { slug: base, maxLength },
    );
  }
  used.add(candidate);
  return candidate;
}
