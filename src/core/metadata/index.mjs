/**
 * Metadata normalization and validation against config/content-schema.json.
 * Produces the canonical frontmatter record attached to migrated articles.
 */
import path from 'node:path';
import { InventoryError, ERROR_CODES } from '../../../scripts/lib/errors.mjs';
import { sha256Text } from '../../../scripts/lib/ids.mjs';
import { parseManifestFilename } from '../parser/index.mjs';
import {
  assertContentSchema,
  getCachedSchema,
  loadContentSchema,
  loadContentSchemaSync,
  DEFAULT_SCHEMA_PATH,
} from './schema.mjs';

export {
  assertContentSchema,
  getCachedSchema,
  loadContentSchema,
  loadContentSchemaSync,
  DEFAULT_SCHEMA_PATH,
};

/**
 * Normalize a title by collapsing whitespace and NFKC-normalizing width variants.
 */
export function normalizeTitle(title) {
  if (typeof title !== 'string' || title.trim() === '') {
    throw new InventoryError(ERROR_CODES.INVALID_METADATA, 'title must be a non-empty string');
  }
  return title.normalize('NFKC').replace(/\s+/g, ' ').trim();
}

/**
 * Normalize a source tag (empty string is allowed for separator-less filenames).
 */
export function normalizeSource(source) {
  if (source === null || source === undefined) return '';
  if (typeof source !== 'string') {
    throw new InventoryError(ERROR_CODES.INVALID_METADATA, 'source must be a string');
  }
  return source.normalize('NFKC').replace(/\s+/g, ' ').trim();
}

/**
 * Normalize taxonomy tags: unique, non-empty, trimmed strings.
 */
export function normalizeTags(tags) {
  if (tags === undefined || tags === null) return [];
  if (!Array.isArray(tags)) {
    throw new InventoryError(ERROR_CODES.INVALID_METADATA, 'tags must be an array');
  }
  const result = [];
  for (const tag of tags) {
    if (typeof tag !== 'string') {
      throw new InventoryError(ERROR_CODES.INVALID_METADATA, 'Each tag must be a string');
    }
    const clean = tag.normalize('NFKC').replace(/\s+/g, ' ').trim();
    if (clean === '') continue;
    if (!result.includes(clean)) result.push(clean);
  }
  return result;
}

/**
 * Build canonical frontmatter from a manifest entry and the article body.
 * All values are checked against the schema's required fields and constraints.
 */
