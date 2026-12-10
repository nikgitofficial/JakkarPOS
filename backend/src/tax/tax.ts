/**
 * Philippine sales-invoice tax maths (BIR). Pure functions, integer centavos only.
 *
 * Conventions
 *  - Catalog prices are VAT-INCLUSIVE (normal for retail / van sales).
 *  - VAT-registered seller (tax_type = VAT, 12%):
 *      VATABLE      → VATable sales = gross / 1.12, VAT = gross − VATable sales
 *      VAT_EXEMPT   → VAT-exempt sales = gross
 *      ZERO_RATED   → zero-rated sales = gross
 *  - Non-VAT seller (tax_type = NON_VAT): no VAT line at all; everything is "non-VAT sales"
 *    and the seller owes 3% percentage tax on gross receipts instead (computed in the reports).
 *  - Senior Citizen / PWD (RA 9994 / RA 10754): 20% discount computed on the VAT-EXCLUSIVE price,
 *    and the sale is VAT-exempt. For a non-VAT seller it is simply 20% of the price.
 *  - MANUAL discount: a peso amount spread proportionally over the lines BEFORE the VAT split.
 *
 * Not modelled (set the discount manually if you need it): the separate 5% weekly special discount on
 * basic necessities & prime commodities for seniors/PWDs (it has a weekly cap that depends on the buyer's
 * purchases at all stores).
 */
export type VatCategory = 'VATABLE' | 'VAT_EXEMPT' | 'ZERO_RATED';
export type TaxType = 'VAT' | 'NON_VAT';
export type DiscountType = 'NONE' | 'SENIOR' | 'PWD' | 'MANUAL';

export const SC_PWD_DISCOUNT_BPS = 2000;

export interface TaxLine { grossCents: number; vatCategory: VatCategory }
export interface TaxInput {
  lines: TaxLine[];
  taxType: TaxType;
  vatRateBps: number;
  discountType: DiscountType;
  manualDiscountCents?: number;
}
export interface TaxResult {
  grossCents: number;
  discountCents: number;
  totalCents: number;
  vatableSalesCents: number;
  vatCents: number;
  vatExemptSalesCents: number;
  zeroRatedSalesCents: number;
  nonVatSalesCents: number;
}

const rnd = (n: number) => Math.round(n);
/** gross (VAT-inclusive) → VAT-exclusive */
export const netOfVat = (grossCents: number, vatRateBps: number) => rnd((grossCents * 10_000) / (10_000 + vatRateBps));

/** Splits `total` across weights, summing exactly to `total` (largest remainder). */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0 || total <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sum);
  const out = raw.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac);
  for (let k = 0; left > 0; k = (k + 1) % order.length) { out[order[k]!.i]! += 1; left--; }
  return out;
}

export function computeTax(input: TaxInput): TaxResult {
  const { taxType, vatRateBps, discountType } = input;
  const gross = input.lines.reduce((s, l) => s + l.grossCents, 0);
  const r: TaxResult = {
    grossCents: gross, discountCents: 0, totalCents: gross,
    vatableSalesCents: 0, vatCents: 0, vatExemptSalesCents: 0, zeroRatedSalesCents: 0, nonVatSalesCents: 0,
  };

  // ── Senior / PWD ──
  if (discountType === 'SENIOR' || discountType === 'PWD') {
    if (taxType === 'NON_VAT') {
      r.discountCents = rnd((gross * SC_PWD_DISCOUNT_BPS) / 10_000);
      r.totalCents = gross - r.discountCents;
      r.nonVatSalesCents = r.totalCents;
      return r;
    }
    for (const l of input.lines) {
      const base = l.vatCategory === 'VATABLE' ? netOfVat(l.grossCents, vatRateBps) : l.grossCents;
      const disc = rnd((base * SC_PWD_DISCOUNT_BPS) / 10_000);
      r.discountCents += disc;
      if (l.vatCategory === 'ZERO_RATED') r.zeroRatedSalesCents += base - disc;
      else r.vatExemptSalesCents += base - disc; // sale to a senior/PWD is VAT-exempt
    }
    r.totalCents = r.vatExemptSalesCents + r.zeroRatedSalesCents;
    return r;
  }

  // ── Manual peso discount: allocate over lines first ──
  let lines = input.lines;
  if (discountType === 'MANUAL') {
    const d = Math.min(Math.max(0, Math.trunc(input.manualDiscountCents ?? 0)), gross);
    const alloc = allocate(d, input.lines.map((l) => l.grossCents));
    lines = input.lines.map((l, i) => ({ ...l, grossCents: l.grossCents - alloc[i]! }));
    r.discountCents = d;
    r.totalCents = gross - d;
  }

  if (taxType === 'NON_VAT') { r.nonVatSalesCents = r.totalCents; return r; }
  for (const l of lines) {
    if (l.vatCategory === 'VATABLE') {
      const net = netOfVat(l.grossCents, vatRateBps);
      r.vatableSalesCents += net;
      r.vatCents += l.grossCents - net;
    } else if (l.vatCategory === 'VAT_EXEMPT') r.vatExemptSalesCents += l.grossCents;
    else r.zeroRatedSalesCents += l.grossCents;
  }
  return r;
}

/** Percentage tax (BIR Form 2551Q) for NON-VAT sellers: rate × gross receipts (net of SC/PWD discounts). */
export const percentageTax = (baseCents: number, rateBps: number) => rnd((baseCents * rateBps) / 10_000);

/** Quantity helpers for box / piece selling. */
export const toPcs = (uom: 'PC' | 'BOX', qty: number, pcsPerBox: number) => (uom === 'BOX' ? qty * pcsPerBox : qty);
export const boxPrice = (item: { price_cents: number; box_price_cents: number | null; pcs_per_box: number }) =>
  item.box_price_cents ?? item.price_cents * item.pcs_per_box;

// ───────────────────────── VAT registration threshold monitor ─────────────────────────
/**
 * A non-VAT seller must register for VAT once gross sales/receipts pass ₱3,000,000 in a 12-month period
 * (and pays 3% percentage tax until then). The apps warn from 75% so the sub-admin can register in time.
 * This is a planning aid computed from invoices issued here, not a legal determination.
 */
export const VAT_THRESHOLD_CENTS = 300_000_000;
export const VAT_WARN_RATIO = 0.75;
export type VatThresholdStatus = 'OK' | 'WARNING' | 'EXCEEDED';

export function vatThreshold(trailing12MonthCents: number) {
  const ratio = trailing12MonthCents / VAT_THRESHOLD_CENTS;
  const status: VatThresholdStatus = ratio > 1 ? 'EXCEEDED' : ratio >= VAT_WARN_RATIO ? 'WARNING' : 'OK';
  return {
    thresholdCents: VAT_THRESHOLD_CENTS,
    trailing12MonthCents,
    percentUsed: Math.round(ratio * 1000) / 10,
    remainingCents: Math.max(0, VAT_THRESHOLD_CENTS - trailing12MonthCents),
    status,
  };
}
