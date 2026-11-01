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
export function checkLink(url, policy) {
  if (typeof url !== 'string' || url.trim() === '') {
    return { safe: false, reason: 'EMPTY_URL' };
  }
  if (CONTROL_CHARS.test(url)) {
    return { safe: false, reason: 'CONTROL_CHARACTER' };
  }
  const decoded = (() => {
    try {
      return decodeURIComponent(url);
    } catch {
      return url;
    }
  })();
  // Detect obfuscated schemes such as "java&#x73;cript:" or "java\tscript:"
  const schemeProbe = decoded.replace(/[\s\u0000-\u0020]+/g, '').toLowerCase();
  const blocked = (policy.blockedProtocols ?? []).map((p) => p.toLowerCase());
  for (const protocol of blocked) {
    if (schemeProbe.startsWith(`${protocol}:`) || schemeProbe.startsWith(`&#${protocol}:`)) {
      return { safe: false, reason: 'BLOCKED_PROTOCOL', protocol };
    }
  }

  if (url.startsWith('//')) {
    return { safe: policy.allowProtocolRelative !== false, reason: 'PROTOCOL_RELATIVE' };
  }

  const schemeMatch = /^([a-z][a-z0-9+.-]*):/i.exec(url);
  if (schemeMatch) {
    const protocol = schemeMatch[1].toLowerCase();
    const allowed = (policy.allowedProtocols ?? ['https', 'http', 'mailto']).map((p) => p.toLowerCase());
    if (!allowed.includes(protocol)) {
      return { safe: false, reason: 'DISALLOWED_PROTOCOL', protocol };
    }
    if (policy.requireHttps && protocol !== 'https') {
      return { safe: false, reason: 'HTTPS_REQUIRED', protocol };
    }
    if (protocol === 'mailto') {
      return { safe: true, reason: 'OK', protocol };
    }
    let host;
    try {
      host = new URL(url).hostname.toLowerCase();
    } catch {
      return { safe: false, reason: 'INVALID_URL', protocol };
    }
    if (host === '') return { safe: false, reason: 'EMPTY_HOST', protocol };
    const blockedHosts = (policy.blockedHosts ?? []).map((h) => h.toLowerCase());
    if (blockedHosts.includes(host)) {
      return { safe: false, reason: 'BLOCKED_HOST', protocol, host };
    }
    for (const pattern of policy.blockedHostPatterns ?? []) {
      try {
        if (new RegExp(pattern, 'i').test(host)) {
          return { safe: false, reason: 'BLOCKED_HOST_PATTERN', protocol, host };
        }
      } catch {
        // Ignore invalid custom patterns rather than crashing the validator.
      }
    }
    return { safe: true, reason: 'OK', protocol, host };
  }

  // Relative or fragment-only link
  if (policy.allowRelativeLinks === false) {
    return { safe: false, reason: 'RELATIVE_LINK_DISALLOWED' };
  }
  if (/^(?:[a-z0-9-]+:)?(?:\\|%5c)/i.test(url)) {
    return { safe: false, reason: 'OBFUSCATED_SCHEME' };
  }
  return { safe: true, reason: 'RELATIVE' };
}

/**
 * Scan a Markdown document for unsafe links.
 * Returns an array of findings with line numbers and reasons.
 */
export function checkDocumentLinks(text, policy) {
  const findings = [];
  const maxLength = policy.maxLinkLength ?? Infinity;
  for (const link of extractLinks(text)) {
    if (link.url.length > maxLength) {
      findings.push({ ...link, safe: false, reason: 'LINK_TOO_LONG' });
      continue;
    }
    const result = checkLink(link.url, policy);
    if (!result.safe) findings.push({ ...link, ...result });
  }
  return findings;
}
