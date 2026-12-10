import { useMemo } from 'react';
import type { Customer, Item } from '../api/types';
import { priceLines, totalsFor, validateDiscount } from '../lib/cart';
import { localStock, pendingCredit } from '../lib/outbox';
import { useAuth } from './auth';
import { useCart } from './cart';
import { useData } from './data';
import { useOutbox } from './outbox';

/** Local van stock (server qty minus queued sales), priced cart lines and live tax totals. */
export function useLocalItems(): Item[] {
  const boot = useData((s) => s.boot); const entries = useOutbox((s) => s.entries); const uid = useAuth((s) => s.account?.id) ?? '';
  return useMemo(() => (boot ? localStock(boot.items, entries, uid) : []), [boot, entries, uid]);
}

export function useCartCalc() {
  const items = useLocalItems();
  const boot = useData((s) => s.boot);
  const entries = useOutbox((s) => s.entries); const uid = useAuth((s) => s.account?.id) ?? '';
  const { lines, customerId, discount, note } = useCart();
  const byId = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const priced = useMemo(() => priceLines(lines, byId), [lines, byId]);
  const tax = boot?.tax ?? null;
  const totals = useMemo(() => totalsFor(priced, tax, discount), [priced, tax, discount]);
  const customer: Customer | null = useMemo(() => boot?.customers.find((c) => c.id === customerId) ?? null, [boot, customerId]);
  const pendingCreditCents = customer ? pendingCredit(entries, uid, customer.id) : 0;
  const discountError = priced.length ? validateDiscount(discount, totals.grossCents) : null;
  return { items, byId, lines, priced, totals, tax, customer, customerId, discount, note, pendingCreditCents, discountError, count: lines.length, pcsInCart: priced.reduce((s, l) => s + l.qty, 0) };
}
