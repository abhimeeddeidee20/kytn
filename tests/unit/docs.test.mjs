/**
 * Documentation consistency tests.
 *
 * Guards release guidance against drifting from the executable contract:
 * package scripts, CLI flags, validation rule IDs, error codes, manifest
 * entries, and the generated migration map.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ERROR_CODES } from '../../scripts/lib/errors.mjs';
import { parseManifest, MANIFEST_PATH } from '../../scripts/lib/manifest.mjs';
import { renderMigrationMap } from '../../scripts/generate-migration-map.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (relativePath) => readFileSync(path.join(root, relativePath), 'utf8');

const readme = read('README.md');
const changelog = read('CHANGELOG.md');
const usage = read('docs/usage.md');
const troubleshooting = read('docs/troubleshooting.md');
const contributing = read('docs/contributing.md');
const allDocs = [readme, changelog, usage, troubleshooting, contributing].join('\n');
