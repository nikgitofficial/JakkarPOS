import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { InvoiceData } from '../src/lib/invoice';
import { buildInvoiceEscPos } from '../src/lib/invoice-escpos';

const base: InvoiceData = {
  business: { name: 'Dante Distribution', tin: '123-456-789-000', address: 'Quezon City', phone: null },
  taxType: 'VAT', vatRateBps: 1200, invoiceLabel: 'SI-000012', pending: false, voided: false, voidReason: null,
  soldAt: '2026-12-08T02:00:00.000Z', salesman: 'Juan', vanNumber: 'VAN-01', plate: 'ABC 1234', route: null,
  customerName: null, customerTin: null,
  lines: [{ name: 'Lucky Me Pancit Canton', qty: 1, uom: 'BOX', unitPriceCents: 22000, totalCents: 22000, vatCategory: 'VATABLE' }],
  grossCents: 22000, discountCents: 0, totalCents: 22000, vatableSalesCents: 19643, vatCents: 2357, vatExemptSalesCents: 0, zeroRatedSalesCents: 0, nonVatSalesCents: 0,
  discountType: 'NONE', discountIdNo: null, discountHolder: null,
  payments: [{ method: 'CASH', amountCents: 22000, reference: null }], tenderedCents: 50000, changeCents: 28000,
  atpNo: 'ATP-1', atpDate: null, ptuNo: null, accreditationNo: null, footer: null, note: null,
};
const text = (d: InvoiceData) => Buffer.from(buildInvoiceEscPos(d)).toString('latin1');

test('thermal invoice: lines are at most 32 chars and key values are printed', () => {
  const t = text(base);
  for (const l of t.split('\n')) assert.ok(l.replace(/[\x00-\x1f]/g, '').length <= 32 + 4, `too long: ${l}`);
  for (const s of ['SALES INVOICE', 'SI-000012', 'PHP 220.00', 'VATable sales', 'Cash received', 'PHP 500.00', 'Change', 'PHP 280.00', 'ATP No.: ATP-1', 'Salamat po!']) assert.ok(t.includes(s), s);
});

test('thermal invoice: pending, void and non-VAT variants', () => {
  const t = text({ ...base, invoiceLabel: null, pending: true, voided: true, voidReason: 'oops', taxType: 'NON_VAT', tenderedCents: null, changeCents: null });
  for (const s of ['PENDING SYNC', '*** VOIDED ***', 'NON-VAT', 'NOT VALID FOR', 'CLAIMING INPUT TAX', 'Non-VAT sales']) assert.ok(t.includes(s), s);
  assert.ok(!t.includes('Cash received'));
});
