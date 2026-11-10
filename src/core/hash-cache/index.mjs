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
    assertSafeRelativePath(filePath, 'cache entry path');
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
