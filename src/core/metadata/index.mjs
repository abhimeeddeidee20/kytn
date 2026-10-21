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
export function normalizeMetadata(entry, body, options = {}) {
  if (!entry || typeof entry !== 'object') {
    throw new InventoryError(ERROR_CODES.INVALID_METADATA, 'Manifest entry must be an object');
  }
  if (typeof body !== 'string') {
    throw new InventoryError(ERROR_CODES.INVALID_METADATA, 'Article body must be a string');
  }
  const schema = options.schema ?? getCachedSchema();
  assertContentSchema(schema);
  for (const field of schema.required) {
    if (entry[field] === undefined || entry[field] === null || entry[field] === '') {
      throw new InventoryError(
        ERROR_CODES.INVALID_METADATA,
        `Missing required metadata field: ${field}`,
        { field },
      );
    }
  }

  const parsed = parseManifestFilename(entry.old_path, schema);
  const id = String(entry.id).trim();
  if (!/^[a-z][a-z0-9_-]*$/i.test(id)) {
    throw new InventoryError(ERROR_CODES.INVALID_METADATA, `Invalid article id: ${id}`, { id });
  }
  const title = normalizeTitle(parsed.title);
  const source = normalizeSource(parsed.source);
  const year = parsed.year;
  const maxSourceLength = schema.properties.source?.maxLength ?? Infinity;
  if (source.length > maxSourceLength) {
    throw new InventoryError(
      ERROR_CODES.INVALID_METADATA,
      `Source exceeds maxLength ${maxSourceLength}`,
      { source },
    );
  }
  if (title.length < (schema.properties.title?.minLength ?? 1)) {
    throw new InventoryError(ERROR_CODES.INVALID_METADATA, 'Normalized title is too short');
  }

  const metadata = {
    id,
    title,
    source,
    year,
    original_filename: path.basename(entry.old_path.replace(/\\/g, '/')),
    old_path: entry.old_path,
    new_path: entry.new_path,
    sha256: sha256Text(body),
    bytes: Buffer.byteLength(body, 'utf8'),
    pattern: parsed.pattern,
    tags: normalizeTags(options.tags),
  };

  validateMetadata(metadata, schema);
  return metadata;
}

/**
 * Validate a frontmatter object against the schema's declared constraints.
 * Unknown keys are rejected when additionalProperties is false.
 */
export function validateMetadata(metadata, schema = null) {
  const spec = schema ?? getCachedSchema();
  assertContentSchema(spec);
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    throw new InventoryError(ERROR_CODES.INVALID_METADATA, 'Metadata must be an object');
  }
  if (spec.additionalProperties === false) {
    for (const key of Object.keys(metadata)) {
      if (!Object.hasOwn(spec.properties, key)) {
        throw new InventoryError(ERROR_CODES.INVALID_METADATA, `Unknown metadata field: ${key}`, { key });
      }
    }
  }
  for (const key of spec.required) {
    if (metadata[key] === undefined) {
      throw new InventoryError(ERROR_CODES.INVALID_METADATA, `Missing required field: ${key}`, { key });
    }
  }
  for (const [key, value] of Object.entries(metadata)) {
    const rule = spec.properties[key];
    if (!rule) continue;
    validateField(key, value, rule);
  }
  return metadata;
}

function validateField(key, value, rule) {
  const fail = (message) => {
    throw new InventoryError(ERROR_CODES.INVALID_METADATA, message, { field: key, value });
  };
  switch (rule.type) {
    case 'string':
      if (typeof value !== 'string') fail(`${key} must be a string`);
      if (rule.minLength !== undefined && value.length < rule.minLength) {
        fail(`${key} must be at least ${rule.minLength} characters`);
      }
      if (rule.maxLength !== undefined && value.length > rule.maxLength) {
        fail(`${key} must be at most ${rule.maxLength} characters`);
      }
      if (rule.pattern && !new RegExp(rule.pattern).test(value)) {
        fail(`${key} does not match ${rule.pattern}`);
      }
      break;
    case 'integer':
      if (!Number.isInteger(value)) {
        // JSON Schema allows null only for explicitly nullable fields; year is nullable.
        if (value === null && key === 'year') break;
        fail(`${key} must be an integer`);
      }
      if (typeof value === 'number') {
        if (rule.minimum !== undefined && value < rule.minimum) fail(`${key} is below minimum`);
        if (rule.maximum !== undefined && value > rule.maximum) fail(`${key} is above maximum`);
      }
      break;
    case 'array':
      if (!Array.isArray(value)) fail(`${key} must be an array`);
      for (const item of value) {
        if (typeof item !== 'string') fail(`${key} items must be strings`);
        if (rule.items?.minLength !== undefined && item.length < rule.items.minLength) {
          fail(`${key} contains an empty item`);
        }
        if (rule.items?.maxLength !== undefined && item.length > rule.items.maxLength) {
          fail(`${key} contains an overly long item`);
        }
      }
      if (rule.uniqueItems && new Set(value).size !== value.length) {
        fail(`${key} items must be unique`);
      }
      break;
    default:
      break;
  }
  if (rule.enum && !rule.enum.includes(value)) {
    fail(`${key} must be one of: ${rule.enum.join(', ')}`);
  }
}

/**
 * Convert a metadata record into YAML-compatible frontmatter lines.
 * Strings containing YAML-special characters are double-quoted and escaped.
 */
export function serializeFrontmatter(metadata, schema = null) {
  validateMetadata(metadata, schema);
  const lines = ['---'];
  for (const [key, value] of Object.entries(metadata)) {
    if (value === undefined) continue;
    lines.push(`${key}: ${formatYamlValue(value)}`);
  }
  lines.push('---');
  return lines.join('\n');
}

export function formatYamlValue(value) {
  if (value === null) return 'null';
  if (typeof value === 'boolean' || typeof value === 'number') return String(value);
  if (Array.isArray(value)) {
    return `[${value.map((item) => formatYamlValue(item)).join(', ')}]`;
  }
  const text = String(value);
  if (
    text === '' ||
    /^[\s]|[\s]$/.test(text) ||
    /[:#\[\]{}"'`|>&*?!,%\n\r]/.test(text) ||
    /^(true|false|null|~|\d+)$/i.test(text)
  ) {
    return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;
  }
  return text;
}
