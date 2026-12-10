import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeTax } from '../src/lib/tax';
import { formatPeso, parsePesoToCents } from '../src/lib/money';
import { formatStock, maxQty, splitPcs, toPcs } from '../src/lib/qty';
import { addToCart, buildPayload, NO_DISCOUNT, priceLines, setQty, setUom, totalsFor, validateDiscount, validatePayments } from '../src/lib/cart';
import * as ob from '../src/lib/outbox';
import { invoiceHtml } from '../src/lib/invoice-html';
import { fromOutbox, fromSale } from '../src/lib/invoice';
import { appendPings, chunk, cleanPing } from '../src/lib/ping-queue';
import { presetRange } from '../src/lib/dates';
import type { Customer, Item } from '../src/api/types';

const L = (g: number, c: 'VATABLE' | 'VAT_EXEMPT' | 'ZERO_RATED' = 'VATABLE') => ({ grossCents: g, vatCategory: c });
const item = (o: Partial<Item> = {}): Item => ({ id: 'A', name: 'Pancit Canton', sku: null, barcode: null, category: null, unit: 'pc', pcsPerBox: 24, pricePcCents: 950, priceBoxCents: 22000, vatCategory: 'VATABLE', qtyPcs: 53, lowStockThreshold: 0, ...o });

test('tax copy matches backend expectations', () => {
  const v = computeTax({ lines: [L(11200)], taxType: 'VAT', vatRateBps: 1200, discountType: 'NONE' });
  assert.deepEqual([v.vatableSalesCents, v.vatCents, v.totalCents], [10000, 1200, 11200]);
  const s = computeTax({ lines: [L(11200)], taxType: 'VAT', vatRateBps: 1200, discountType: 'SENIOR' });
  assert.deepEqual([s.discountCents, s.totalCents, s.vatExemptSalesCents, s.vatCents], [2000, 8000, 8000, 0]);
  const n = computeTax({ lines: [L(11200), L(5000, 'VAT_EXEMPT')], taxType: 'NON_VAT', vatRateBps: 0, discountType: 'NONE' });
  assert.equal(n.nonVatSalesCents, 16200);
  // backend flow test: 1 box 22000 + 3 pcs 2850 -> 22188 + 2662
  const f = computeTax({ lines: [L(22000), L(2850)], taxType: 'VAT', vatRateBps: 1200, discountType: 'NONE' });
  assert.deepEqual([f.vatableSalesCents, f.vatCents], [22188, 2662]);
  const sc = computeTax({ lines: [L(1900)], taxType: 'VAT', vatRateBps: 1200, discountType: 'PWD' });
  assert.deepEqual([sc.discountCents, sc.totalCents], [339, 1357]);
});

test('money', () => {
  assert.equal(formatPeso(1234567), '₱12,345.67');
  assert.equal(formatPeso(-50), '-₱0.50');
  assert.equal(parsePesoToCents('1,250.5'), 125050);
  assert.equal(parsePesoToCents('abc'), null);
  assert.equal(parsePesoToCents('12.345'), null);
});

test('qty / box conversion', () => {
  assert.equal(toPcs('BOX', 2, 24), 48);
  assert.deepEqual(splitPcs(53, 24), { boxes: 2, pcs: 5 });
  assert.equal(formatStock(53, 24), '2 boxes + 5 pcs');
  assert.equal(formatStock(10, 1), '10 pcs');
  assert.equal(maxQty('BOX', 53, 24), 2);
  assert.equal(maxQty('PC', 53, 24), 53);
});

test('cart: stock limits, uom toggle, payload', () => {
  const it = item(); const m = new Map([[it.id, it]]);
  let c = addToCart([], it, 2);
  c = addToCart(c, it, 2); c = addToCart(c, it, 2);
  assert.equal(c[0].qty, 2); // capped by stock 2
  assert.equal(setUom(c, it, 2, 'BOX')[0].uom, 'PC'); // no full box available
  c = setQty(c, it, 53, 30);
  c = setUom(c, it, 53, 'BOX');
  assert.deepEqual([c[0].uom, c[0].qty], ['BOX', 2]);
  const priced = priceLines(c, m);
  assert.equal(priced[0].grossCents, 44000);
  assert.equal(priced[0].qtyPcs, 48);
  const t = totalsFor(priced, { taxType: 'VAT', vatRateBps: 1200 }, NO_DISCOUNT);
  assert.equal(t.vatableSalesCents + t.vatCents, 44000);
  assert.equal(setUom(addToCart([], item({ pcsPerBox: 1 }), 5), item({ pcsPerBox: 1 }), 5, 'BOX')[0].uom, 'PC');
  const p = buildPayload({ clientId: 'x'.repeat(10), lines: c, payments: [{ method: 'CASH', amountCents: 44000 }], discount: NO_DISCOUNT, soldAt: '2026-12-06T00:00:00.000Z' });
  assert.equal(p.discount.type, 'NONE');
  assert.equal(p.customerId, undefined);
});

