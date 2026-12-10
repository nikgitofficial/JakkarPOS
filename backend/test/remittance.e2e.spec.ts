import assert from 'node:assert/strict';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/database/database.service';
import { stockValue } from '../src/reconciliation/remittance';
import { setupApp } from '../src/setup-app';

let app: NestExpressApplication; let db: DatabaseService;
const T: Record<string, string> = {}; const ids: Record<string, string> = {};

async function call(method: string, path: string, body?: unknown, token?: string) {
  let r = (request(app.getHttpServer()) as any)[method.toLowerCase()]('/api/v1' + path);
  if (token) r = r.set('authorization', `Bearer ${token}`);
  if (body !== undefined) r = r.send(body);
  const res = await r;
  return { status: res.status as number, data: res.body?.data, err: res.body?.error };
}
const token = async (email: string, appName: string) => (await call('POST', '/auth/login', { email, password: 'Passw0rd!x', app: appName })).data.accessToken as string;
let n = 0;
const sell = async (qty: number, method: string, amountCents: number, extra: object = {}) => {
  const r = await call('POST', '/mobile/sales', { clientId: `remit-test-${++n}-xxxx`, lines: [{ itemId: ids.A, qty }], payments: [{ method, amountCents }], ...extra }, T.u);
  assert.equal(r.status, 201, JSON.stringify(r.err)); return r.data.sale.id as string;
};

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication<NestExpressApplication>();
  setupApp(app);
  await app.init();
  db = app.get(DatabaseService);
  await db.query(`TRUNCATE accounts, audit_logs CASCADE`);
  const hash = await bcrypt.hash('Passw0rd!x', 4);
  const add = async (role: string, email: string, parent: string | null) => (await db.query(
    `INSERT INTO accounts (role,email,password_hash,name,approval_status,parent_id,plan,subscription_ends_at) VALUES ($1,$2,$3,$2,'APPROVED',$4,'YEARLY',now()+interval '1 year') RETURNING id`, [role, email, hash, parent])).rows[0].id as string;
  ids.sub = await add('SUB_ADMIN', 'sub@remit.ph', null);
  ids.user = await add('USER', 'van@remit.ph', ids.sub);
  await db.query(`INSERT INTO van_profiles (account_id, van_number) VALUES ($1,'VAN-9')`, [ids.user]);
  T.sub = await token('sub@remit.ph', 'subadmin'); T.u = await token('van@remit.ph', 'mobile');
  ids.A = (await call('POST', '/subadmin/items', { name: 'Noodles', pcsPerBox: 10, priceCents: 1000, boxPriceCents: 9500 }, T.sub)).data.id;
  // opening stock in the default warehouse, so the van can be loaded from it
  ids.wh = (await call('GET', '/subadmin/warehouses', undefined, T.sub)).data.items[0].id;
  assert.equal((await call('POST', `/subadmin/warehouses/${ids.wh}/receive`, { lines: [{ itemId: ids.A, pcs: 10_000 }] }, T.sub)).status, 201);
  assert.equal((await call('POST', '/subadmin/picklists', { userId: ids.user, lines: [{ itemId: ids.A, boxes: 5 }] }, T.sub)).status, 201);
  ids.cust = (await call('POST', '/subadmin/customers', { name: 'Aling Nena', creditLimitCents: 100000 }, T.sub)).data.id;
});
afterAll(async () => { await app.close(); });

test('stock value uses the box price for full boxes', () => {
  assert.equal(stockValue(23, 10, 1000, 9500), 22000);
  assert.equal(stockValue(3, 1, 500, 500), 1500);
});

