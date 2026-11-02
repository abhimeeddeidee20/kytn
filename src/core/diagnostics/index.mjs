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
