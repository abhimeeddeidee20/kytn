/**
 * Core content validation with boundary checks and actionable diagnostics.
 *
 * Validates file boundaries (empty/oversized), filename variants, frontmatter,
 * required metadata fields, dates, slug uniqueness, and link safety. Every
 * finding is emitted as a diagnostic with a stable ruleId and file path.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { ERROR_CODES, InventoryError } from '../../../scripts/lib/errors.mjs';
import { assertSafeRelativePath } from '../../../scripts/lib/ids.mjs';
import { DiagnosticCollector, getValidationRules, mapErrorToRule } from '../diagnostics/index.mjs';
import { splitFrontmatter } from '../reader/index.mjs';
import { parseCorpusFilename } from '../parser/index.mjs';
import { validateMetadata, getCachedSchema } from '../metadata/index.mjs';
import { checkDocumentLinks } from './links.mjs';

export { checkDocumentLinks, checkLink, extractLinks } from './links.mjs';

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/;
const TIME_SUFFIX = /^\d{4}年\d{1,2}月\d{1,2}日(?:\d{1,2}时\d{1,2}分(?:\d{1,2}秒)?)?$/;
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export function slugifyTitle(title) {
  if (typeof title !== 'string') return '';
  return title
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^\p{L}\p{N}-]+/gu, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Validate a year/date value against the configured year range and calendar.
 * Accepts integer years, "YYYY", ISO dates (YYYY-MM-DD), and Chinese date
 * stamps (YYYY年MM月DD日...). Returns { valid, year, error }.
 */
export function validateDate(value, limits = {}) {
  const minYear = limits.minYear ?? 1900;
  const maxYear = limits.maxYear ?? 2100;
  const isValidYear = (year) => Number.isInteger(year) && year >= minYear && year <= maxYear;

  if (typeof value === 'number' || (typeof value === 'string' && /^\d{4}$/.test(value.trim()))) {
    const year = Number(value);
    return isValidYear(year)
      ? { valid: true, year }
      : { valid: false, year, error: `Year ${year} outside ${minYear}-${maxYear}` };
  }
  if (value === null || value === undefined || value === '') {
    return { valid: false, year: null, error: 'Missing date or year' };
  }
  if (typeof value !== 'string') {
    return { valid: false, year: null, error: 'Date must be a year, ISO date, or Chinese date string' };
  }
  const text = value.trim();
  let year;
  let month = null;
  let day = null;
  const iso = ISO_DATE.exec(text);
  const zh = TIME_SUFFIX.exec(text);
  if (iso) {
    [, year, month, day] = iso.map((part, i) => (i === 0 ? part : Number(part)));
  } else if (zh) {
    const parts = /^(\d{4})年(\d{1,2})月(\d{1,2})日/.exec(text);
    [, year, month, day] = parts.map((part, i) => (i === 0 ? part : Number(part)));
  } else {
    return { valid: false, year: null, error: `Unrecognized date format: ${text}` };
  }
  if (!isValidYear(year)) {
    return { valid: false, year, error: `Year ${year} outside ${minYear}-${maxYear}` };
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return { valid: false, year, error: `Invalid calendar date: ${text}` };
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return { valid: false, year, error: `Impossible calendar date: ${text}` };
  }
  return { valid: true, year, month, day };
}

/**
 * Validate filename variants against the corpus naming contract.
 * Returns { valid, issues } where each issue is { ruleId, message, details }.
 */
