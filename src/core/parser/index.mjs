/**
 * Filename parser for the mixed corpus patterns documented in
 * config/content-schema.json:
 *   - "YYYY title--source.md"         (year-space)
 *   - "YYYYtitle--source.md"          (year-compact)
 *   - "title--source.md"              (no-year)
 * The common contract is "<title>--<source>.md" with '--' as the final delimiter.
 */
import path from 'node:path';
import { InventoryError, ERROR_CODES } from '../../../scripts/lib/errors.mjs';
import { normalizeSourceKey, parseArticleFilename } from '../../../scripts/lib/ids.mjs';
import { loadContentSchemaSync } from '../metadata/schema.mjs';

export const FILENAME_DELIMITER = '--';
export const MARKDOWN_EXT = '.md';
export const YEAR_PREFIX = /^(\d{4})(?:\s+(.*)|(.+))$/s;

/**
 * Derive the normalized title, source, year and pattern from a corpus filename.
 * Throws INVALID_FILENAME for non-Markdown or empty input.
 */