test('preview: sold items, money by method, cash to remit, stock left and its value', async () => {
  ids.cashSale = await sell(3, 'CASH', 3000);
  await sell(2, 'GCASH', 2000);
  await sell(4, 'CREDIT', 4000, { customerId: ids.cust });
  assert.equal((await call('POST', `/mobile/customers/${ids.cust}/payments`, { amountCents: 1500, method: 'CASH' }, T.u)).status, 201);
  const p = (await call('GET', '/mobile/reconciliations/preview', undefined, T.u)).data;
  assert.equal(p.money.salesCount, 3); assert.equal(p.money.totalCents, 9000);
  assert.deepEqual(p.money.byMethod, { CASH: 3000, GCASH: 2000, MAYA: 0, CARD: 0, CREDIT: 4000 });
  assert.equal(p.money.expectedCashCents, 4500);
  assert.equal(p.money.soldItems[0].qtyPcs, 9);
  assert.equal(p.stock[0].qtyPcs, 41); assert.equal(p.stockValueCents, 4 * 9500 + 1000);
  assert.equal((await call('GET', `/subadmin/reconciliations/preview?userId=${ids.user}`, undefined, T.sub)).data.money.expectedCashCents, 4500);
});

test('cancel and reject give the sales back; a remitted sale cannot be voided', async () => {
  const body = { cashCents: 4500, lines: [{ itemId: ids.A, countedPcs: 41, action: 'KEEP' }] };
  const a = await call('POST', '/mobile/reconciliations', body, T.u);
  assert.equal(a.data.remittance.expectedCashCents, 4500);
  assert.equal((await call('POST', `/mobile/sales/${ids.cashSale}/void`, { reason: 'wrong item' }, T.u)).err.code, 'ALREADY_REMITTED');
  assert.equal((await call('GET', '/mobile/reconciliations/preview', undefined, T.u)).data.money.salesCount, 0);
  await call('POST', `/mobile/reconciliations/${a.data.id}/cancel`, {}, T.u);
  assert.equal((await call('GET', '/mobile/reconciliations/preview', undefined, T.u)).data.money.expectedCashCents, 4500);
  const b = await call('POST', '/mobile/reconciliations', body, T.u);
  await call('POST', `/subadmin/reconciliations/${b.data.id}/reject`, { reason: 'Recount' }, T.sub);
  assert.equal((await call('GET', '/mobile/reconciliations/preview', undefined, T.u)).data.money.expectedCashCents, 4500);
});

test('approval records cash received, cash short and the value of stock short', async () => {
  const s = await call('POST', '/mobile/reconciliations', { cashCents: 4500, lines: [{ itemId: ids.A, countedPcs: 39, action: 'RETURN' }] }, T.u);
  assert.equal((await call('POST', `/subadmin/reconciliations/${s.data.id}/confirm`, {}, T.sub)).err.code, 'CASH_RECEIVED_REQUIRED');
  const ok = (await call('POST', `/subadmin/reconciliations/${s.data.id}/confirm`, { cashReceivedCents: 4000 }, T.sub)).data;
  assert.equal(ok.status, 'COMPLETED');
  assert.equal(ok.remittance.receivedCashCents, 4000); assert.equal(ok.remittance.differenceCents, -500);
  assert.equal(ok.remittance.soldItems[0].amountCents, 9000);
  assert.equal(ok.stockValue.countedCents, 3 * 9500 + 9000);
  assert.equal(ok.stockValue.shortageCents, (4 * 9500 + 1000) - (3 * 9500 + 9000));
  assert.equal((await call('POST', `/subadmin/sales/${ids.cashSale}/void`, { reason: 'late void' }, T.sub)).err.code, 'ALREADY_REMITTED');
  const list = (await call('GET', '/subadmin/reconciliations', undefined, T.sub)).data.items[0];
  assert.equal(list.remittance.differenceCents, -500);
});

test('sold-out van: money only; nothing to remit is refused; next remittance starts clean', async () => {
  assert.equal((await call('POST', '/mobile/reconciliations', { cashCents: 0, lines: [] }, T.u)).err.code, 'NOTHING_TO_REMIT');
  assert.equal((await call('POST', '/mobile/reconciliations', { lines: [] }, T.u)).status, 400);
  await call('POST', '/subadmin/picklists', { userId: ids.user, lines: [{ itemId: ids.A, pcs: 2 }] }, T.sub);
  await sell(2, 'CASH', 2000);
  const r = await call('POST', '/subadmin/reconciliations', { userId: ids.user, lines: [], cashReceivedCents: 2000 }, T.sub);
  assert.equal(r.status, 201, JSON.stringify(r.err));
  assert.equal(r.data.remittance.expectedCashCents, 2000); assert.equal(r.data.remittance.differenceCents, 0);
});