export function validateFilenameVariant(filename, { limits = {}, filenamePolicy = {} } = {}) {
  const issues = [];
  const maxLength = limits.maxFilenameLength ?? 240;
  if (typeof filename !== 'string' || filename.trim() === '') {
    return { valid: false, issues: [{ ruleId: 'VAL-MALFORMED-FILENAME', message: 'Filename must be a non-empty string' }] };
  }
  if (filename.includes('/') || filename.includes('\\')) {
    issues.push({ ruleId: 'VAL-UNSAFE-PATH', message: `Expected a bare filename, got a path: ${filename}` });
  }
  const base = filename.trim();
  if (CONTROL_CHARS.test(base)) {
    issues.push({ ruleId: 'VAL-MALFORMED-FILENAME', message: 'Filename contains control characters' });
  }
  if (base.length > maxLength) {
    issues.push({ ruleId: 'VAL-MALFORMED-FILENAME', message: `Filename exceeds ${maxLength} characters` });
  }
  const ext = path.extname(base);
  const allowUpper = filenamePolicy.allowUppercaseExtension !== false;
  if (ext !== '.md' && (!allowUpper || ext.toLowerCase() !== '.md')) {
    issues.push({ ruleId: 'VAL-MALFORMED-FILENAME', message: `Expected a .md extension: ${filename}` });
  }
  if (base === '.md' || base.toLowerCase() === '.md') {
    issues.push({ ruleId: 'VAL-MISSING-TITLE', message: 'Filename has no title stem' });
  }
  const stem = base.slice(0, base.length - ext.length);
  const delimiter = filenamePolicy.delimiter ?? '--';
  const separator = stem.lastIndexOf(delimiter);
  if (separator === -1) {
    if (filenamePolicy.requireDelimiter) {
      issues.push({ ruleId: 'VAL-MISSING-SOURCE', message: `Missing "${delimiter}" separator: ${filename}` });
    }
  } else {
    const titlePart = stem.slice(0, separator).trim();
    const sourcePart = stem.slice(separator + delimiter.length).trim();
    if (titlePart === '') {
      issues.push({ ruleId: 'VAL-MISSING-TITLE', message: `Empty title before "${delimiter}": ${filename}` });
    }
    if (sourcePart === '') {
      issues.push({ ruleId: 'VAL-MISSING-SOURCE', message: `Empty source after "${delimiter}": ${filename}` });
    }
    if (stem.indexOf(delimiter) !== separator) {
      issues.push({
        ruleId: 'VAL-MALFORMED-FILENAME',
        message: `Multiple "${delimiter}" separators; the final separator is authoritative: ${filename}`,
      });
    }
    if (sourcePart.length > (limits.maxTitleLength ?? 300)) {
      issues.push({ ruleId: 'VAL-MALFORMED-FILENAME', message: 'Source tag is excessively long' });
    }
  }
  const yearMatch = /^(\d{4})(?:\s+(.*)|(.+))$/s.exec(stem);
  if (yearMatch) {
    const year = Number(yearMatch[1]);
    const check = validateDate(year, limits);
    if (!check.valid) {
      issues.push({ ruleId: 'VAL-INVALID-DATE', message: check.error });
    }
    if ((yearMatch[2] ?? yearMatch[3] ?? '').trim() === '') {
      issues.push({ ruleId: 'VAL-MISSING-TITLE', message: 'Year prefix has no title text' });
    }
  } else if (/^\d{4}$/.test(stem.trim())) {
    issues.push({ ruleId: 'VAL-MISSING-TITLE', message: 'Filename contains only a year' });
  }
  return { valid: issues.length === 0, issues };
}

/**
 * Validate a single document (raw text plus its repository path).
 * Options: { rules, schema, seenSlugs, seenIds, requireFrontmatter }.
 */