test('discount + payment validation', () => {
  assert.match(validateDiscount({ type: 'SENIOR', idNo: '', holderName: 'x', manualCents: 0 }, 1000)!, /ID/);
  assert.equal(validateDiscount({ type: 'MANUAL', idNo: '', holderName: '', manualCents: 1000 }, 1000) !== null, true);
  const cust: Customer = { id: 'c', name: 'Nena', phone: null, address: null, tin: null, creditLimitCents: 20000, balanceCents: 19000 };
  assert.equal(validatePayments(1000, [{ method: 'CASH', amountCents: 1000 }], null), null);
  assert.match(validatePayments(1000, [{ method: 'CASH', amountCents: 900 }], null)!, /short/);
  assert.match(validatePayments(1000, [{ method: 'CREDIT', amountCents: 1000 }], null)!, /customer/);
  assert.equal(validatePayments(1000, [{ method: 'CREDIT', amountCents: 1000 }], cust), null);
  assert.match(validatePayments(1000, [{ method: 'CREDIT', amountCents: 1000 }], cust, 500)!, /credit limit/i);
  assert.equal(validatePayments(1000, [{ method: 'CASH', amountCents: 400 }, { method: 'GCASH', amountCents: 600, reference: 'r' }], null), null);
});

const mkEntry = (id: string, lines: { itemId: string; uom: 'PC' | 'BOX'; qty: number }[] = [{ itemId: 'A', uom: 'PC', qty: 3 }], user = 'u1'): Omit<ob.OutboxEntry, 'seq' | 'status' | 'attempts'> => ({
  clientId: id, userId: user, createdAt: '2026-12-06T00:00:00.000Z',
  payload: { clientId: id, lines, payments: [{ method: 'CASH', amountCents: 100 }], discount: { type: 'NONE' } },
  preview: { lines: [], totals: computeTax({ lines: [], taxType: 'NON_VAT', vatRateBps: 0, discountType: 'NONE' }), taxType: 'NON_VAT' as const, vatRateBps: 0, customerName: null, customerTin: null, soldAt: '2026-12-06T00:00:00.000Z' },
});

test('outbox: ordering, idempotent enqueue, attention, reservations', () => {
  let e: ob.OutboxEntry[] = [];
  e = ob.enqueue(e, mkEntry('sale-0001'));
  e = ob.enqueue(e, mkEntry('sale-0002', [{ itemId: 'A', uom: 'BOX', qty: 1 }]));
  e = ob.enqueue(e, mkEntry('sale-0002'));      // duplicate ignored
  e = ob.enqueue(e, mkEntry('sale-0003', undefined, 'other'));
  assert.deepEqual(ob.sendable(e, 'u1').map((x) => x.clientId), ['sale-0001', 'sale-0002']);
  e = ob.markAttention(e, 'sale-0001', { code: 'INSUFFICIENT_STOCK', message: 'no' });
  assert.deepEqual(ob.sendable(e, 'u1').map((x) => x.clientId), ['sale-0002']);
  assert.equal(ob.needsAttention(e, 'u1').length, 1);
  // attention items still reserve stock: 3 pcs + 24 pcs
  const stock = ob.localStock([item({ qtyPcs: 53 })], e, 'u1');
  assert.equal(stock[0].qtyPcs, 26);
  assert.equal(ob.localStock([item({ qtyPcs: 10 })], e, 'u1')[0].qtyPcs, 0); // clamped
  e = ob.markRetry(e, 'sale-0001');
  assert.equal(ob.sendable(e, 'u1').length, 2);
  e = ob.remove(e, 'sale-0001');
  assert.equal(ob.forUser(e, 'u1').length, 1);
});

