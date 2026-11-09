/**
 * Catalog index generation CLI.
 *
 * Usage:
 *   node scripts/generate-index.mjs [--root <dir>] [--force] [--dry-run]
 *                                   [--catalog <path>] [--cache <path>]
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateCatalog } from '../src/core/catalog/index.mjs';
import { InventoryError, ERROR_CODES } from './lib/errors.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
