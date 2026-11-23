/**
 * Hash-based cache for incremental catalog rebuilds.
 *
 * The cache stores the SHA-256 digest and byte length of each normalized
 * Markdown file alongside its derived index record (held by the catalog
 * layer). A file is only re-indexed when its content hash changes, when a new
 * file appears, or when a previously indexed file disappears.
 *
 * Cache files are versioned, validated on load, and serialized with sorted
 * keys so repeated runs produce byte-identical output.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { InventoryError, ERROR_CODES } from '../../../scripts/lib/errors.mjs';
import { assertSafeRelativePath, sha256Text } from '../../../scripts/lib/ids.mjs';

export const CACHE_VERSION = 1;
export const DEFAULT_CACHE_PATH = 'config/index-cache.json';
const SHA256_RE = /^[a-f0-9]{64}$/;

/** Create an empty, well-formed cache object. */
export function createEmptyCache() {
  return { version: CACHE_VERSION, entries: {} };
}

/**
 * Validate a cache object's shape and every entry's digest/size.
 * Throws InventoryError(INVALID_CACHE) on malformed input.
 */
export function assertCache(cache) {
  if (!cache || typeof cache !== 'object' || Array.isArray(cache)) {
    throw new InventoryError(ERROR_CODES.INVALID_CACHE, 'Cache must be an object');
  }
  if (cache.version !== CACHE_VERSION) {
    throw new InventoryError(
      ERROR_CODES.INVALID_CACHE,
      `Unsupported cache version: ${cache.version}`,
      { version: cache.version, expected: CACHE_VERSION },
    );
  }
  if (!cache.entries || typeof cache.entries !== 'object' || Array.isArray(cache.entries)) {
    throw new InventoryError(ERROR_CODES.INVALID_CACHE, 'Cache entries must be an object');
  }
  for (const [filePath, entry] of Object.entries(cache.entries)) {
    try {
      assertSafeRelativePath(filePath, 'cache entry path');
    } catch (error) {
      throw new InventoryError(
        ERROR_CODES.INVALID_CACHE,
        `Unsafe cache entry path: ${filePath}`,
        { path: filePath, cause: error.code },
      );
    }
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new InventoryError(ERROR_CODES.INVALID_CACHE, `Invalid cache entry: ${filePath}`, { path: filePath });
    }
    if (typeof entry.sha256 !== 'string' || !SHA256_RE.test(entry.sha256)) {
      throw new InventoryError(
        ERROR_CODES.INVALID_CACHE,
        `Invalid sha256 digest for cached file: ${filePath}`,
        { path: filePath },
      );
    }
    if (!Number.isInteger(entry.bytes) || entry.bytes < 0) {
      throw new InventoryError(
        ERROR_CODES.INVALID_CACHE,
        `Invalid byte length for cached file: ${filePath}`,
        { path: filePath },
      );
    }
  }
  return cache;
}

/** Compute the canonical content hash used as the cache key value. */
export function computeContentHash(text) {
  if (typeof text !== 'string') {
    throw new InventoryError(ERROR_CODES.INVALID_INPUT, 'Content must be a string to hash');
  }
  return {
    sha256: sha256Text(text),
    bytes: Buffer.byteLength(text, 'utf8'),
  };
}

/** Build a single cache entry from a content hash. */
export function createCacheEntry({ sha256, bytes }) {
  if (typeof sha256 !== 'string' || !SHA256_RE.test(sha256)) {
    throw new InventoryError(ERROR_CODES.INVALID_CACHE, 'Invalid sha256 digest for cache entry');
  }
  if (!Number.isInteger(bytes) || bytes < 0) {
    throw new InventoryError(ERROR_CODES.INVALID_CACHE, 'Invalid byte length for cache entry');
  }
  return { sha256, bytes };
}

/** Deterministic JSON serialization with recursively sorted object keys. */
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort((a, b) => a.localeCompare(b, 'en'));
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`).join(',')}}`;
}

/** Load a cache from disk; a missing file yields an empty cache. */
export async function loadCache(filePath) {
  if (typeof filePath !== 'string' || filePath.trim() === '') {
    throw new InventoryError(ERROR_CODES.INVALID_INPUT, 'Cache path must be a non-empty string');
  }
  let text;
  try {
    text = await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return createEmptyCache();
    if (error.code === 'EISDIR') {
      throw new InventoryError(ERROR_CODES.INVALID_CACHE, `Cache path is a directory: ${filePath}`);
    }
    throw error;
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (cause) {
    throw new InventoryError(
      ERROR_CODES.INVALID_CACHE,
      `Cache is not valid JSON at ${filePath}: ${cause.message}`,
      { path: filePath },
    );
  }
  return assertCache(parsed);
}

/** Persist a validated cache with deterministic ordering. */
export async function saveCache(filePath, cache) {
  if (typeof filePath !== 'string' || filePath.trim() === '') {
    throw new InventoryError(ERROR_CODES.INVALID_INPUT, 'Cache path must be a non-empty string');
  }
  assertCache(cache);
  const ordered = createEmptyCache();
  for (const key of Object.keys(cache.entries).sort((a, b) => a.localeCompare(b, 'en'))) {
    ordered.entries[key] = createCacheEntry(cache.entries[key]);
  }
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${stableStringify(ordered)}\n`, 'utf8');
  return Object.keys(ordered.entries).length;
}

/**
 * Compare cached file hashes against the current set of files.
 *
 * @param {object} cache Validated cache object
 * @param {Array<{path: string, sha256: string, bytes: number}>} files Current files
 * @returns {{unchanged: string[], added: string[], changed: string[], removed: string[], stale: string[]}}
 */
export function diffCache(cache, files) {
  assertCache(cache);
  if (!Array.isArray(files)) {
    throw new InventoryError(ERROR_CODES.INVALID_INPUT, 'files must be an array');
  }
  const current = new Map();
  for (const file of files) {
    if (!file || typeof file !== 'object') {
      throw new InventoryError(ERROR_CODES.INVALID_INPUT, 'Each file must be an object');
    }
    const safePath = assertSafeRelativePath(file.path, 'file.path');
    if (current.has(safePath)) {
      throw new InventoryError(ERROR_CODES.TARGET_CONFLICT, `Duplicate file path: ${safePath}`, { path: safePath });
    }
    const entry = createCacheEntry(file);
    current.set(safePath, entry);
  }

  const unchanged = [];
  const added = [];
  const changed = [];
  const stale = [];
  for (const [filePath, entry] of current) {
    const cached = cache.entries[filePath];
    if (!cached) {
      added.push(filePath);
    } else if (cached.sha256 !== entry.sha256 || cached.bytes !== entry.bytes) {
      changed.push(filePath);
    } else {
      unchanged.push(filePath);
    }
  }
  const removed = Object.keys(cache.entries)
    .filter((filePath) => !current.has(filePath))
    .sort((a, b) => a.localeCompare(b, 'en'));
  for (const filePath of removed) stale.push(filePath);

  const byPath = (a, b) => a.localeCompare(b, 'en');
  return {
    unchanged: unchanged.sort(byPath),
    added: added.sort(byPath),
    changed: changed.sort(byPath),
    removed,
    stale,
  };
}

/** Build a fresh cache object from the current file hashes. */
export function createCacheFromFiles(files) {
  const cache = createEmptyCache();
  for (const file of files) {
    const safePath = assertSafeRelativePath(file.path, 'file.path');
    cache.entries[safePath] = createCacheEntry(file);
  }
  return assertCache(cache);
}
