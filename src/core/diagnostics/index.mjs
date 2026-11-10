/**
 * Diagnostic model and rule catalog for content validation.
 *
 * Every diagnostic carries a stable ruleId (e.g. VAL-EMPTY-FILE), a repository
 * file path, optional line/column coordinates, and remediation guidance sourced
 * from config/validation-rules.json.
 */
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ERROR_CODES } from '../../../scripts/lib/errors.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_RULES_PATH = path.resolve(here, '../../../config/validation-rules.json');
export const SEVERITIES = Object.freeze(['error', 'warning', 'info']);

let cachedRules = null;

export function assertValidationRules(rules) {
  if (!rules || typeof rules !== 'object' || !rules.rules || typeof rules.rules !== 'object') {
    throw new TypeError('Validation rules must be an object with a "rules" catalog');
  }
  if (!rules.limits || typeof rules.limits !== 'object') {
    throw new TypeError('Validation rules must declare a "limits" object');
  }
  if (!rules.linkPolicy || typeof rules.linkPolicy !== 'object') {
    throw new TypeError('Validation rules must declare a "linkPolicy" object');
  }
  return rules;
}

export function loadValidationRulesSync(rulesPath = DEFAULT_RULES_PATH) {
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(rulesPath, 'utf8'));
  } catch (error) {
    throw new TypeError(`Cannot read validation rules at ${rulesPath}: ${error.message}`);
  }
  return assertValidationRules(parsed);
}

export async function loadValidationRules(rulesPath = DEFAULT_RULES_PATH) {
  let parsed;
  try {
    parsed = JSON.parse(await fs.readFile(rulesPath, 'utf8'));
  } catch (error) {
    throw new TypeError(`Cannot read validation rules at ${rulesPath}: ${error.message}`);
  }
  return assertValidationRules(parsed);
}

export function getValidationRules() {
  if (!cachedRules) cachedRules = loadValidationRulesSync();
  return cachedRules;
}

export function setValidationRules(rules) {
  cachedRules = rules ? assertValidationRules(rules) : null;
  return cachedRules;
}

export function getRule(ruleId, rules = null) {
  const catalog = (rules ?? getValidationRules()).rules;
  return catalog[ruleId] ?? null;
}

/**
 * Map legacy typed InventoryError codes to stable diagnostic rule IDs.
 */
export const ERROR_CODE_TO_RULE = Object.freeze({
  [ERROR_CODES.INVALID_INPUT]: 'VAL-MALFORMED-FILENAME',
  [ERROR_CODES.UNSAFE_PATH]: 'VAL-UNSAFE-PATH',
  [ERROR_CODES.INVALID_MANIFEST]: 'VAL-INVALID-METADATA',
  [ERROR_CODES.SOURCE_MISSING]: 'VAL-MISSING-FILE',
  [ERROR_CODES.CHECKSUM_MISMATCH]: 'VAL-CHECKSUM-MISMATCH',
  [ERROR_CODES.TARGET_CONFLICT]: 'VAL-DUPLICATE-ID',
  [ERROR_CODES.MANIFEST_MISSING]: 'VAL-MISSING-FILE',
  [ERROR_CODES.UNTRACKED_FILE]: 'VAL-UNTRACKED-FILE',
  [ERROR_CODES.INVALID_FRONTMATTER]: 'VAL-INVALID-FRONTMATTER',
  [ERROR_CODES.INVALID_FILENAME]: 'VAL-MALFORMED-FILENAME',
  [ERROR_CODES.INVALID_METADATA]: 'VAL-INVALID-METADATA',
  [ERROR_CODES.UNSUPPORTED_SCHEMA]: 'VAL-INVALID-SCHEMA',
  [ERROR_CODES.INVALID_CACHE]: 'VAL-INVALID-METADATA',
});

export function mapErrorToRule(error) {
  if (error && typeof error.ruleId === 'string') return error.ruleId;
  return ERROR_CODE_TO_RULE[error?.code] ?? 'VAL-INVALID-METADATA';
}

/**
 * Create a single diagnostic record, enriched from the rule catalog.
 */
export function createDiagnostic({
  ruleId,
  path: filePath = '<input>',
  line = null,
  column = null,
  message = null,
  details = {},
  severity = null,
  rules = null,
}) {
  const rule = getRule(ruleId, rules);
  if (!rule) {
    throw new TypeError(`Unknown validation rule ID: ${ruleId}`);
  }
  const diagnostic = {
    ruleId,
    severity: severity ?? rule.severity,
    category: rule.category,
    path: filePath,
    message: message ?? rule.message,
    remediation: rule.remediation,
    details,
  };
  if (line !== null && line !== undefined) diagnostic.line = line;
  if (column !== null && column !== undefined) diagnostic.column = column;
  return diagnostic;
}

/**
 * Collect diagnostics for one or many documents and render actionable reports.
 */
export class DiagnosticCollector {
  constructor(options = {}) {
    this.rules = assertValidationRules(options.rules ?? getValidationRules());
    this.diagnostics = [];
  }

  add({ ruleId, path: filePath = '<input>', line = null, column = null, message = null, details = {} }) {
    const diagnostic = createDiagnostic({
      ruleId,
      path: filePath,
      line,
      column,
      message,
      details,
      rules: this.rules,
    });
    this.diagnostics.push(diagnostic);
    return diagnostic;
  }

  addFromError(error, { path: filePath = '<input>', ruleId = null, details = {} } = {}) {
    const resolved = ruleId ?? mapErrorToRule(error);
    return this.add({
      ruleId: resolved,
      path: filePath,
      message: error?.message ?? null,
      details: {
        code: error?.code ?? 'UNEXPECTED_ERROR',
        ...details,
        ...(error?.details ?? {}),
      },
    });
  }

  get errors() {
    return this.diagnostics.filter((d) => d.severity === 'error');
  }

  get warnings() {
    return this.diagnostics.filter((d) => d.severity === 'warning');
  }

  get ok() {
    return this.errors.length === 0;
  }

  forRule(ruleId) {
    return this.diagnostics.filter((d) => d.ruleId === ruleId);
  }

  forPath(filePath) {
    return this.diagnostics.filter((d) => d.path === filePath);
  }

  toJSON() {
    return {
      ok: this.ok,
      errors: this.errors.length,
      warnings: this.warnings.length,
      diagnostics: this.diagnostics,
    };
  }

  format({ verbose = false } = {}) {
    if (this.diagnostics.length === 0) return 'Validation passed: 0 diagnostics.\n';
    const lines = [];
    for (const d of this.diagnostics) {
      const position = d.line !== undefined ? `:${d.line}${d.column !== undefined ? `:${d.column}` : ''}` : '';
      lines.push(`[${d.ruleId}] ${d.severity.toUpperCase()} ${d.path}${position} — ${d.message}`);
      if (verbose) {
        lines.push(`  remediation: ${d.remediation}`);
        if (d.details && Object.keys(d.details).length > 0) {
          lines.push(`  details: ${JSON.stringify(d.details)}`);
        }
      }
    }
    lines.push(
      `Summary: ${this.errors.length} error(s), ${this.warnings.length} warning(s).`,
    );
    return `${lines.join('\n')}\n`;
  }
}

export function formatDiagnostics(diagnostics, options = {}) {
  const collector = new DiagnosticCollector(options);
  collector.diagnostics = [...diagnostics];
  return collector.format(options);
}
