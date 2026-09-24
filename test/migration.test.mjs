import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runInventory, verifyMigration } from '../scripts/lib/migration.mjs';
import { ERROR_CODES } from '../scripts/lib/errors.mjs';
import { parseArgs } from '../scripts/inventory-content.mjs';

async function makeFixture(files) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kytn-inventory-'));
  for (const [name, content] of Object.entries(files)) {
    await fs.writeFile(path.join(dir, name), content, 'utf8');
  }
  return dir;
}

test('runInventory migrates files, writes manifest, and passes verification', async (t) => {
  const root = await makeFixture({
    '2026 测试甲--财经.md': '# Article A\n',
    '2026 测试乙--政策.md': '# Article B\n',
    'README.md': '# Readme\n',
  });
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  const dry = await runInventory(root, { dryRun: true });
  assert.equal(dry.mode, 'dry-run');
  assert.equal(dry.count, 2);
  assert.equal(await fs.readFile(path.join(root, '2026 测试甲--财经.md'), 'utf8'), '# Article A\n');

  const result = await runInventory(root);
  assert.equal(result.ok, true);
  assert.equal(result.moved, 2);
  assert.equal(result.count, 2);

  const manifest = JSON.parse(await fs.readFile(path.join(root, 'config/manifest.json'), 'utf8'));
  assert.equal(manifest.count, 2);
  for (const entry of manifest.entries) {
    assert.equal(await fs.readFile(path.join(root, ...entry.new_path.split('/')), 'utf8'),
      entry.old_path.startsWith('2026 测试甲') ? '# Article A\n' : '# Article B\n');
    await assert.rejects(() => fs.access(path.join(root, entry.old_path)), { code: 'ENOENT' });
  }

  const verify = await verifyMigration(root);
  assert.equal(verify.ok, true);
  assert.deepEqual(verify.issues, []);

  // Re-running is idempotent.
  const again = await runInventory(root);
  assert.equal(again.ok, true);
  assert.equal(again.moved, 0);
});

test('verifyMigration detects checksum drift, old sources, and untracked files', async (t) => {
  const root = await makeFixture({
    '2026 文章--财经.md': 'original',
    'README.md': '# Readme\n',
    'CHANGELOG.md': '# Changelog\n',
  });
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await runInventory(root);

  const manifest = JSON.parse(await fs.readFile(path.join(root, 'config/manifest.json'), 'utf8'));
  const target = path.join(root, ...manifest.entries[0].new_path.split('/'));
  await fs.writeFile(target, 'tampered', 'utf8');
  await fs.writeFile(path.join(root, manifest.entries[0].old_path), 'original', 'utf8');
  await fs.writeFile(path.join(root, 'content/articles/untracked.md'), 'extra', 'utf8');
  await fs.writeFile(path.join(root, '新文件.md'), 'extra', 'utf8');

  const check = await verifyMigration(root);
  assert.equal(check.ok, false);
  const codes = new Set(check.issues.map((i) => i.code));
  assert.ok(codes.has(ERROR_CODES.CHECKSUM_MISMATCH));
  assert.ok(codes.has(ERROR_CODES.TARGET_CONFLICT));
  assert.ok(codes.has(ERROR_CODES.UNTRACKED_FILE));
});

test('runInventory refuses to overwrite an existing target with different content', async (t) => {
  const root = await makeFixture({ '2026 冲突--财经.md': 'new content' });
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const { computeStableId } = await import('../scripts/lib/ids.mjs');
  const id = computeStableId('2026 冲突--财经.md');
  await fs.mkdir(path.join(root, 'content/articles'), { recursive: true });
  await fs.writeFile(path.join(root, 'content/articles', `${id}.md`), 'different content', 'utf8');

  await assert.rejects(() => runInventory(root), (err) =>
    err.code === ERROR_CODES.TARGET_CONFLICT);
});

test('verifyMigration reports missing manifest cleanly', async (t) => {
  const root = await makeFixture({ 'README.md': '# Readme\n' });
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await assert.rejects(() => verifyMigration(root), (err) =>
    err.code === ERROR_CODES.MANIFEST_MISSING);
});

test('parseArgs validates flags', () => {
  const options = parseArgs(['--dry-run', '--root', 'fixtures/demo']);
  assert.equal(options.dryRun, true);
  assert.equal(options.root, path.resolve('fixtures/demo'));
  assert.throws(() => parseArgs(['--dry-run', '--verify']), (err) => err.code === 'INVALID_INPUT');
  assert.throws(() => parseArgs(['--unknown']), (err) => err.code === 'INVALID_INPUT');
  assert.throws(() => parseArgs(['--root']), (err) => err.code === 'INVALID_INPUT');
});
