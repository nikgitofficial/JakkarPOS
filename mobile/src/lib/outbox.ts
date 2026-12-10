import type { CheckoutPayload, Item } from '../api/types';
import type { PricedLine } from './cart';
import type { TaxResult } from './tax';
import { toPcs } from './qty';

/** Everything needed to show the invoice of a sale that has not reached the server yet. */
export interface SalePreview {
  lines: PricedLine[];
  totals: TaxResult;
  taxType: 'VAT' | 'NON_VAT';
  vatRateBps: number;
  customerName: string | null;
  customerTin: string | null;
  soldAt: string;
  tenderedCents?: number;
  changeCents?: number;
}

export type OutboxStatus = 'pending' | 'attention';
export interface OutboxEntry {
  clientId: string;
  userId: string;
  seq: number;
  createdAt: string;
  status: OutboxStatus;
  attempts: number;
  error?: { code: string; message: string };
  payload: CheckoutPayload;
  preview: SalePreview;
}

export type ErrorClass = 'retry' | 'permanent' | 'auth' | 'subscription';

/**
 * How the sync worker reacts to a failed POST /mobile/sales.
 *  - network / timeout / 5xx / 408 / 429 : keep it queued and try again later
 *  - 401 (refresh failed) / 403 ACCESS_*  : stop, the auth layer deals with it
 *  - 402                                  : subscription problem, stop
 *  - other 4xx (400 VALIDATION, PAYMENT_MISMATCH, 409 INSUFFICIENT_STOCK / CREDIT_LIMIT, 404 ...) : permanent -> "Needs attention"
 */
export function classifyError(e: { status?: number; code?: string; network?: boolean }): ErrorClass {
  if (e.network || !e.status) return 'retry';
  if (e.status === 402) return 'subscription';
  if (e.status === 401 || e.status === 403) return 'auth';
  if (e.status === 408 || e.status === 429 || e.status >= 500) return 'retry';
  return 'permanent';
}

export const nextSeq = (entries: OutboxEntry[]) => entries.reduce((m, e) => Math.max(m, e.seq), 0) + 1;

export function enqueue(entries: OutboxEntry[], e: Omit<OutboxEntry, 'seq' | 'status' | 'attempts'>): OutboxEntry[] {
  if (entries.some((x) => x.clientId === e.clientId)) return entries; // never queue the same sale twice
  return [...entries, { ...e, seq: nextSeq(entries), status: 'pending', attempts: 0 }];
}

/** Sales to send for this user, oldest first (invoice numbers follow send order). */
export const sendable = (entries: OutboxEntry[], userId: string) =>
  entries.filter((e) => e.userId === userId && e.status === 'pending').sort((a, b) => a.seq - b.seq);

export const forUser = (entries: OutboxEntry[], userId: string) =>
  entries.filter((e) => e.userId === userId).sort((a, b) => a.seq - b.seq);

export const needsAttention = (entries: OutboxEntry[], userId: string) => forUser(entries, userId).filter((e) => e.status === 'attention');

export const remove = (entries: OutboxEntry[], clientId: string) => entries.filter((e) => e.clientId !== clientId);

export const markAttention = (entries: OutboxEntry[], clientId: string, error: { code: string; message: string }) =>
  entries.map((e) => (e.clientId === clientId ? { ...e, status: 'attention' as const, error, attempts: e.attempts + 1 } : e));

export const markRetry = (entries: OutboxEntry[], clientId: string) =>
  entries.map((e) => (e.clientId === clientId ? { ...e, status: 'pending' as const, error: undefined } : e));

export const bumpAttempts = (entries: OutboxEntry[], clientId: string) =>
  entries.map((e) => (e.clientId === clientId ? { ...e, attempts: e.attempts + 1 } : e));

/**
 * Pcs of each item held by sales that are still in the outbox (pending AND needs-attention: the goods
 * already left the van). Local stock shown in the app = server qty (last bootstrap) - reserved.
 */
export function reservedPcs(entries: OutboxEntry[], userId: string, pcsPerBox: (itemId: string) => number): Map<string, number> {
  const m = new Map<string, number>();
  for (const e of forUser(entries, userId))
    for (const l of e.payload.lines) m.set(l.itemId, (m.get(l.itemId) ?? 0) + toPcs(l.uom, l.qty, pcsPerBox(l.itemId)));
  return m;
}

export function localStock(items: Item[], entries: OutboxEntry[], userId: string): Item[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const res = reservedPcs(entries, userId, (id) => byId.get(id)?.pcsPerBox ?? 1);
  return items.map((i) => ({ ...i, qtyPcs: Math.max(0, i.qtyPcs - (res.get(i.id) ?? 0)) }));
}

/** utang that is queued for a customer but not yet on the server balance */
export function pendingCredit(entries: OutboxEntry[], userId: string, customerId: string): number {
  return forUser(entries, userId)
    .filter((e) => e.payload.customerId === customerId)
    .reduce((s, e) => s + e.payload.payments.filter((p) => p.method === 'CREDIT').reduce((a, p) => a + p.amountCents, 0), 0);
}
