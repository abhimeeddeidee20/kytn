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

/**
 * Group catalog entries by duplicate kind:
 *   - slug: same normalized title slug
 *   - content: identical body SHA-256
 *   - source: identical normalized source tag
 * Groups are deterministic and sorted by key, then member path.
 */
export function detectDuplicateGroups(entries, { includeSource = true } = {}) {
  if (!Array.isArray(entries)) {
    throw new InventoryError(ERROR_CODES.INVALID_INPUT, 'entries must be an array');
  }
  const builders = new Map([
    ['slug', new Map()],
    ['content', new Map()],
  ]);
  if (includeSource) builders.set('source', new Map());

  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') {
      throw new InventoryError(ERROR_CODES.INVALID_INPUT, 'Each catalog entry must be an object');
    }
    const candidates = [
      ['slug', entry.slug],
      ['content', entry.sha256],
      ...(includeSource ? [['source', entry.source_key ?? entry.source]] : []),
    ];
    for (const [kind, key] of candidates) {
      if (typeof key !== 'string' || key === '') continue;
      const map = builders.get(kind);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(entry.id ?? entry.path);
    }
  }

  const groups = [];
  for (const [kind, map] of builders) {
    for (const [key, members] of map) {
      if (members.length < 2) continue;
      groups.push({
        kind,
        key,
        count: members.length,
        members: [...new Set(members)].sort((a, b) => String(a).localeCompare(String(b), 'en')),
      });
    }
  }
  groups.sort((a, b) =>
    a.kind.localeCompare(b.kind, 'en') || a.key.localeCompare(b.key, 'en'),
  );
  return groups;
}

/**
 * Build the complete catalog from in-memory normalized documents.
 * Uses the prior cache to reuse unchanged index records and reports rebuild
 * statistics in `meta`.
 */
export function buildCatalog(documents, options = {}) {
  if (!Array.isArray(documents)) {
    throw new InventoryError(ERROR_CODES.INVALID_INPUT, 'documents must be an array');
  }
  const cache = options.cache ?? createEmptyCache();
  assertCache(cache);
  const limits = { ...(getValidationRules().limits ?? {}), ...(options.limits ?? {}) };
  const manifestByPath = options.manifestByPath instanceof Map ? options.manifestByPath : null;

  const files = documents.map((doc) => {
    if (!doc || typeof doc !== 'object') {
      throw new InventoryError(ERROR_CODES.INVALID_INPUT, 'Each document must be an object');
    }
    const safePath = assertSafeRelativePath(doc.path, 'path');
    if (typeof doc.text !== 'string') {
      throw new InventoryError(ERROR_CODES.INVALID_INPUT, `Document text must be a string: ${safePath}`);
    }
    return { path: safePath, ...computeContentHash(doc.text) };
  });
  const diff = diffCache(cache, files);
  const docByPath = new Map(files.map((file) => [file.path, file]));
  const changedSet = new Set([...diff.added, ...diff.changed]);
  const reused = new Map();
  let reusedCount = 0;

  for (const filePath of diff.unchanged) {
    if (cache.entries[filePath]?.record) {
      reused.set(filePath, cache.entries[filePath].record);
      reusedCount += 1;
    }
  }

  const entries = [];
  const usedSlugs = new Set();
  for (const record of reused.values()) {
    if (record.slug) usedSlugs.add(record.slug);
  }
  const orderedPaths = [...diff.unchanged, ...diff.added, ...diff.changed]
    .sort((a, b) => a.localeCompare(b, 'en'));

  for (const filePath of orderedPaths) {
    let record;
    if (reused.has(filePath)) {
      record = { ...reused.get(filePath) };
    } else {
      const doc = documents.find((item) => assertSafeRelativePath(item.path, 'path') === filePath);
      record = indexDocument({
        path: filePath,
        text: doc.text,
        manifestByPath,
        limits,
        usedSlugs: options.reuseSlugs ? null : usedSlugs,
      });
    }
    entries.push(record);
  }

  entries.sort((a, b) => a.path.localeCompare(b.path, 'en'));
  const duplicateGroups = detectDuplicateGroups(entries, {
    includeSource: options.includeSourceGroups !== false,
  });
  const nextCache = createEmptyCache();
  for (const entry of entries) {
    const file = docByPath.get(entry.path);
    const { path: _ignored, ...record } = entry;
    nextCache.entries[entry.path] = {
      sha256: file.sha256,
      bytes: file.bytes,
      record,
    };
  }

  return {
    catalog: {
      version: CATALOG_VERSION,
      generated_by: 'scripts/generate-index.mjs',
      count: entries.length,
      by_year: countBy(entries, (entry) => (entry.year === null ? 'unknown' : String(entry.year))),
      by_source: countBy(entries, (entry) => entry.source || '(none)'),
      duplicate_groups: duplicateGroups,
      entries,
    },
    cache: assertCache(nextCache),
    stats: {
      total: entries.length,
      unchanged: diff.unchanged.length,
      added: diff.added.length,
      changed: diff.changed.length,
      removed: diff.removed.length,
      reused: reusedCount,
      rebuilt: changedSet.size,
      incremental: diff.unchanged.length > 0 && reusedCount > 0,
    },
  };
}

