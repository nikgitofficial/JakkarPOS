import type { Bootstrap, PayMethod, Sale, TaxProfile, Van } from '../api/types';
import type { OutboxEntry } from './outbox';
import type { DiscountType, TaxType, VatCategory } from './tax';

export interface InvoiceData {
  business: { name: string; tin: string | null; address: string | null; phone: string | null };
  taxType: TaxType; vatRateBps: number;
  invoiceLabel: string | null;       // null => queued, number assigned on sync
  pending: boolean; voided: boolean; voidReason: string | null;
  soldAt: string;
  salesman: string | null; vanNumber: string | null; plate: string | null; route: string | null;
  customerName: string | null; customerTin: string | null;
  lines: { name: string; qty: number; uom: 'PC' | 'BOX'; unitPriceCents: number; totalCents: number; vatCategory: VatCategory }[];
  grossCents: number; discountCents: number; totalCents: number;
  vatableSalesCents: number; vatCents: number; vatExemptSalesCents: number; zeroRatedSalesCents: number; nonVatSalesCents: number;
  discountType: DiscountType; discountIdNo: string | null; discountHolder: string | null;
  payments: { method: PayMethod; amountCents: number; reference: string | null }[];
  tenderedCents: number | null; changeCents: number | null;
  atpNo: string | null; atpDate: string | null; ptuNo: string | null; accreditationNo: string | null; footer: string | null;
  note: string | null;
}

export interface InvoiceContext { business: Bootstrap['business']; tax: TaxProfile | null; van: Van | null; salesman: string | null }

function base(ctx: InvoiceContext) {
  const t = ctx.tax;
  const name = t?.tradeName || t?.registeredName || ctx.business?.name || 'JMC POS';
  const tin = t?.tin ? `${t.tin}${t.branchCode ? `-${t.branchCode}` : ''}` : null;
  return {
    business: { name, tin, address: t?.registeredAddress ?? null, phone: ctx.business?.phone ?? null },
    atpNo: t?.atpNo ?? null, atpDate: t?.atpDate ?? null, ptuNo: t?.ptuNo ?? null, accreditationNo: t?.accreditationNo ?? null, footer: t?.invoiceFooter ?? null,
    plate: ctx.van?.plateNumber ?? null, route: ctx.van?.route ?? null,
  };
}

export function fromSale(s: Sale, ctx: InvoiceContext): InvoiceData {
  const pays = (s.payments ?? []).map((p) => ({ method: p.method, amountCents: p.amountCents, reference: p.reference }));
  return {
    ...base(ctx), taxType: s.taxType, vatRateBps: s.vatRateBps,
    invoiceLabel: s.invoiceLabel, pending: false, voided: s.status === 'VOIDED', voidReason: s.voidReason, soldAt: s.soldAt,
    salesman: s.salesman ?? ctx.salesman, vanNumber: s.vanNumber ?? ctx.van?.vanNumber ?? null,
    customerName: s.customerName, customerTin: s.customerTin,
    lines: (s.lines ?? []).map((l) => ({ name: l.name, qty: l.uomQty, uom: l.uom, unitPriceCents: l.unitPriceCents, totalCents: l.lineTotalCents, vatCategory: l.vatCategory })),
    grossCents: s.grossCents, discountCents: s.discountCents, totalCents: s.totalCents,
    vatableSalesCents: s.vatableSalesCents, vatCents: s.vatCents, vatExemptSalesCents: s.vatExemptSalesCents,
    zeroRatedSalesCents: s.zeroRatedSalesCents, nonVatSalesCents: s.nonVatSalesCents,
    discountType: s.discountType, discountIdNo: s.discountIdNo, discountHolder: s.discountHolder,
    payments: pays, tenderedCents: null, changeCents: null, note: s.note,
  };
}

export function fromOutbox(e: OutboxEntry, ctx: InvoiceContext): InvoiceData {
  const p = e.preview, d = e.payload.discount;
  return {
    ...base(ctx), taxType: p.taxType, vatRateBps: p.vatRateBps,
    invoiceLabel: null, pending: true, voided: false, voidReason: null, soldAt: p.soldAt,
    salesman: ctx.salesman, vanNumber: ctx.van?.vanNumber ?? null,
    customerName: p.customerName, customerTin: p.customerTin,
    lines: p.lines.map((l) => ({ name: l.name, qty: l.qty, uom: l.uom, unitPriceCents: l.unitPriceCents, totalCents: l.grossCents, vatCategory: l.vatCategory })),
    grossCents: p.totals.grossCents, discountCents: p.totals.discountCents, totalCents: p.totals.totalCents,
    vatableSalesCents: p.totals.vatableSalesCents, vatCents: p.totals.vatCents, vatExemptSalesCents: p.totals.vatExemptSalesCents,
    zeroRatedSalesCents: p.totals.zeroRatedSalesCents, nonVatSalesCents: p.totals.nonVatSalesCents,
    discountType: d.type, discountIdNo: d.idNo ?? null, discountHolder: d.holderName ?? null,
    payments: e.payload.payments.map((x) => ({ method: x.method, amountCents: x.amountCents, reference: x.reference ?? null })),
    tenderedCents: p.tenderedCents ?? null, changeCents: p.changeCents ?? null, note: e.payload.note ?? null,
  };
}

export const PAY_LABEL: Record<PayMethod, string> = { CASH: 'Cash', GCASH: 'GCash', MAYA: 'Maya', CARD: 'Card', CREDIT: 'Utang (Credit)' };
export const PENDING_NO_TEXT = 'pending — assigned on sync';
