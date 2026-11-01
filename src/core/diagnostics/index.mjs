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

