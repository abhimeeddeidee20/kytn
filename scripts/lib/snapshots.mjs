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

/** Compare a value or rendered text against a golden file. */
export async function assertSnapshot(name, actual, options = {}) {
  const target = snapshotPath(name, options.baseDir);
  const rendered = typeof actual === 'string'
    ? normalizeSnapshotText(actual)
    : renderSnapshot(actual);
  if (options.update === true) {
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, rendered, 'utf8');
    return { matched: false, updated: true, path: target };
  }
  let expected;
  try {
    expected = normalizeSnapshotText(await fs.readFile(target, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') {
      throw new InventoryError(
        ERROR_CODES.SOURCE_MISSING,
        `Missing snapshot ${name}; run with --update-snapshots to generate it`,
        { path: target, cause: error.code },
      );
    }
    throw error;
  }
  if (expected !== rendered) {
    throw new InventoryError(
      ERROR_CODES.CHECKSUM_MISMATCH,
      `Snapshot drift detected in ${name}`,
      { path: target, expected, actual: rendered },
    );
  }
  return { matched: true, updated: false, path: target };
}
