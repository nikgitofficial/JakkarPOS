import assert from 'node:assert/strict';
import { ageBalance } from '../src/customers/statement';

const asOf = new Date('2026-12-10T00:00:00Z');
const ago = (days: number) => new Date(asOf.getTime() - days * 86_400_000);

test('aging: payments clear the oldest charges first', () => {
  const a = ageBalance([
    { amountCents: 1000, createdAt: ago(120) },
    { amountCents: 2000, createdAt: ago(75) },
    { amountCents: 3000, createdAt: ago(45) },
    { amountCents: 4000, createdAt: ago(5) },
    { amountCents: -1500, createdAt: ago(1) },
  ], asOf);
  assert.deepEqual(a, { current: 4000, d31to60: 3000, d61to90: 1500, over90: 0 });
});

test('aging: a voided sale cancels its own charge, not the oldest one', () => {
  const a = ageBalance([
    { amountCents: 1000, saleId: 'old', createdAt: ago(100) },
    { amountCents: 500, saleId: 'new', createdAt: ago(2) },
    { amountCents: -500, saleId: 'new', createdAt: ago(1) },
  ], asOf);
  assert.deepEqual(a, { current: 0, d31to60: 0, d61to90: 0, over90: 1000 });
});

test('aging: nothing owed when credits cover everything', () => {
  assert.deepEqual(ageBalance([{ amountCents: 100, createdAt: ago(9) }, { amountCents: -300, createdAt: ago(1) }], asOf), { current: 0, d31to60: 0, d61to90: 0, over90: 0 });
});
