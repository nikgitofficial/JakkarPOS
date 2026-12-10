import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countTotals, toCountedPcs, variancePcs, varianceLabel } from '../src/lib/stock-count';

test('stock count: boxes + pcs to total pcs', () => {
  assert.equal(toCountedPcs(2, 5, 24), 53);
  assert.equal(toCountedPcs(3, 7, 1), 7);          // not sold by the box: boxes are ignored
  assert.equal(toCountedPcs(-1, -5, 24), 0);
  assert.equal(toCountedPcs(100_000, 0, 24), 1_000_000); // capped like the server
});

test('stock count: variance and totals', () => {
  assert.equal(variancePcs(50, 47), -3);
  assert.equal(varianceLabel(0), 'Matches'); assert.equal(varianceLabel(-3), '3 pcs short'); assert.equal(varianceLabel(4), '4 pcs over');
  assert.deepEqual(countTotals([{ systemPcs: 50, countedPcs: 47 }, { systemPcs: 30, countedPcs: 34 }, { systemPcs: 5, countedPcs: 5 }]), { system: 85, counted: 86, short: 3, over: 4 });
  assert.deepEqual(countTotals([]), { system: 0, counted: 0, short: 0, over: 0 });
});
