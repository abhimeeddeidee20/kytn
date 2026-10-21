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
export function parseCorpusFilename(filename, schema = null) {
  if (typeof filename !== 'string' || filename.trim() === '') {
    throw new InventoryError(ERROR_CODES.INVALID_FILENAME, 'Filename must be a non-empty string');
  }
  const trimmed = filename.trim();
  if (trimmed.includes('/') || trimmed.includes('\\')) {
    throw new InventoryError(
      ERROR_CODES.INVALID_FILENAME,
      `Expected a bare filename, got a path: ${filename}`,
      { filename },
    );
  }
  if (!trimmed.toLowerCase().endsWith(MARKDOWN_EXT)) {
    throw new InventoryError(
      ERROR_CODES.INVALID_FILENAME,
      `Expected a ${MARKDOWN_EXT} filename: ${filename}`,
      { filename },
    );
  }

  const spec = schema ?? loadContentSchemaSync();
  const { title: rawTitle, source } = parseArticleFilename(trimmed);
  const yearMatch = YEAR_PREFIX.exec(rawTitle);
  const year = yearMatch ? Number(yearMatch[1]) : null;
  let title = rawTitle;
  let pattern = 'no-year';

  if (yearMatch) {
    const minYear = spec?.properties?.year?.minimum ?? 1900;
    const maxYear = spec?.properties?.year?.maximum ?? 2100;
    if (year < minYear || year > maxYear) {
      throw new InventoryError(
        ERROR_CODES.INVALID_FILENAME,
        `Year ${year} outside schema range ${minYear}-${maxYear}: ${filename}`,
        { filename, year },
      );
    }
    const tail = yearMatch[2] ?? yearMatch[3] ?? '';
    title = tail.trim();
    // A space after the year marks the "YYYY title" family; otherwise compact.
    pattern = yearMatch[2] !== undefined ? 'year-space' : 'year-compact';
  }

  if (title === '') {
    throw new InventoryError(
      ERROR_CODES.INVALID_FILENAME,
      `Cannot derive a title from filename: ${filename}`,
      { filename },
    );
  }
  const maxSourceLength = spec?.properties?.source?.maxLength ?? Infinity;
  if (source.length > maxSourceLength) {
    throw new InventoryError(
      ERROR_CODES.INVALID_FILENAME,
      `Source tag exceeds ${maxSourceLength} characters: ${filename}`,
      { filename },
    );
  }

  return {
    original_filename: trimmed,
    title,
    source,
    year,
    pattern,
    source_key: normalizeSourceKey(trimmed),
  };
}

/**
 * Parse the old_path recorded in a manifest entry, which may be root-relative.
 */
export function parseManifestFilename(oldPath, schema = null) {
  if (typeof oldPath !== 'string' || oldPath.trim() === '') {
    throw new InventoryError(ERROR_CODES.INVALID_FILENAME, 'old_path must be a non-empty string');
  }
  return parseCorpusFilename(path.basename(oldPath.replace(/\\/g, '/')), schema);
}
