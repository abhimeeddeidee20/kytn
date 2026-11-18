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
