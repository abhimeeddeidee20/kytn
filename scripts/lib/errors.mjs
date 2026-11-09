/**
 * Typed error used by the inventory and migration pipeline so callers can
 * branch on machine-readable codes instead of parsing messages.
 */
export class InventoryError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'InventoryError';
    this.code = code;
    this.details = details;
  }
}

export const ERROR_CODES = Object.freeze({
  INVALID_INPUT: 'INVALID_INPUT',
  UNSAFE_PATH: 'UNSAFE_PATH',
  INVALID_MANIFEST: 'INVALID_MANIFEST',
  SOURCE_MISSING: 'SOURCE_MISSING',
  CHECKSUM_MISMATCH: 'CHECKSUM_MISMATCH',
  TARGET_CONFLICT: 'TARGET_CONFLICT',
  MANIFEST_MISSING: 'MANIFEST_MISSING',
  UNTRACKED_FILE: 'UNTRACKED_FILE',
  INVALID_FRONTMATTER: 'INVALID_FRONTMATTER',
  INVALID_FILENAME: 'INVALID_FILENAME',
  INVALID_METADATA: 'INVALID_METADATA',
  UNSUPPORTED_SCHEMA: 'UNSUPPORTED_SCHEMA',
  INVALID_CACHE: 'INVALID_CACHE',
});
