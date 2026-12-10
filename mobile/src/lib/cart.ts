import type { CheckoutPayload, Customer, Item, PayMethod } from '../api/types';
import { computeTax, type DiscountType, type TaxProfileLike, type TaxResult } from './tax';
import { canSellByBox, maxQty, toPcs, type Uom } from './qty';

export interface CartLine { itemId: string; uom: Uom; qty: number }
export interface DiscountInput { type: DiscountType; idNo: string; holderName: string; manualCents: number }
export const NO_DISCOUNT: DiscountInput = { type: 'NONE', idNo: '', holderName: '', manualCents: 0 };

export interface PricedLine {
  itemId: string; name: string; uom: Uom; qty: number; qtyPcs: number; unitPriceCents: number; grossCents: number; vatCategory: Item['vatCategory'];
}

/** pcs already in the cart for an item. */
export const cartPcs = (lines: CartLine[], itemId: string, pcsPerBox: number) =>
  lines.filter((l) => l.itemId === itemId).reduce((s, l) => s + toPcs(l.uom, l.qty, pcsPerBox), 0);

/** Tap on a product: +1 in the line's current uom (new line starts as PC). Returns same array if there's no stock left. */
export function addToCart(lines: CartLine[], item: Pick<Item, 'id' | 'pcsPerBox'>, availablePcs: number): CartLine[] {
  const ex = lines.find((l) => l.itemId === item.id);
  if (!ex) return availablePcs >= 1 ? [...lines, { itemId: item.id, uom: 'PC', qty: 1 }] : lines;
  return setQty(lines, item, availablePcs, ex.qty + 1);
}

export function setQty(lines: CartLine[], item: Pick<Item, 'id' | 'pcsPerBox'>, availablePcs: number, qty: number): CartLine[] {
  const ex = lines.find((l) => l.itemId === item.id);
  if (!ex) return lines;
  if (qty <= 0) return lines.filter((l) => l.itemId !== item.id);
  const q = Math.min(qty, maxQty(ex.uom, availablePcs, item.pcsPerBox));
  if (q < 1) return lines;
  return lines.map((l) => (l.itemId === item.id ? { ...l, qty: q } : l));
}

/** Switch PC <-> BOX. BOX only when pcsPerBox>1 and at least one box fits the stock; qty is clamped. */
export function setUom(lines: CartLine[], item: Pick<Item, 'id' | 'pcsPerBox'>, availablePcs: number, uom: Uom): CartLine[] {
  const ex = lines.find((l) => l.itemId === item.id);
  if (!ex || ex.uom === uom) return lines;
  if (uom === 'BOX' && (!canSellByBox(item.pcsPerBox) || maxQty('BOX', availablePcs, item.pcsPerBox) < 1)) return lines;
  const q = Math.max(1, Math.min(ex.qty, maxQty(uom, availablePcs, item.pcsPerBox)));
  return lines.map((l) => (l.itemId === item.id ? { ...l, uom, qty: q } : l));
}

export function priceLines(lines: CartLine[], itemsById: Map<string, Item>): PricedLine[] {
  const out: PricedLine[] = [];
  for (const l of lines) {
    const it = itemsById.get(l.itemId);
    if (!it) continue;
    const unit = l.uom === 'BOX' ? it.priceBoxCents : it.pricePcCents;
    out.push({ itemId: it.id, name: it.name, uom: l.uom, qty: l.qty, qtyPcs: toPcs(l.uom, l.qty, it.pcsPerBox), unitPriceCents: unit, grossCents: unit * l.qty, vatCategory: it.vatCategory });
  }
  return out;
}

export function totalsFor(lines: PricedLine[], tax: TaxProfileLike | null, d: DiscountInput): TaxResult {
  const taxType = tax?.taxType ?? 'NON_VAT';
  return computeTax({
    lines: lines.map((l) => ({ grossCents: l.grossCents, vatCategory: l.vatCategory })),
    taxType, vatRateBps: taxType === 'VAT' ? tax?.vatRateBps ?? 1200 : 0,
    discountType: d.type, manualDiscountCents: d.type === 'MANUAL' ? d.manualCents : undefined,
  });
}

/** Returns an error message or null. */
export function validateDiscount(d: DiscountInput, grossCents: number): string | null {
  if (d.type === 'SENIOR' || d.type === 'PWD') {
    if (!d.idNo.trim()) return `Enter the ${d.type === 'SENIOR' ? 'Senior Citizen' : 'PWD'} ID number.`;
    if (!d.holderName.trim()) return 'Enter the cardholder name (printed on the invoice).';
  }
  if (d.type === 'MANUAL') {
    if (!(d.manualCents > 0)) return 'Enter the discount amount.';
    if (d.manualCents >= grossCents) return 'Discount must be less than the total.';
  }
  return null;
}

export interface PaymentInput { method: PayMethod; amountCents: number; reference?: string }

/** Credit (utang) still available to a customer, counting credit sales that are queued but not synced. */
export const availableCredit = (c: Pick<Customer, 'creditLimitCents' | 'balanceCents'>, pendingCreditCents = 0) =>
  c.creditLimitCents - c.balanceCents - pendingCreditCents;

export function validatePayments(totalCents: number, payments: PaymentInput[], customer: Customer | null, pendingCreditCents = 0): string | null {
  if (!payments.length) return 'Add a payment.';
  if (payments.length > 5) return 'At most 5 payments per sale.';
  if (payments.some((p) => !(p.amountCents > 0))) return 'Every payment needs an amount above zero.';
  const sum = payments.reduce((s, p) => s + p.amountCents, 0);
  if (sum !== totalCents) return sum < totalCents ? 'Payments are short of the total.' : 'Payments are more than the total.';
  const credit = payments.filter((p) => p.method === 'CREDIT').reduce((s, p) => s + p.amountCents, 0);
  if (credit > 0) {
    if (!customer) return 'Choose the customer who is taking utang (credit).';
    const avail = availableCredit(customer, pendingCreditCents);
    if (credit > avail) return `Over credit limit for ${customer.name} (available ${(Math.max(0, avail) / 100).toFixed(2)}).`;
  }
  return null;
}

export const cashChange = (tenderedCents: number, dueCents: number) => Math.max(0, tenderedCents - dueCents);

export function buildPayload(args: {
  clientId: string; lines: CartLine[]; customerId?: string | null; payments: PaymentInput[]; discount: DiscountInput;
  note?: string; soldAt: string; coords?: { lat: number; lng: number } | null;
}): CheckoutPayload {
  const d = args.discount;
  return {
    clientId: args.clientId,
    ...(args.customerId ? { customerId: args.customerId } : {}),
    lines: args.lines.map((l) => ({ itemId: l.itemId, uom: l.uom, qty: l.qty })),
    payments: args.payments.map((p) => ({ method: p.method, amountCents: p.amountCents, ...(p.reference?.trim() ? { reference: p.reference.trim() } : {}) })),
    discount: d.type === 'NONE' ? { type: 'NONE' } : d.type === 'MANUAL' ? { type: 'MANUAL', manualCents: d.manualCents } : { type: d.type, idNo: d.idNo.trim(), holderName: d.holderName.trim() },
    ...(args.note?.trim() ? { note: args.note.trim() } : {}),
    soldAt: args.soldAt,
    ...(args.coords ? { lat: args.coords.lat, lng: args.coords.lng } : {}),
  };
}
