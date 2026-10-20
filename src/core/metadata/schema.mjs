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
