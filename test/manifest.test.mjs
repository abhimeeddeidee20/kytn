import test from 'node:test';
import assert from 'node:assert/strict';
import { buildManifest, validateManifest, parseManifest, MANIFEST_VERSION } from '../scripts/lib/manifest.mjs';
import { InventoryError, ERROR_CODES } from '../scripts/lib/errors.mjs';
import { computeStableId, sha256Text } from '../scripts/lib/ids.mjs';

function sample() {
  return [
    { path: '2026 乙.md', content: 'second content' },
    { path: '2026 甲.md', content: 'first content' },
    { path: 'README.md', content: '# ignored' },
  ];
}

test('buildManifest produces stable sorted entries and skips managed docs', () => {
  const manifest = buildManifest(sample());
  assert.equal(manifest.version, MANIFEST_VERSION);
  assert.equal(manifest.count, 2);
  assert.equal(manifest.entries.length, 2);
  for (const entry of manifest.entries) {
    assert.equal(entry.id, computeStableId(entry.old_path));
    assert.equal(entry.new_path, `content/articles/${entry.id}.md`);
    assert.equal(entry.sha256, sha256Text(sample().find((f) => f.path === entry.old_path).content));
    assert.equal(entry.bytes, Buffer.byteLength(sample().find((f) => f.path === entry.old_path).content, 'utf8'));
  }
  const keys = manifest.entries.map((e) => e.old_path);
  assert.deepEqual(keys, [...keys].sort((a, b) => a.localeCompare(b, 'en')));
  assert.doesNotThrow(() => validateManifest(manifest));
});

test('buildManifest rejects collisions, nested sources, and bad content', () => {
  assert.throws(() => buildManifest([
    { path: 'abc.md', content: 'a' },
    { path: 'ＡＢＣ.md', content: 'b' },
  ]), (err) => err instanceof InventoryError && err.code === ERROR_CODES.TARGET_CONFLICT);

  assert.throws(() => buildManifest([{ path: 'dir/a.md', content: 'x' }]), (err) =>
    err instanceof InventoryError && err.code === ERROR_CODES.INVALID_INPUT);

  assert.throws(() => buildManifest([{ path: 'a.md' }]), (err) =>
    err instanceof InventoryError && err.code === ERROR_CODES.INVALID_INPUT);
});

test('validateManifest catches malformed manifests', () => {
  const good = buildManifest(sample());
  assert.throws(() => validateManifest(null), (err) => err.code === ERROR_CODES.INVALID_MANIFEST);
  assert.throws(() => validateManifest({ ...good, version: 99 }), (err) => err.code === ERROR_CODES.INVALID_MANIFEST);
  assert.throws(() => validateManifest({ ...good, count: 99 }), (err) => err.code === ERROR_CODES.INVALID_MANIFEST);

  const badHash = structuredClone(good);
  badHash.entries[0].sha256 = 'not-a-hash';
  assert.throws(() => validateManifest(badHash), (err) => err.code === ERROR_CODES.INVALID_MANIFEST);

  const badPath = structuredClone(good);
  badPath.entries[0].new_path = 'content/other/art-1.md';
  assert.throws(() => validateManifest(badPath), (err) => err.code === ERROR_CODES.INVALID_MANIFEST);

  const dupId = structuredClone(good);
  dupId.entries[1].id = dupId.entries[0].id;
  assert.throws(() => validateManifest(dupId), (err) => err.code === ERROR_CODES.INVALID_MANIFEST);

  assert.throws(() => parseManifest('{bad json'), (err) => err.code === ERROR_CODES.INVALID_MANIFEST);
  assert.equal(parseManifest(JSON.stringify(good)).count, 2);
});
