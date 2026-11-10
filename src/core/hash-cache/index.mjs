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
