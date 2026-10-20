/**
 * Frontmatter schema loading and structural checks.
 * Single source of truth shared by the filename parser and metadata normalizer.
 */
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { InventoryError, ERROR_CODES } from '../../../scripts/lib/errors.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_SCHEMA_PATH = path.resolve(here, '../../../config/content-schema.json');

let cachedSchema = null;

export function assertContentSchema(schema) {
  if (!schema || typeof schema !== 'object' || schema.type !== 'object') {
    throw new InventoryError(ERROR_CODES.UNSUPPORTED_SCHEMA, 'Schema must describe an object');
  }
  if (!Array.isArray(schema.required) || !schema.properties || typeof schema.properties !== 'object') {
    throw new InventoryError(
      ERROR_CODES.UNSUPPORTED_SCHEMA,
      'Schema must declare required fields and properties',
    );
  }
  return schema;
}