function countBy(entries, keyFn) {
  const counts = new Map();
  for (const entry of entries) {
    const key = keyFn(entry);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Object.fromEntries([...counts].sort((a, b) => a[0].localeCompare(b[0], 'en')));
}

/** Render a catalog as deterministic JSON text. */
export function renderCatalog(catalog) {
  return `${stableStringify(catalog)}\n`;
}

/**
 * Build a catalog from an articles directory on disk, persisting both the
 * catalog JSON and the hash cache when output paths are provided.
 */
export async function generateCatalog(options = {}) {
  const rootDir = options.rootDir ?? process.cwd();
  const articlesDir = path.resolve(rootDir, options.articlesDir ?? 'content/articles');
  const catalogPath = options.catalogPath
    ? path.resolve(rootDir, options.catalogPath)
    : path.resolve(rootDir, DEFAULT_CATALOG_PATH);
  const cachePath = options.cachePath
    ? path.resolve(rootDir, options.cachePath)
    : path.resolve(rootDir, DEFAULT_INDEX_CACHE_PATH);
  const force = options.force === true;

  let stat;
  try {
    stat = await fs.stat(articlesDir);
  } catch (error) {
    throw new InventoryError(
      ERROR_CODES.SOURCE_MISSING,
      `Articles directory not found: ${articlesDir}`,
      { path: articlesDir, cause: error.code },
    );
  }
  if (!stat.isDirectory()) {
    throw new InventoryError(ERROR_CODES.INVALID_INPUT, `Not a directory: ${articlesDir}`);
  }

  const names = (await fs.readdir(articlesDir)).filter((name) => name.toLowerCase().endsWith('.md')).sort();
  const documents = [];
  for (const name of names) {
    const relativePath = `${(options.articlesDir ?? 'content/articles').replace(/\\/g, '/').replace(/\/+$/, '')}/${name}`;
    const text = await fs.readFile(path.join(articlesDir, name), 'utf8');
    documents.push({ path: relativePath, text });
  }

  let manifestByPath = null;
  const manifestPath = path.resolve(rootDir, options.manifestPath ?? 'config/manifest.json');
  try {
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
    if (Array.isArray(manifest.entries)) {
      manifestByPath = new Map(manifest.entries.map((entry) => [entry.new_path, entry]));
    }
  } catch (error) {
    if (error.code !== 'ENOENT') {
      throw new InventoryError(
        ERROR_CODES.INVALID_MANIFEST,
        `Cannot read manifest at ${manifestPath}: ${error.message}`,
      );
    }
  }

  const existingCache = force ? createEmptyCache() : await loadCache(cachePath);
  const result = buildCatalog(documents, { cache: existingCache, manifestByPath });
  if (options.dryRun !== true) {
    await fs.mkdir(path.dirname(catalogPath), { recursive: true });
    await fs.writeFile(catalogPath, renderCatalog(result.catalog), 'utf8');
    await saveCache(cachePath, result.cache);
  }
  return { ...result, catalogPath, cachePath };
}
