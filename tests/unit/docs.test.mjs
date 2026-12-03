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
const pkg = JSON.parse(read('package.json'));
const rules = JSON.parse(read('config/validation-rules.json'));
const manifest = parseManifest(read(MANIFEST_PATH));

describe('documentation consistency', () => {
  it('documents every package script and matches the current version', () => {
    assert.equal(pkg.version, '0.7.0');
    assert.match(changelog, new RegExp(`## \\[${pkg.version}\\] - 2026-12-10`));
    for (const [name, command] of Object.entries(pkg.scripts)) {
      assert.ok(readme.includes(name), `README.md missing npm script: ${name}`);
      if (name !== 'ci') {
        assert.ok(usage.includes(name), `docs/usage.md missing npm script: ${name}`);
      }
      assert.ok(
        command.startsWith('node ') || command.includes('npm ') || command.startsWith('bash '),
        `Unexpected script: ${name}`,
      );
    }
  });

  it('documents all CLI entry points and their flags', () => {
    for (const cli of [
      'scripts/inventory-content.mjs',
      'scripts/generate-index.mjs',
      'scripts/generate-migration-map.mjs',
    ]) {
      assert.ok(readme.includes(cli), `README.md missing CLI: ${cli}`);
      assert.ok(usage.includes(cli), `docs/usage.md missing CLI: ${cli}`);
    }
    for (const flag of [
      '--dry-run', '--verify', '--force', '--root', '--catalog', '--cache', '--help',
    ]) {
      assert.ok(usage.includes(flag), `docs/usage.md missing flag: ${flag}`);
    }
    assert.ok(usage.includes('`--dry-run` and `--verify` cannot be combined'));
  });

  it('documents every validation rule in usage and troubleshooting', () => {
    const ruleIds = Object.keys(rules.rules);
    assert.ok(ruleIds.length >= 17);
    for (const ruleId of ruleIds) {
      assert.ok(usage.includes(ruleId), `docs/usage.md missing rule: ${ruleId}`);
      assert.ok(
        troubleshooting.includes(ruleId),
        `docs/troubleshooting.md missing rule: ${ruleId}`,
      );
    }
  });

  it('documents all typed error codes with recovery guidance', () => {
    for (const code of Object.values(ERROR_CODES)) {
      assert.ok(usage.includes(code), `docs/usage.md missing error code: ${code}`);
      assert.ok(
        troubleshooting.includes(code),
        `docs/troubleshooting.md missing error code: ${code}`,
      );
    }
  });

  it('keeps the generated migration map in sync with the manifest', () => {
    const map = read('docs/migration-map.md');
    assert.equal(map, renderMigrationMap(manifest));
    assert.equal(map.match(/^\| `art-[a-f0-9]{12}` \|/gm).length, manifest.count);
    assert.ok(map.includes(`all ${manifest.count} baseline articles`));
    // Spot-check first and last manifest entries.
    for (const entry of [manifest.entries[0], manifest.entries.at(-1)]) {
      assert.ok(map.includes(`| \`${entry.id}\` |`), `Missing ID ${entry.id}`);
      assert.ok(map.includes(`\`${entry.sha256.slice(0, 12)}\``));
    }
  });

  it('links every supporting document from README and covers key topics', () => {
    for (const doc of [
      'CHANGELOG.md',
      'docs/usage.md',
      'docs/troubleshooting.md',
      'docs/contributing.md',
      'docs/migration-map.md',
    ]) {
      assert.ok(readme.includes(doc), `README.md does not link ${doc}`);
    }
    for (const section of ['Quickstart', 'Command reference', 'Validation at a glance', 'Migration map']) {
      assert.ok(readme.includes(section), `README.md missing section: ${section}`);
    }
    assert.ok(usage.includes('## Validation reference'));
    assert.ok(troubleshooting.includes('## Error-code recovery table'));
    assert.ok(contributing.includes('## Pull request checklist'));
    assert.ok(allDocs.includes('2026-12-10'));
  });

  it('consolidates version history in CHANGELOG in descending order', () => {
    const versions = [...changelog.matchAll(/^## \[(\d+\.\d+\.\d+)\] - /gm)].map((m) => m[1]);
    assert.deepEqual(versions, ['0.7.0', '0.6.0', '0.5.0', '0.4.0', '0.3.0', '0.2.0', '0.1.0']);
    for (const version of versions) {
      assert.ok(changelog.includes(`[${version}]: #`), `Missing link target for ${version}`);
    }
  });
});
