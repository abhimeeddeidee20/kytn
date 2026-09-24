import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeStableId,
  normalizeSourceKey,
  parseArticleFilename,
  assertSafeRelativePath,
  sha256Text,
  isManagedRootFile,
} from '../scripts/lib/ids.mjs';
import { InventoryError, ERROR_CODES } from '../scripts/lib/errors.mjs';

test('computeStableId is deterministic and independent of path separators', () => {
  const a = computeStableId('2026 抖音年度告知--住建动态.md');
  const b = computeStableId('2026 抖音年度告知--住建动态.md');
  const c = computeStableId('2026  抖音年度告知--住建动态.md');
  assert.equal(a, b);
  assert.equal(a, c);
  assert.match(a, /^art-[a-f0-9]{12}$/);
  assert.notEqual(a, computeStableId('2026 其他文章--住建动态.md'));
});

test('computeStableId rejects invalid options and inputs', () => {
  assert.throws(() => computeStableId(''), (err) =>
    err instanceof InventoryError && err.code === ERROR_CODES.INVALID_INPUT);
  assert.throws(() => computeStableId('a.md', { prefix: '1bad' }), (err) =>
    err instanceof InventoryError && err.code === ERROR_CODES.INVALID_INPUT);
  assert.throws(() => computeStableId('a.md', { hashLength: 3 }), (err) =>
    err instanceof InventoryError && err.code === ERROR_CODES.INVALID_INPUT);
});

test('normalizeSourceKey folds full-width and whitespace variants but blocks traversal', () => {
  assert.equal(normalizeSourceKey('ＡＢＣ　测试.md'), normalizeSourceKey('abc 测试.md'));
  assert.equal(normalizeSourceKey('foo\\bar.md'), 'foo/bar.md');
  assert.throws(() => normalizeSourceKey('../secret.md'), (err) =>
    err instanceof InventoryError && err.code === ERROR_CODES.UNSAFE_PATH);
  assert.throws(() => normalizeSourceKey('a/./b.md'), (err) =>
    err instanceof InventoryError && err.code === ERROR_CODES.UNSAFE_PATH);
});

test('parseArticleFilename splits title and source tag', () => {
  assert.deepEqual(
    parseArticleFilename('2026 第一窗口：快3平台--跨洋财经.md'),
    { title: '2026 第一窗口：快3平台', source: '跨洋财经' },
  );
  assert.deepEqual(parseArticleFilename('plain.md'), { title: 'plain', source: '' });
  assert.throws(() => parseArticleFilename('--only-source.md'), (err) =>
    err instanceof InventoryError && err.code === ERROR_CODES.INVALID_INPUT);
});

test('assertSafeRelativePath guards absolute, traversal, and reserved names', () => {
  assert.equal(assertSafeRelativePath('content/articles/art-123.md'), 'content/articles/art-123.md');
  for (const bad of ['/abs/path.md', 'C:\\temp\\a.md', 'a/../b.md', './a.md', 'con.md', 'aux/data.md']) {
    assert.throws(() => assertSafeRelativePath(bad), (err) =>
      err instanceof InventoryError && err.code === ERROR_CODES.UNSAFE_PATH, bad);
  }
});

test('sha256Text and isManagedRootFile behave as expected', () => {
  assert.equal(sha256Text('hello'), '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
  assert.equal(isManagedRootFile('README.md'), true);
  assert.equal(isManagedRootFile('CHANGELOG.md'), true);
  assert.equal(isManagedRootFile('2026 文章.md'), false);
});
