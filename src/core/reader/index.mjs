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
export function splitFrontmatter(text) {
  if (typeof text !== 'string') {
    throw new InventoryError(ERROR_CODES.INVALID_INPUT, 'Markdown content must be a string');
  }
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  if (lines[0] !== FRONTMATTER_DELIMITER) {
    return { frontmatter: {}, body: normalized, hasFrontmatter: false };
  }
  const end = lines.indexOf(FRONTMATTER_DELIMITER, 1);
  if (end === -1) {
    throw new InventoryError(
      ERROR_CODES.INVALID_FRONTMATTER,
      'Unterminated frontmatter block: missing closing "---"',
    );
  }
  const frontmatter = Object.create(null);
  for (let i = 1; i < end; i += 1) {
    const line = lines[i];
    if (line.trim() === '') continue;
    const match = /^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/.exec(line);
    if (!match) {
      throw new InventoryError(
        ERROR_CODES.INVALID_FRONTMATTER,
        `Malformed frontmatter line ${i + 1}: ${line}`,
        { line: i + 1 },
      );
    }
    const [, key, rawValue] = match;
    if (Object.hasOwn(frontmatter, key)) {
      throw new InventoryError(
        ERROR_CODES.INVALID_FRONTMATTER,
        `Duplicate frontmatter key: ${key}`,
        { key },
      );
    }
    frontmatter[key] = parseScalar(rawValue.trim());
  }
  const body = lines.slice(end + 1).join('\n').replace(/^\n/, '');
  return { frontmatter: { ...frontmatter }, body, hasFrontmatter: true };
}

function parseScalar(raw) {
  if (raw === '') return '';
  if (raw.startsWith('[') && raw.endsWith(']')) {
    const inner = raw.slice(1, -1).trim();
    if (inner === '') return [];
    return inner.split(',').map((item) => unquote(item.trim()));
  }
  return unquote(raw);
}

function unquote(value) {
  if (value.length >= 2) {
    const first = value[0];
    if ((first === '"' || first === "'") && value[value.length - 1] === first) {
      return value.slice(1, -1);
    }
  }
  if (value === 'null' || value === '~') return null;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

/**
 * Read an article from disk relative to a root directory and return raw text
 * plus the split frontmatter/body view.
 */
export async function readArticle(rootDir, relativePath) {
  const safePath = assertSafeRelativePath(relativePath, 'relativePath');
  const target = path.join(rootDir, ...safePath.split('/'));
  let text;
  try {
    text = await fs.readFile(target, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EISDIR') {
      throw new InventoryError(
        ERROR_CODES.SOURCE_MISSING,
        `Article not found: ${safePath}`,
        { relativePath: safePath, cause: error.code },
      );
    }
    throw error;
  }
  return { path: safePath, raw: text, ...splitFrontmatter(text) };
}
