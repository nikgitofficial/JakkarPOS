import assert from 'node:assert/strict';
import { allocate, computeTax, netOfVat, percentageTax, vatThreshold, VAT_THRESHOLD_CENTS } from '../src/tax/tax';
import { pathKm } from '../src/tracking/tracking.service';

const L = (g: number, c: 'VATABLE' | 'VAT_EXEMPT' | 'ZERO_RATED' = 'VATABLE') => ({ grossCents: g, vatCategory: c });

test('VAT: 12% is carved OUT of a VAT-inclusive price', () => {
  const r = computeTax({ lines: [L(11200)], taxType: 'VAT', vatRateBps: 1200, discountType: 'NONE' });
  assert.equal(r.vatableSalesCents, 10000);
  assert.equal(r.vatCents, 1200);
  assert.equal(r.totalCents, 11200);
  assert.equal(r.vatableSalesCents + r.vatCents, r.totalCents);
});

test('VAT: mixed VATable / exempt / zero-rated lines split correctly', () => {
  const r = computeTax({ lines: [L(11200), L(5000, 'VAT_EXEMPT'), L(3000, 'ZERO_RATED')], taxType: 'VAT', vatRateBps: 1200, discountType: 'NONE' });
  assert.deepEqual([r.vatableSalesCents, r.vatCents, r.vatExemptSalesCents, r.zeroRatedSalesCents, r.totalCents], [10000, 1200, 5000, 3000, 19200]);
});

test('NON_VAT: no VAT lines, everything is non-VAT sales', () => {
  const r = computeTax({ lines: [L(11200), L(5000, 'VAT_EXEMPT')], taxType: 'NON_VAT', vatRateBps: 0, discountType: 'NONE' });
  assert.equal(r.vatCents, 0);
  assert.equal(r.vatableSalesCents, 0);
  assert.equal(r.nonVatSalesCents, 16200);
});

test('Senior citizen: 20% off the VAT-EXCLUSIVE price, sale becomes VAT-exempt', () => {
  const r = computeTax({ lines: [L(11200)], taxType: 'VAT', vatRateBps: 1200, discountType: 'SENIOR' });
  assert.equal(r.discountCents, 2000);          // 20% × 10,000
  assert.equal(r.totalCents, 8000);             // 10,000 − 2,000
  assert.equal(r.vatCents, 0);
  assert.equal(r.vatableSalesCents, 0);
  assert.equal(r.vatExemptSalesCents, 8000);
});

test('PWD discount for a NON-VAT seller is simply 20% of the price', () => {
  const r = computeTax({ lines: [L(10000)], taxType: 'NON_VAT', vatRateBps: 0, discountType: 'PWD' });
  assert.equal(r.discountCents, 2000);
  assert.equal(r.totalCents, 8000);
  assert.equal(r.nonVatSalesCents, 8000);
});

test('Manual discount is spread over lines before the VAT split, and total is exact', () => {
  const r = computeTax({ lines: [L(11200), L(11200)], taxType: 'VAT', vatRateBps: 1200, discountType: 'MANUAL', manualDiscountCents: 2240 });
  assert.equal(r.totalCents, 20160);
  assert.equal(r.vatableSalesCents + r.vatCents, 20160);
  assert.equal(r.discountCents, 2240);
});

test('allocate always sums exactly to the total', () => {
  for (const [total, w] of [[100, [1, 1, 1]], [7, [3, 3, 3]], [1, [5, 5]], [999, [10, 20, 30, 41]]] as const) {
    const a = allocate(total, [...w]);
    assert.equal(a.reduce((x, y) => x + y, 0), total);
  }
});

test('rounding + percentage tax', () => {
  assert.equal(netOfVat(2000, 1200), 1786);
  assert.equal(percentageTax(1_000_000, 300), 30_000); // 3% of ₱10,000
});

test('VAT threshold monitor: warns from 75% of ₱3M and flags when exceeded', () => {
  assert.equal(vatThreshold(0).status, 'OK');
  assert.equal(vatThreshold(VAT_THRESHOLD_CENTS * 0.74).status, 'OK');
  assert.equal(vatThreshold(VAT_THRESHOLD_CENTS * 0.75).status, 'WARNING');
  assert.equal(vatThreshold(VAT_THRESHOLD_CENTS).status, 'WARNING');
  const over = vatThreshold(VAT_THRESHOLD_CENTS + 1);
  assert.equal(over.status, 'EXCEEDED'); assert.equal(over.remainingCents, 0);
});

test('pathKm ignores GPS jitter and impossible jumps', () => {
  const t = (m: number) => m * 60_000;
  assert.equal(pathKm([{ lat: 14.6, lng: 121, t: 0 }, { lat: 14.60001, lng: 121, t: t(1) }]), 0); // ~1 m jitter
  assert.equal(pathKm([{ lat: 14.6, lng: 121, t: 0 }, { lat: 20, lng: 121, t: t(1) }]), 0); // teleport
  assert.ok(pathKm([{ lat: 14.6, lng: 121, t: 0 }, { lat: 14.62, lng: 121, t: t(10) }]) > 2);
});