test('outbox: error classification', () => {
  assert.equal(ob.classifyError({ network: true }), 'retry');
  assert.equal(ob.classifyError({ status: 503 }), 'retry');
  assert.equal(ob.classifyError({ status: 429 }), 'retry');
  assert.equal(ob.classifyError({ status: 409, code: 'INSUFFICIENT_STOCK' }), 'permanent');
  assert.equal(ob.classifyError({ status: 409, code: 'CREDIT_LIMIT' }), 'permanent');
  assert.equal(ob.classifyError({ status: 400, code: 'PAYMENT_MISMATCH' }), 'permanent');
  assert.equal(ob.classifyError({ status: 402 }), 'subscription');
  assert.equal(ob.classifyError({ status: 401 }), 'auth');
});

test('pending credit', () => {
  const en = mkEntry('sale-0009');
  en.payload.customerId = 'c1'; en.payload.payments = [{ method: 'CREDIT', amountCents: 700 }];
  const e = ob.enqueue([], en);
  assert.equal(ob.pendingCredit(e, 'u1', 'c1'), 700);
  assert.equal(ob.pendingCredit(e, 'u1', 'c2'), 0);
});

test('invoice html: VAT, non-VAT, senior, pending', () => {
  const ctx = { business: { name: 'Dante', phone: null }, van: null, salesman: 'Juan', tax: { registeredName: 'Dante Distribution', tradeName: null, tin: '123-456-789', branchCode: '000', registeredAddress: 'QC', taxType: 'VAT' as const, vatRateBps: 1200, pctTaxRateBps: 300, atpNo: 'ATP-1', atpDate: null, ptuNo: 'PTU-9', accreditationNo: null, invoiceFooter: 'Thank you' } };
  const e = ob.enqueue([], mkEntry('sale-0100'))[0];
  const html = invoiceHtml(fromOutbox(e, ctx));
  assert.match(html, /SALES INVOICE/); assert.match(html, /pending — assigned on sync/);
  assert.match(html, /NON-VAT SALES|VATABLE SALES/); assert.match(html, /ATP No\.: ATP-1/); assert.match(html, /Dante Distribution/);
  const sale: any = { invoiceLabel: 'SI-000001', status: 'VOIDED', voidReason: 'oops', taxType: 'NON_VAT', vatRateBps: 0, soldAt: '2026-12-06T01:00:00.000Z', discountType: 'SENIOR', discountIdNo: 'SC-1', discountHolder: 'Lola <b>', grossCents: 1000, discountCents: 200, totalCents: 800, vatableSalesCents: 0, vatCents: 0, vatExemptSalesCents: 0, zeroRatedSalesCents: 0, nonVatSalesCents: 800, lines: [], payments: [{ method: 'CASH', amountCents: 800, reference: null }] };
  const h2 = invoiceHtml(fromSale(sale, { ...ctx, tax: { ...ctx.tax, taxType: 'NON_VAT' } }));
  assert.match(h2, /NON-VAT/); assert.match(h2, /NOT VALID FOR CLAIMING INPUT TAX/); assert.match(h2, /SC-1/); assert.match(h2, /VOID/);
  assert.ok(!h2.includes('Lola <b>')); // escaped
  assert.match(h2, /SI-000001/);
});

test('ping queue', () => {
  const mk = (i: number) => ({ lat: 1, lng: 2, recordedAt: new Date(i * 1000).toISOString() });
  let q = appendPings([], [mk(1), mk(2), mk(2)]);
  assert.equal(q.length, 2);
  q = appendPings(q, [mk(3), mk(4)], 3);
  assert.deepEqual(q.map((p) => p.recordedAt), [mk(2), mk(3), mk(4)].map((p) => p.recordedAt));
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.equal(chunk(Array(450).fill(0)).length, 3);
  assert.equal(cleanPing({ ...mk(1), speedMps: -1, heading: -1, batteryPct: 55.4 }).speedMps, undefined);
});

test('date presets (Manila)', () => {
  const now = new Date('2026-12-06T18:00:00Z'); // 02:00 Dec 7 in Manila
  assert.deepEqual(presetRange('TODAY', now), { from: '2026-12-07', to: '2026-12-07' });
  assert.deepEqual(presetRange('YESTERDAY', now), { from: '2026-12-06', to: '2026-12-06' });
  assert.deepEqual(presetRange('LAST7', now), { from: '2026-12-01', to: '2026-12-07' });
  assert.deepEqual(presetRange('MONTH', now), { from: '2026-12-01', to: '2026-12-07' });
});