export function validateDocument({
  path: filePath = '<input>',
  text,
  rules = null,
  schema = null,
  seenSlugs = null,
  seenIds = null,
  requireFrontmatter = false,
} = {}) {
  const config = rules ?? getValidationRules();
  const limits = config.limits ?? {};
  const collector = new DiagnosticCollector({ rules: config });
  const safePath = (() => {
    try {
      return assertSafeRelativePath(filePath, 'path');
    } catch (error) {
      collector.addFromError(error, { path: filePath });
      return filePath;
    }
  })();

  if (typeof text !== 'string') {
    collector.add({
      ruleId: 'VAL-EMPTY-FILE',
      path: safePath,
      message: 'Document content must be a string',
    });
    return collector;
  }

  const byteLength = Buffer.byteLength(text, 'utf8');
  if (text.replace(/^\uFEFF/, '').trim() === '') {
    collector.add({
      ruleId: 'VAL-EMPTY-FILE',
      path: safePath,
      details: { bytes: byteLength },
    });
  }
  const maxBytes = limits.maxFileBytes ?? 1048576;
  const maxChars = limits.maxFileChars ?? 1000000;
  if (byteLength > maxBytes || text.length > maxChars) {
    collector.add({
      ruleId: 'VAL-OVERSIZED-DOCUMENT',
      path: safePath,
      message: `Document is ${byteLength} bytes / ${text.length} characters (limit ${maxBytes} bytes / ${maxChars} characters)`,
      details: { bytes: byteLength, characters: text.length, maxBytes, maxChars },
    });
  }

  // Filename variant checks
  const name = path.basename(safePath.replace(/\\/g, '/'));
  for (const issue of validateFilenameVariant(name, {
    limits,
    filenamePolicy: { delimiter: '--', ...(config.filenamePolicy ?? {}) },
  }).issues) {
    collector.add({ ...issue, path: safePath });
  }

  // Frontmatter + body parsing
  let parsed;
  try {
    parsed = splitFrontmatter(text);
  } catch (error) {
    collector.addFromError(error, { path: safePath });
    return collector;
  }
  if (requireFrontmatter && !parsed.hasFrontmatter) {
    collector.add({
      ruleId: 'VAL-INVALID-FRONTMATTER',
      path: safePath,
      line: 1,
      message: 'Frontmatter block is required',
    });
  }
  const { frontmatter, body } = parsed;

  // Required title / source fields
  const title = frontmatter.title ?? (() => {
    try {
      return parseCorpusFilename(name, schema).title;
    } catch {
      return '';
    }
  })();
  const source = frontmatter.source ?? (() => {
    try {
      return parseCorpusFilename(name, schema).source;
    } catch {
      return '';
    }
  })();
  if (typeof title !== 'string' || title.trim() === '') {
    collector.add({ ruleId: 'VAL-MISSING-TITLE', path: safePath, line: 2 });
  }
  if (typeof source !== 'string' || source.trim() === '') {
    collector.add({ ruleId: 'VAL-MISSING-SOURCE', path: safePath, line: 2 });
  }

  // Date / year validation (frontmatter date takes precedence over year)
  const dateValue = frontmatter.date ?? frontmatter.year ?? (() => {
    try {
      return parseCorpusFilename(name, schema).year;
    } catch {
      return null;
    }
  })();
  if (dateValue !== null && dateValue !== undefined && dateValue !== '') {
    const check = validateDate(dateValue, limits);
    if (!check.valid) {
      collector.add({
        ruleId: 'VAL-INVALID-DATE',
        path: safePath,
        line: 2,
        message: check.error,
        details: { value: dateValue },
      });
    }
  }

  // Slug uniqueness and length boundary
  if (typeof title === 'string' && title.trim() !== '') {
    const slug = slugifyTitle(title);
    const maxSlug = limits.maxSlugLength ?? 200;
    if (slug === '') {
      collector.add({
        ruleId: 'VAL-MISSING-TITLE',
        path: safePath,
        message: 'Title has no alphanumeric or CJK characters',
      });
    } else if (slug.length > maxSlug) {
      collector.add({
        ruleId: 'VAL-MALFORMED-FILENAME',
        path: safePath,
        message: `Normalized title slug exceeds ${maxSlug} characters`,
      });
    } else if (seenSlugs) {
      if (seenSlugs.has(slug)) {
        collector.add({
          ruleId: 'VAL-DUPLICATE-SLUG',
          path: safePath,
          details: { slug, conflictWith: seenSlugs.get(slug) },
        });
      } else {
        seenSlugs.set(slug, safePath);
      }
    }
  }

  // Stable ID uniqueness
  if (frontmatter.id !== undefined) {
    const id = String(frontmatter.id);
    if (seenIds) {
      if (seenIds.has(id)) {
        collector.add({
          ruleId: 'VAL-DUPLICATE-ID',
          path: safePath,
          details: { id, conflictWith: seenIds.get(id) },
        });
      } else {
        seenIds.set(id, safePath);
      }
    }
  }

  // Schema constraints on frontmatter fields (unknown keys mapped to VAL-UNKNOWN-FIELD)
  if (parsed.hasFrontmatter) {
    let spec = schema;
    if (!spec) {
      try {
        spec = getCachedSchema();
      } catch (error) {
        collector.addFromError(error, { path: safePath, ruleId: 'VAL-INVALID-SCHEMA' });
      }
    }
    if (spec) {
      try {
        validateMetadata(frontmatter, spec);
      } catch (error) {
        collector.addFromError(error, {
          path: safePath,
          ruleId: error.code === ERROR_CODES.INVALID_METADATA && /^Unknown metadata field/.test(error.message)
            ? 'VAL-UNKNOWN-FIELD'
            : 'VAL-INVALID-METADATA',
        });
      }
    }
  }

  // Link safety on both body and frontmatter string values
  const linkPolicy = {
    maxLinkLength: limits.maxLinkLength,
    ...(config.linkPolicy ?? {}),
  };
  const linkSources = [
    { text: body, offset: text.indexOf(body) },
    ...Object.entries(frontmatter)
      .filter(([, value]) => typeof value === 'string')
      .map(([key, value]) => ({ text: value, offset: 0, field: key })),
  ];
  for (const sourceText of linkSources) {
    for (const finding of checkDocumentLinks(sourceText.text, linkPolicy)) {
      collector.add({
        ruleId: 'VAL-UNSAFE-LINK',
        path: safePath,
        line: sourceText.text === body ? finding.line : 2,
        message: `Unsafe link (${finding.reason}): ${finding.url}`,
        details: {
          url: finding.url,
          reason: finding.reason,
          ...(finding.protocol ? { protocol: finding.protocol } : {}),
          ...(finding.host ? { host: finding.host } : {}),
          ...(sourceText.field ? { field: sourceText.field } : {}),
        },
      });
    }
  }

  return collector;
}

