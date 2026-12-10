import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ago, keepFix, kmh, MIN_GAP_MS } from '../src/lib/track';

test('keepFix drops poor accuracy and bursts closer than the minimum gap', () => {
  assert.equal(keepFix({ timestamp: 100_000, accuracy: 250 }, 0), false);
  assert.equal(keepFix({ timestamp: 100_000, accuracy: 8 }, 0), true);
  assert.equal(keepFix({ timestamp: 100_000 + MIN_GAP_MS - 1, accuracy: 8 }, 100_000), false);
  assert.equal(keepFix({ timestamp: 100_000 + MIN_GAP_MS, accuracy: null }, 100_000), true);
});

test('ago / kmh format the sharing stats', () => {
  const now = 1_000_000;
  assert.equal(ago(null, now), '—');
  assert.equal(ago(now - 2000, now), 'just now');
  assert.equal(ago(now - 42_000, now), '42s ago');
  assert.equal(ago(now - 3 * 60_000, now), '3 min ago');
  assert.equal(ago(now - 2 * 3_600_000, now), '2 h ago');
  assert.equal(kmh(10), 36); assert.equal(kmh(-1), null); assert.equal(kmh(null), null);
});
