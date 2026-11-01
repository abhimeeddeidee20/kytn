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

export function extractLinks(text) {
  if (typeof text !== 'string') return [];
  const found = [];
  const seen = new Set();
  const references = new Map();
  for (const match of text.matchAll(REFERENCE_DEFINITION)) {
    references.set(match[1].toLowerCase(), { url: match[2], index: match.index });
  }
  const lineOf = (offset) => text.slice(0, offset).split('\n').length;

  for (const { kind, regex } of LINK_PATTERNS) {
    regex.lastIndex = 0;
    for (const match of text.matchAll(regex)) {
      let url;
      let index;
      if (kind === 'reference') {
        const ref = references.get(match[1].toLowerCase());
        if (!ref) continue;
        url = ref.url;
        index = ref.index;
      } else if (kind === 'autolink' || kind === 'bare') {
        url = match[0].replace(/^<|>$/g, '');
        index = match.index;
      } else {
        url = match[1];
        index = match.index;
      }
      const key = `${index}:${url}`;
      if (seen.has(key)) continue;
      seen.add(key);
      found.push({ url, line: lineOf(index), offset: index, kind });
    }
  }
  return found.sort((a, b) => a.offset - b.offset);
}

/**
 * Classify a URL against the configured link policy.
 * Returns { safe, reason } where reason is a stable short code.
 */
