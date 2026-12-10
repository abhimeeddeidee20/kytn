/**
 * Snapshot / golden-test helpers with deterministic JSON normalization.
 *
 * Golden files are checked against canonical JSON (stable key order, LF line
 * endings, trailing newline). The helper can compare in-memory values or
 * rendered text, and optionally write/update the golden file explicitly.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stableStringify } from '../../src/core/hash-cache/index.mjs';
import { InventoryError, ERROR_CODES } from './errors.mjs';

export const SNAPSHOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  'tests',
  'snapshots',
);

/** Normalize text to LF endings and ensure exactly one trailing newline. */
export function normalizeSnapshotText(text) {
  if (typeof text !== 'string') {
    throw new InventoryError(ERROR_CODES.INVALID_INPUT, 'Snapshot text must be a string');
  }
  return `${text.replace(/\r\n?/g, '\n').replace(/\n+$/, '')}\n`;
}

/** Render any JSON-serializable value into canonical golden text. */
export function renderSnapshot(value) {
  let canonical;
  try {
    canonical = stableStringify(value);
  } catch (error) {
    throw new InventoryError(
      ERROR_CODES.INVALID_INPUT,
      `Snapshot value is not JSON-serializable: ${error.message}`,
      { cause: error },
    );
  }
  return normalizeSnapshotText(canonical);
}

/** Resolve a snapshot path inside tests/snapshots/, rejecting traversal. */
export function snapshotPath(name, baseDir = SNAPSHOT_DIR) {
  if (typeof name !== 'string' || name.trim() === '') {
    throw new InventoryError(ERROR_CODES.INVALID_INPUT, 'Snapshot name must be a non-empty string');
  }
  if (name.includes('\\') || name.includes('..') || path.isAbsolute(name) || /[\x00-\x1f]/.test(name)) {
    throw new InventoryError(ERROR_CODES.UNSAFE_PATH, `Unsafe snapshot name: ${name}`, { name });
  }
  return path.resolve(baseDir, name);
}
