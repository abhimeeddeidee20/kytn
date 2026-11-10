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

/**
 * Extract a normalized date string (YYYY-MM-DD when a full date is available,
 * otherwise YYYY) and the numeric year from a frontmatter date/year value or
 * a corpus filename year, checking calendar validity against the limits.
 */
export function extractDate(value, limits = {}) {
  const check = validateDate(value, limits);
  if (!check.valid) {
    throw new InventoryError(ERROR_CODES.INVALID_METADATA, check.error, { value });
  }
  const date = check.month !== null && check.day !== null
    ? `${String(check.year).padStart(4, '0')}-${String(check.month).padStart(2, '0')}-${String(check.day).padStart(2, '0')}`
    : String(check.year).padStart(4, '0');
  return { date, year: check.year };
}

/**
 * Derive one catalog entry from raw Markdown text and its repository path.
 * Frontmatter wins over manifest / filename fallbacks for title, source, date
 * and tags; the body hash is always computed from the normalized content.
 */
export function indexDocument({
  path: filePath,
  text,
  manifestByPath = null,
  limits = {},
  usedSlugs = null,
} = {}) {
  const safePath = assertSafeRelativePath(filePath, 'path');
  if (typeof text !== 'string') {
    throw new InventoryError(ERROR_CODES.INVALID_INPUT, 'Document text must be a string');
  }
  const { frontmatter, body } = splitFrontmatter(text);
  const base = path.basename(safePath.replace(/\\/g, '/'));
  const manifestEntry = manifestByPath instanceof Map
    ? manifestByPath.get(safePath)
    : null;
  let fallback = null;
  try {
    fallback = parseManifestFilename(manifestEntry?.old_path ?? base);
  } catch (error) {
    if (error.code !== ERROR_CODES.INVALID_FILENAME) throw error;
  }

  const rawTitle = frontmatter.title ?? fallback?.title;
  const rawSource = frontmatter.source ?? fallback?.source;
  if (typeof rawTitle !== 'string' || rawTitle.trim() === '') {
    throw new InventoryError(ERROR_CODES.INVALID_METADATA, `Missing title for ${safePath}`, { path: safePath });
  }
  const title = normalizeTitle(rawTitle);
  const source = normalizeSource(rawSource);
  const maxSourceLength = limits.maxSourceLength ?? 120;
  if (source.length > maxSourceLength) {
    throw new InventoryError(
      ERROR_CODES.INVALID_METADATA,
      `Source exceeds max length ${maxSourceLength} for ${safePath}`,
      { path: safePath, source },
    );
  }

  const rawDate = frontmatter.date ?? frontmatter.year ?? fallback?.year ?? null;
  const { date, year } = rawDate !== null && rawDate !== '' && rawDate !== undefined
    ? extractDate(rawDate, limits)
    : { date: null, year: null };
  const slug = makeStableSlug(title, {
    maxLength: limits.maxSlugLength ?? 200,
    used: usedSlugs,
  });
  const hash = computeContentHash(body);
  const id = typeof frontmatter.id === 'string' && frontmatter.id.trim() !== ''
    ? frontmatter.id.trim()
    : manifestEntry?.id ?? path.basename(safePath, '.md');
  const tags = normalizeTags(frontmatter.tags);

  return {
    id,
    path: safePath,
    slug,
    title,
    source,
    source_key: source.normalize('NFKC').toLowerCase(),
    date,
    year,
    tags,
    sha256: hash.sha256,
    bytes: hash.bytes,
    content_hash: sha256Text(text),
  };
}
