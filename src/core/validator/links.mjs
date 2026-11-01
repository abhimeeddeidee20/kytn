/**
 * Link extraction and unsafe-link policy checks for Markdown documents.
 * Covers inline links, reference links, image links, and autolinks while
 * flagging dangerous schemes, protocol-relative URLs, control characters,
 * and hosts blocked by config/validation-rules.json.
 */
const CONTROL_CHARS = /[\u0000-\u001F\u007F]/;

const LINK_PATTERNS = [
  { kind: 'inline', regex: /!?\[[^\]\n]*\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)/g },
  { kind: 'reference', regex: /!?\[[^\]\n]*\]\[([^\]\n]+)\]/g },
  { kind: 'autolink', regex: /<(?:https?|mailto|ftp|file|javascript|data|vbscript):[^>\s]+>/gi },
  { kind: 'bare', regex: /\b(?:https?|mailto|ftp|file|javascript|data|vbscript):[^\s<>"')\]]+/gi },
];

const REFERENCE_DEFINITION = /^\s*\[([^\]\n]+)\]:\s*<?([^>\s]+)>?/gm;