/**
 * Validate a set of documents from disk or provided in memory.
 * Options: { rules, schema, requireFrontmatter, baseDir }.
 */
export async function validateDocuments(documents, options = {}) {
  const config = options.rules ?? getValidationRules();
  const collector = new DiagnosticCollector({ rules: config });
  const seenSlugs = new Map();
  const seenIds = new Map();
  const baseDir = options.baseDir ?? process.cwd();
  const input = documents ?? (await collectManagedArticles(baseDir));

  for (const item of input) {
    let filePath = item.path;
    let text = item.text;
    try {
      filePath = assertSafeRelativePath(filePath, 'path');
    } catch (error) {
      collector.addFromError(error, { path: filePath });
      continue;
    }
    if (text === undefined) {
      const target = path.join(baseDir, ...filePath.split('/'));
      try {
        text = await fs.readFile(target, 'utf8');
      } catch (error) {
        collector.addFromError(error, { path: filePath, ruleId: error.code === 'ENOENT' || error.code === 'EISDIR' ? 'VAL-MISSING-FILE' : undefined });
        continue;
      }
    }
    const single = validateDocument({
      path: filePath,
      text,
      rules: config,
      schema: options.schema ?? null,
      seenSlugs,
      seenIds,
      requireFrontmatter: options.requireFrontmatter ?? false,
    });
    collector.diagnostics.push(...single.diagnostics);
  }
  return collector;
}

export async function collectManagedArticles(rootDir) {
  const dir = path.join(rootDir, 'content', 'articles');
  let names;
  try {
    names = (await fs.readdir(dir, { withFileTypes: true }))
      .filter((item) => item.isFile() && item.name.toLowerCase().endsWith('.md'))
      .map((item) => item.name)
      .sort();
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  return names.map((name) => ({ path: `content/articles/${name}` }));
}

export { DiagnosticCollector, getValidationRules, mapErrorToRule };
