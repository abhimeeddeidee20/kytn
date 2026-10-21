/**
 * Reading layer for archived Markdown articles.
 * Keeps raw file I/O and strict path validation out of parsing and metadata logic.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { InventoryError, ERROR_CODES } from '../../../scripts/lib/errors.mjs';
import { assertSafeRelativePath } from '../../../scripts/lib/ids.mjs';

export const FRONTMATTER_DELIMITER = '---';

/**
 * Split a Markdown document into parsed frontmatter fields and the body.
 * Frontmatter must be delimited by `---` lines at the very start of the file.
 * Content is a simple `key: value` mapping; quoted values and inline arrays
 * of the form `[a, b]` are supported.
 *
 * @param {string} text Raw Markdown content
 * @returns {{ frontmatter: Record<string, unknown>, body: string, hasFrontmatter: boolean }}
 */
