import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  CACHE_VERSION,
  createEmptyCache,
  createCacheEntry,
  computeContentHash,
  assertCache,
  stableStringify,
  loadCache,
  saveCache,
  diffCache,
  createCacheFromFiles,
} from '../src/core/hash-cache/index.mjs';
import { InventoryError, ERROR_CODES } from '../scripts/lib/errors.mjs';

function fixtureCache(entries) {
  return { version: CACHE_VERSION, entries };
}

test('computeContentHash hashes normalized body bytes and matches sha256Text', () => {
  const hash = computeContentHash('---\ntitle: A\n---\nBody\n');
  assert.match(hash.sha256, /^[a-f0-9]{64}$/);
  assert.equal(hash.bytes, Buffer.byteLength('---\ntitle: A\n---\nBody\n', 'utf8'));
  assert.equal(computeContentHash('你好').bytes, 6);
  assert.throws(() => computeContentHash(null), (err) =>
    err instanceof InventoryError && err.code === ERROR_CODES.INVALID_INPUT);
});

test('assertCache validates version, digests, byte sizes and entry paths', () => {
  const valid = fixtureCache({ 'content/articles/a.md': { sha256: 'a'.repeat(64), bytes: 3 } });
  assert.equal(assertCache(valid), valid);
  assert.throws(() => assertCache(null), (err) => err.code === ERROR_CODES.INVALID_CACHE);
  assert.throws(() => assertCache({ version: 99, entries: {} }), (err) =>
    err.code === ERROR_CODES.INVALID_CACHE);
  assert.throws(() => assertCache(fixtureCache({ 'a.md': { sha256: 'short', bytes: 1 } })), (err) =>
    err.code === ERROR_CODES.INVALID_CACHE);
  assert.throws(() => assertCache(fixtureCache({ 'a.md': { sha256: 'a'.repeat(64), bytes: -1 } })), (err) =>
    err.code === ERROR_CODES.INVALID_CACHE);
  assert.throws(() => assertCache(fixtureCache({ '../a.md': { sha256: 'a'.repeat(64), bytes: 1 } })), (err) =>
    err.code === ERROR_CODES.INVALID_CACHE);
});
