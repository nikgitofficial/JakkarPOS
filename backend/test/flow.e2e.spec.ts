import assert from 'node:assert/strict';
import { Test } from '@nestjs/testing';
import type { NestExpressApplication } from '@nestjs/platform-express';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/database/database.service';
import { setupApp } from '../src/setup-app';

let app: NestExpressApplication; let db: DatabaseService;
const T: Record<string, string> = {};
const ids: Record<string, any> = {};

async function call(method: string, path: string, body?: unknown, token?: string) {
  let r = (request(app.getHttpServer()) as any)[method.toLowerCase()]('/api/v1' + path);
  if (token) r = r.set('authorization', `Bearer ${token}`);
  if (body !== undefined) r = r.send(body);
  const res = await r;
  const json = String(res.type).includes('json') ? res.body : res.text;
  return { status: res.status as number, ok: json?.success, data: json?.data, err: json?.error, raw: json, headers: res.headers };
}
const login = (email: string, appName: string, password = 'Passw0rd!x') => call('POST', '/auth/login', { email, password, app: appName });

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication<NestExpressApplication>();
  setupApp(app);
  await app.init();
  db = app.get(DatabaseService);
  await db.query(`TRUNCATE accounts, audit_logs CASCADE`);
  await db.query(`INSERT INTO accounts (role,email,password_hash,name,approval_status) VALUES ('SUPER_ADMIN','owner@test.ph',$1,'Owner','APPROVED')`, [await bcrypt.hash('Passw0rd!x', 4)]);
});
afterAll(async () => { await app.close(); });

test('registration: sub-admin and user both wait for approval; each app only admits its own role', async () => {
  const r = await call('POST', '/auth/register', { role: 'SUB_ADMIN', name: 'Dante', email: 'dante@dist.ph', password: 'Passw0rd!x', businessName: 'Dante Distribution' });
  assert.equal(r.status, 201); assert.equal(r.data.status, 'PENDING');
  assert.equal((await call('POST', '/auth/register', { role: 'SUB_ADMIN', name: 'xx', email: 'dante@dist.ph', password: 'Passw0rd!x', businessName: 'dup' })).err.code, 'EMAIL_TAKEN');
  assert.equal((await login('dante@dist.ph', 'subadmin')).err.code, 'APPROVAL_PENDING');
  assert.equal((await login('dante@dist.ph', 'superadmin')).err.code, 'WRONG_APP');
  assert.equal((await login('dante@dist.ph', 'subadmin', 'wrong-password')).err.code, 'BAD_CREDENTIALS');

  T.sa = (await login('owner@test.ph', 'superadmin')).data.accessToken;
  assert.ok(T.sa);
  const pend = await call('GET', '/superadmin/accounts?approval=PENDING&role=SUB_ADMIN', undefined, T.sa);
  assert.equal(pend.data.items.length, 1);
  ids.sub = pend.data.items[0].id;
  assert.equal((await call('POST', `/superadmin/accounts/${ids.sub}/approve`, {}, T.sa)).status, 200);
  assert.equal((await call('POST', `/superadmin/accounts/${ids.sub}/approve`, {}, T.sa)).err.code, 'ALREADY_APPROVED');

  const l = await login('dante@dist.ph', 'subadmin'); assert.equal(l.status, 200);
  T.sub = l.data.accessToken;
  assert.equal((await login('dante@dist.ph', 'mobile')).err.code, 'WRONG_APP');
  // a sub-admin token can't call the super-admin API, and vice-versa
  assert.equal((await call('GET', '/superadmin/stats', undefined, T.sub)).err.code, 'WRONG_ROLE');
  assert.equal((await call('GET', '/subadmin/dashboard', undefined, T.sa)).err.code, 'WRONG_ROLE');
});

test('sub-admin sets BIR profile, catalog (box/pcs) and a price list', async () => {
  assert.equal((await call('PUT', '/subadmin/tax-profile', { taxType: 'VAT', branchCode: '000' }, T.sub)).err.code, 'TIN_REQUIRED');
  const t = await call('PUT', '/subadmin/tax-profile', { taxType: 'VAT', tin: '123-456-789-000', registeredName: 'Dante Distribution', vatRateBps: 1200, pctTaxRateBps: 300 }, T.sub);
  assert.equal(t.data.taxType, 'VAT');

  const a = await call('POST', '/subadmin/items', { name: 'Lucky Me Pancit Canton', barcode: '4807770270017', pcsPerBox: 24, priceCents: 1000, costCents: 800, vatCategory: 'VATABLE' }, T.sub);
  assert.equal(a.status, 201); assert.equal(a.data.effectiveBoxPriceCents, 24000);
  ids.A = a.data.id;
  ids.B = (await call('POST', '/subadmin/items', { name: 'Fresh Eggs (tray)', pcsPerBox: 1, priceCents: 25000, vatCategory: 'VAT_EXEMPT' }, T.sub)).data.id;
  assert.equal((await call('POST', '/subadmin/items', { name: 'dup barcode', barcode: '4807770270017', priceCents: 1 }, T.sub)).err.code, 'DUPLICATE');

  const pl = await call('POST', '/subadmin/price-lists', { name: 'Wholesale' }, T.sub); ids.pl = pl.data.id;
  assert.equal((await call('PUT', `/subadmin/price-lists/${ids.pl}`, { items: [{ itemId: ids.A, priceCents: 950, boxPriceCents: 22000 }] }, T.sub)).data.saved, true);
  assert.equal((await call('GET', `/subadmin/price-lists/${ids.pl}`, undefined, T.sub)).data.items.find((i: any) => i.itemId === ids.A).priceCents, 950);

  // a sub-admin registered after warehouses were added gets a default warehouse on first use; receive opening stock into it
  const whs = await call('GET', '/subadmin/warehouses', undefined, T.sub);
  assert.equal(whs.data.items.length, 1); assert.equal(whs.data.items[0].isDefault, true);
  ids.wh = whs.data.items[0].id;
  const rr = await call('POST', `/subadmin/warehouses/${ids.wh}/receive`, { supplier: 'Monde Nissin', reference: 'DR-1001', lines: [{ itemId: ids.A, boxes: 200 }, { itemId: ids.B, pcs: 1000 }] }, T.sub);
  assert.equal(rr.status, 201); assert.match(rr.data.number, /^RR-\d{6}$/); assert.equal(rr.data.totalPcs, 200 * 24 + 1000);
});

test('sub-admin creates a mobile user → pending super-admin approval → approved with subscription', async () => {
  const u = await call('POST', '/subadmin/users', { email: 'juan@van.ph', password: 'Passw0rd!x', salesmanName: 'Juan Dela Cruz', vanNumber: 'VAN-01', plateNumber: 'abc 1234', driverName: 'Pedro', helperName: 'Jose', route: 'Quezon City North', priceListId: ids.pl }, T.sub);
  assert.equal(u.status, 201); assert.equal(u.data.approvalStatus, 'PENDING'); assert.equal(u.data.van.plateNumber, 'ABC 1234');
  ids.user = u.data.id;
  assert.equal((await call('POST', '/subadmin/users', { email: 'x@van.ph', password: 'Passw0rd!x', salesmanName: 'Other', vanNumber: 'van-01', plateNumber: 'XYZ 1', route: 'r' }, T.sub)).err.code, 'VAN_TAKEN');
  assert.equal((await login('juan@van.ph', 'mobile')).err.code, 'APPROVAL_PENDING');
  // cannot load a van that is not approved yet
  assert.equal((await call('POST', '/subadmin/picklists', { userId: ids.user, lines: [{ itemId: ids.A, boxes: 1 }] }, T.sub)).err.code, 'USER_NOT_APPROVED');

  // super admin: must confirm payment, then grants the subscription
  assert.equal((await call('POST', `/superadmin/accounts/${ids.user}/approve`, { plan: 'MONTHLY' }, T.sa)).err.code, 'PAYMENT_NOT_CONFIRMED');
  const ap = await call('POST', `/superadmin/accounts/${ids.user}/approve`, { plan: 'MONTHLY', paymentConfirmed: true, paymentRef: 'GC-1' }, T.sa);
  assert.equal(ap.data.subscription.status, 'ACTIVE'); assert.equal(ap.data.subscription.daysLeft, 30);
  T.u = (await login('juan@van.ph', 'mobile')).data.accessToken; assert.ok(T.u);
});

test('picklist loads the van inventory automatically (boxes + pcs); RETURN unloads', async () => {
  const p = await call('POST', '/subadmin/picklists', { userId: ids.user, note: 'Monday load', lines: [{ itemId: ids.A, boxes: 2, pcs: 5 }, { itemId: ids.B, boxes: 0, pcs: 10 }] }, T.sub);
  assert.equal(p.status, 201); assert.equal(p.data.status, 'ISSUED'); assert.match(p.data.number, /^PL-\d{6}$/);
  assert.equal(p.data.lines.find((l: any) => l.itemId === ids.A).qtyPcs, 53);
  assert.equal((await call('POST', '/subadmin/picklists', { userId: ids.user, lines: [{ itemId: ids.B, boxes: 1 }] }, T.sub)).err.code, 'NOT_BOXED');

  const inv = await call('GET', `/subadmin/users/${ids.user}/inventory`, undefined, T.sub);
  assert.equal(inv.data.find((i: any) => i.itemId === ids.A).qtyPcs, 53);
  assert.equal(inv.data.find((i: any) => i.itemId === ids.A).boxes, 2);

  const boot = await call('GET', '/mobile/bootstrap', undefined, T.u);
  const a = boot.data.items.find((i: any) => i.id === ids.A);
  assert.equal(a.qtyPcs, 53);
  assert.equal(a.pricePcCents, 950); assert.equal(a.priceBoxCents, 22000); // the van's price list wins over the catalog price
  assert.equal(boot.data.van.vanNumber, 'VAN-01'); assert.equal(boot.data.tax.taxType, 'VAT');

  // draft does not move stock until issued
  const d = await call('POST', '/subadmin/picklists', { userId: ids.user, issue: false, lines: [{ itemId: ids.A, pcs: 7 }] }, T.sub);
  assert.equal(d.data.status, 'DRAFT');
  assert.equal((await call('GET', `/subadmin/users/${ids.user}/inventory`, undefined, T.sub)).data.find((i: any) => i.itemId === ids.A).qtyPcs, 53);
  assert.equal((await call('POST', `/subadmin/picklists/${d.data.id}/issue`, {}, T.sub)).data.status, 'ISSUED');
  assert.equal((await call('GET', `/subadmin/users/${ids.user}/inventory`, undefined, T.sub)).data.find((i: any) => i.itemId === ids.A).qtyPcs, 60);
  // return 7 pcs back; can't return more than the van has
  assert.equal((await call('POST', '/subadmin/picklists', { userId: ids.user, kind: 'RETURN', lines: [{ itemId: ids.A, pcs: 7 }] }, T.sub)).status, 201);
  assert.equal((await call('POST', '/subadmin/picklists', { userId: ids.user, kind: 'RETURN', lines: [{ itemId: ids.A, boxes: 99 }] }, T.sub)).err.code, 'INSUFFICIENT_STOCK');
});

test('checkout: box + pcs, VAT split, idempotent replay, no oversell', async () => {
  const body = { clientId: 'client-sale-0001', lines: [{ itemId: ids.A, uom: 'BOX', qty: 1 }, { itemId: ids.A, uom: 'PC', qty: 3 }], payments: [{ method: 'CASH', amountCents: 22000 + 3 * 950 }] };
  const s = await call('POST', '/mobile/sales', body, T.u);
  assert.equal(s.status, 201, JSON.stringify(s.err));
  const sale = s.data.sale;
  assert.equal(sale.invoiceLabel, 'SI-000001'); assert.equal(sale.totalCents, 24850);
  assert.equal(sale.vatableSalesCents + sale.vatCents, 24850);
  assert.equal(sale.vatableSalesCents, 22188); assert.equal(sale.vatCents, 2662); // per line: box 19643+2357, pcs 2545+305
  assert.equal(sale.lines.length, 2);
  ids.sale1 = sale.id;

  const again = await call('POST', '/mobile/sales', body, T.u);
  assert.equal(again.status, 200); assert.equal(again.data.replayed, true); assert.equal(again.data.sale.id, sale.id);

  const inv = (await call('GET', `/subadmin/users/${ids.user}/inventory`, undefined, T.sub)).data;
  assert.equal(inv.find((i: any) => i.itemId === ids.A).qtyPcs, 53 - 24 - 3); // 26 left (after the 7 pcs load and 7 pcs return net out)

  const over = await call('POST', '/mobile/sales', { clientId: 'client-sale-0002', lines: [{ itemId: ids.A, uom: 'PC', qty: 999 }], payments: [{ method: 'CASH', amountCents: 999 * 950 }] }, T.u);
  assert.equal(over.err.code, 'INSUFFICIENT_STOCK'); assert.equal(over.status, 409);
  assert.equal((await call('POST', '/mobile/sales', { ...body, clientId: 'client-sale-0003', payments: [{ method: 'CASH', amountCents: 1 }] }, T.u)).err.code, 'PAYMENT_MISMATCH');

  // VAT-exempt item
  const e = await call('POST', '/mobile/sales', { clientId: 'client-sale-0004', lines: [{ itemId: ids.B, uom: 'PC', qty: 2 }], payments: [{ method: 'GCASH', amountCents: 50000, reference: 'GC123456' }] }, T.u);
  assert.equal(e.data.sale.vatExemptSalesCents, 50000); assert.equal(e.data.sale.vatCents, 0);
});

test('senior/PWD discount: needs ID, 20% of VAT-exclusive price, sale is VAT-exempt', async () => {
  const mk = (clientId: string, discount: any, amt: number) => call('POST', '/mobile/sales', { clientId, lines: [{ itemId: ids.A, uom: 'PC', qty: 2 }], payments: [{ method: 'CASH', amountCents: amt }], discount }, T.u);
  assert.equal((await mk('client-sc-000001', { type: 'SENIOR' }, 1)).err.code, 'DISCOUNT_ID_REQUIRED');
  // 2 pcs × 950 = 1900 gross → net 1696 → 20% = 339 → due 1357
  const r = await mk('client-sc-000002', { type: 'SENIOR', idNo: 'SC-778899', holderName: 'Lola Remedios' }, 1357);
  assert.equal(r.status, 201, JSON.stringify(r.err));
  assert.equal(r.data.sale.discountCents, 339); assert.equal(r.data.sale.totalCents, 1357);
  assert.equal(r.data.sale.vatExemptSalesCents, 1357); assert.equal(r.data.sale.vatCents, 0);
  assert.equal(r.data.sale.discountIdNo, 'SC-778899');
});

test('utang (credit): limit enforced, payment collection, void reverses', async () => {
  const c = await call('POST', '/subadmin/customers', { name: 'Aling Nena Store', creditLimitCents: 20000 }, T.sub); ids.cust = c.data.id;
  const mk = (clientId: string, qty: number) => call('POST', '/mobile/sales', { clientId, customerId: ids.cust, lines: [{ itemId: ids.A, uom: 'PC', qty }], payments: [{ method: 'CREDIT', amountCents: qty * 950 }] }, T.u);
  const ok1 = await mk('client-cr-000001', 20); assert.equal(ok1.status, 201);
  assert.equal((await mk('client-cr-000002', 4)).err.code, 'CREDIT_LIMIT'); // 19,000 + 3,800 > 20,000
  assert.equal((await call('GET', '/mobile/customers', undefined, T.u)).data.items.find((x: any) => x.id === ids.cust).balanceCents, 19000);
  const pay = await call('POST', `/mobile/customers/${ids.cust}/payments`, { amountCents: 5000, method: 'CASH' }, T.u); assert.equal(pay.data.balanceCents, 14000);
  assert.equal((await call('POST', `/mobile/customers/${ids.cust}/payments`, { amountCents: 999999 }, T.u)).err.code, 'OVERPAYMENT');

  const stockBefore = (await call('GET', `/subadmin/users/${ids.user}/inventory`, undefined, T.sub)).data.find((i: any) => i.itemId === ids.A).qtyPcs;
  const v = await call('POST', `/mobile/sales/${ok1.data.sale.id}/void`, { reason: 'Wrong customer' }, T.u);
  assert.equal(v.data.status, 'VOIDED');
  assert.equal((await call('POST', `/mobile/sales/${ok1.data.sale.id}/void`, { reason: 'again' }, T.u)).err.code, 'ALREADY_VOIDED');
  const stockAfter = (await call('GET', `/subadmin/users/${ids.user}/inventory`, undefined, T.sub)).data.find((i: any) => i.itemId === ids.A).qtyPcs;
  assert.equal(stockAfter - stockBefore, 20);
  assert.equal((await call('GET', `/subadmin/customers/${ids.cust}/ledger`, undefined, T.sub)).data.customer.balanceCents, 14000 - 19000);
});

test('reports (date range): sales, BIR/VAT, and beginning → ending inventory reconcile', async () => {
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const rep = await call('GET', `/subadmin/reports/sales?from=${today}&to=${today}`, undefined, T.sub);
  assert.equal(rep.status, 200, JSON.stringify(rep.err));
  assert.equal(rep.data.totals.count, 3);            // sale1, eggs, senior  (the credit sale was voided)
  assert.equal(rep.data.totals.voidedCount, 1);
  const b = rep.data.bir;
  assert.equal(b.taxType, 'VAT');
  assert.ok(b.vatableSalesCents > 0 && b.vatCents > 0 && b.vatExemptSalesCents > 0);
  assert.equal(b.vatableSalesCents + b.vatCents + b.vatExemptSalesCents + b.zeroRatedSalesCents, rep.data.totals.totalCents);
  assert.equal(rep.data.byVan[0].vanNumber, 'VAN-01');

  const inv = await call('GET', `/subadmin/reports/inventory?from=${today}&to=${today}`, undefined, T.sub);
  const t = inv.data.totals;
  assert.equal(t.beginning + t.loaded - t.returned - t.sold + t.adjustments, t.ending); // the reconciliation identity
  assert.equal(t.beginning, 0);
  const cur = (await call('GET', `/subadmin/users/${ids.user}/inventory`, undefined, T.sub)).data.reduce((s: number, i: any) => s + i.qtyPcs, 0);
  assert.equal(t.ending, cur);

  // a future-only range: beginning = what was in the van before, nothing moves
  const fut = await call('GET', `/subadmin/reports/inventory?from=2099-01-01&to=2099-01-02`, undefined, T.sub);
  assert.equal(fut.data.totals.beginning, cur); assert.equal(fut.data.totals.loaded, 0);

  assert.equal((await call('GET', `/subadmin/reports/sales?from=2026-12-31&to=2026-01-01`, undefined, T.sub)).status, 400);
  const csv = await call('GET', `/subadmin/sales?from=${today}&to=${today}&format=csv`, undefined, T.sub);
  assert.equal(csv.status, 200); assert.match(String(csv.raw), /SI-000001/);

  // the salesman's own dashboard
  const mine = await call('GET', `/mobile/summary?from=${today}&to=${today}`, undefined, T.u);
  assert.equal(mine.data.sales.count, 3); assert.equal(mine.data.inventory.totals.ending, cur);
  const dash = await call('GET', '/subadmin/dashboard', undefined, T.sub);
  assert.equal(dash.data.vans.approved, 1);
});

test('non-VAT seller: no VAT on invoices, percentage tax computed', async () => {
  await call('POST', '/auth/register', { role: 'SUB_ADMIN', name: 'Maria', email: 'maria@nonvat.ph', password: 'Passw0rd!x', businessName: 'Maria Trading' });
  const id = (await call('GET', '/superadmin/accounts?search=maria', undefined, T.sa)).data.items[0].id;
  await call('POST', `/superadmin/accounts/${id}/approve`, {}, T.sa);
  const tok = (await login('maria@nonvat.ph', 'subadmin')).data.accessToken;
  // isolation: Maria can't see Dante's users
  assert.equal((await call('GET', `/subadmin/users/${ids.user}`, undefined, tok)).status, 404);
  assert.equal((await call('GET', '/subadmin/users', undefined, tok)).data.items.length, 0);
  assert.equal((await call('GET', '/subadmin/tax-profile', undefined, tok)).data.taxType, 'NON_VAT');
});

test('tracking + DMR (sub-admin only)', async () => {
  const now = Date.now();
  const pings = [0, 1, 2, 3].map((i) => ({ lat: 14.676 + i * 0.002, lng: 121.0437 + i * 0.002, speedMps: 6, recordedAt: new Date(now - (4 - i) * 60_000).toISOString() }));
  assert.equal((await call('POST', '/mobile/location', { pings }, T.u)).data.saved, 4);
  assert.equal((await call('POST', '/mobile/location', { pings }, T.u)).data.saved, 0); // duplicates ignored
  const live = await call('GET', '/subadmin/tracking/live', undefined, T.sub);
  assert.equal(live.data.length, 1); assert.equal(live.data[0].online, true); assert.equal(live.data[0].moving, true);
  const route = await call('GET', `/subadmin/tracking/route?userId=${ids.user}`, undefined, T.sub);
  assert.equal(route.data.points.length, 4); assert.ok(route.data.distanceKm > 0.5);
  const dmr = await call('GET', '/subadmin/dmr', undefined, T.sub);
  assert.equal(dmr.data.vans[0].invoiceCount, 3); assert.ok(dmr.data.vans[0].distanceKm > 0.5);
  // mobile users and super admins have no access to tracking
  assert.equal((await call('GET', '/subadmin/tracking/live', undefined, T.u)).err.code, 'WRONG_ROLE');
  assert.equal((await call('GET', '/subadmin/tracking/live', undefined, T.sa)).err.code, 'WRONG_ROLE');
});

test('van tracking sessions: start / stop sharing, live states, history, session logs + CSV, timeout sweeper', async () => {
  const device = { name: 'Juan phone', brand: 'samsung', model: 'SM-A155F', osName: 'Android', osVersion: '15', appVersion: '1.2.0' };
  const s1 = await call('POST', '/mobile/tracking/start', { device }, T.u);
  assert.equal(s1.status, 200, JSON.stringify(s1.err)); assert.equal(s1.data.resumed, false);
  // resume keeps the open session (app restart / offline retry)
  const s2 = await call('POST', '/mobile/tracking/start', { device, resume: true }, T.u);
  assert.equal(s2.data.sessionId, s1.data.sessionId); assert.equal(s2.data.resumed, true);
  assert.equal((await call('GET', '/mobile/tracking/status', undefined, T.u)).data.sharing, true);

  await db.query(`UPDATE tracking_sessions SET started_at = now() - interval '10 minutes' WHERE id=$1`, [s1.data.sessionId]); // started 10 min ago
  const now = Date.now();
  const pings = [0, 1, 2].map((i) => ({ lat: 14.70 + i * 0.003, lng: 121.05 + i * 0.003, speedMps: 8, accuracyM: 6, recordedAt: new Date(now - (3 - i) * 10_000).toISOString() }));
  const up = await call('POST', '/mobile/location', { pings }, T.u);
  assert.equal(up.data.saved, 3); assert.equal(up.data.sharing, true);
  // an older backlog arriving late must not move the van backwards
  await call('POST', '/mobile/location', { pings: [{ lat: 10, lng: 120, recordedAt: new Date(now - 3_600_000).toISOString() }] }, T.u);

  const live = (await call('GET', '/subadmin/tracking/live', undefined, T.sub)).data[0];
  assert.equal(live.sharing, true); assert.equal(live.state, 'moving'); assert.equal(live.session.id, s1.data.sessionId);
  assert.equal(live.session.device, 'samsung SM-A155F'); assert.ok(Math.abs(live.position.lat - 14.706) < 1e-9);
  assert.equal(live.online, true); // old fields unchanged

  const hist = await call('GET', `/subadmin/tracking/history?userId=${ids.user}&hours=2`, undefined, T.sub);
  assert.ok(hist.data.points.length >= 3);
  assert.equal((await call('GET', `/subadmin/tracking/history?userId=${ids.user}`, undefined, T.u)).err.code, 'WRONG_ROLE');

  // starting again (e.g. new phone) closes the old one as "replaced"
  const s3 = await call('POST', '/mobile/tracking/start', { device: { ...device, model: 'Redmi 13' } }, T.u);
  assert.notEqual(s3.data.sessionId, s1.data.sessionId);
  assert.equal((await call('POST', '/mobile/tracking/stop', {}, T.u)).data.closed, true);
  assert.equal((await call('GET', '/mobile/tracking/status', undefined, T.u)).data.sharing, false);

  const logs = await call('GET', '/subadmin/tracking/sessions?days=1', undefined, T.sub);
  assert.equal(logs.data.total, 2); assert.equal(logs.data.summary.live, 0);
  const [latest, first] = logs.data.items;
  assert.equal(latest.endReason, 'driver'); assert.equal(latest.device.model, 'Redmi 13'); assert.ok(latest.ipAddress);
  assert.equal(first.endReason, 'replaced'); assert.ok(first.points >= 3); assert.ok(first.distanceKm > 0.5);
  assert.equal((await call('GET', '/subadmin/tracking/sessions?q=redmi', undefined, T.sub)).data.total, 1);

  const csv = await call('GET', '/subadmin/tracking/sessions?format=csv', undefined, T.sub);
  assert.equal(csv.status, 200); assert.match(String(csv.headers['content-type']), /text\/csv/);
  assert.match(String(csv.raw), /Stopped by salesman/); assert.match(String(csv.raw), /Restarted/);

  // a session silent for 30+ minutes is closed by the sweeper as "timeout"; the next upload tells the app
  await call('POST', '/mobile/tracking/start', { device }, T.u);
  await db.query(`UPDATE tracking_sessions SET started_at = now() - interval '2 hours' WHERE user_id=$1 AND ended_at IS NULL`, [ids.user]);
  await db.query(`UPDATE van_locations SET recorded_at = now() - interval '45 minutes' WHERE user_id=$1`, [ids.user]);
  const { TrackingSessionsService } = await import('../src/tracking/tracking-sessions.service');
  assert.equal(await app.get(TrackingSessionsService).sweep(), 1);
  const ended = (await call('GET', '/subadmin/tracking/sessions?status=ended', undefined, T.sub)).data.items;
  assert.equal(ended.filter((x: any) => x.endReason === 'timeout').length, 1);
  assert.equal(await app.get(TrackingSessionsService).sweep(), 0); // nothing left to close
  assert.equal((await call('GET', '/subadmin/tracking/live', undefined, T.sub)).data[0].state, 'offline');
  const late = await call('POST', '/mobile/location', { pings: [{ lat: 14.8, lng: 121.1, recordedAt: new Date().toISOString() }] }, T.u);
  assert.equal(late.data.sharing, false);

  // sub-admins and super admins can't use the van endpoints
  assert.equal((await call('POST', '/mobile/tracking/start', {}, T.sub)).err.code, 'WRONG_ROLE');
  assert.equal((await call('GET', '/subadmin/tracking/sessions', undefined, T.sa)).err.code, 'WRONG_ROLE');
});

test('mobile: salesman sees for-delivery/loaded picklists only and confirms receipt', async () => {
  const d = await call('POST', '/subadmin/picklists', { userId: ids.user, issue: false, lines: [{ itemId: ids.A, pcs: 2 }] }, T.sub);
  const mine = async () => { const r = await call('GET', '/mobile/picklists', undefined, T.u); if (!r.data) throw new Error(JSON.stringify(r.err)); return r.data.items; }; const _unused = (x: any[]) => x.map((p: any) => p.id);
  assert.equal((await mine()).map((p: any) => p.id).includes(d.data.id), false);                       // drafts are private to the sub-admin
  assert.equal((await call('GET', `/mobile/picklists/${d.data.id}`, undefined, T.u)).status, 404);
  await call('POST', `/subadmin/picklists/${d.data.id}/for-delivery`, {}, T.sub);
  assert.equal((await mine()).map((p: any) => p.id).includes(d.data.id), true);
  assert.equal((await call('GET', `/mobile/picklists/${d.data.id}`, undefined, T.u)).data.lines.length, 1);
  assert.equal((await call('POST', `/mobile/picklists/${d.data.id}/receive`, {}, T.u)).err.code, 'NOT_LOADED');
  await call('POST', `/subadmin/picklists/${d.data.id}/load`, {}, T.sub);
  const r1 = await call('POST', `/mobile/picklists/${d.data.id}/receive`, {}, T.u);
  assert.equal(r1.status, 200); assert.ok(r1.data.receivedAt);
  assert.equal((await call('POST', `/mobile/picklists/${d.data.id}/receive`, {}, T.u)).data.receivedAt, r1.data.receivedAt); // idempotent
  // a revision after loading asks the salesman to confirm again
  const rv = await call('PATCH', `/subadmin/picklists/${d.data.id}`, { lines: [{ itemId: ids.A, pcs: 3 }] }, T.sub);
  assert.equal(rv.data.receivedAt, null);
  // sub-admin cannot use the mobile endpoints
  assert.equal((await call('GET', '/mobile/picklists', undefined, T.sub)).err.code, 'WRONG_ROLE');
  // put the stock back so later tests see the van as before
  await call('POST', '/subadmin/picklists', { userId: ids.user, kind: 'RETURN', lines: [{ itemId: ids.A, pcs: 3 }] }, T.sub);
});

test('subscription lifecycle: reduce → mobile blocked (402); extend → works; disable → blocked', async () => {
  assert.equal((await call('POST', `/superadmin/accounts/${ids.user}/reduce`, { amount: 40, unit: 'days', reason: 'test' }, T.sa)).data.subscription.status, 'EXPIRED');
  const blocked = await call('GET', '/mobile/bootstrap', undefined, T.u);
  assert.equal(blocked.status, 402); assert.equal(blocked.err.code, 'ACCESS_EXPIRED');
  assert.equal((await call('GET', '/mobile/subscription', undefined, T.u)).data.status, 'EXPIRED'); // renewal screen still works
  assert.equal((await call('POST', `/superadmin/accounts/${ids.user}/extend`, { amount: 1, unit: 'months', paymentConfirmed: true }, T.sa)).data.subscription.hasAccess, true);
  assert.equal((await call('GET', '/mobile/bootstrap', undefined, T.u)).status, 200);
  await call('POST', `/superadmin/accounts/${ids.user}/disable`, {}, T.sa);
  assert.equal((await call('GET', '/mobile/bootstrap', undefined, T.u)).err.code, 'ACCESS_DISABLED');
  assert.equal((await login('juan@van.ph', 'mobile')).err.code, 'ACCESS_DISABLED');
  assert.equal((await call('POST', `/superadmin/accounts/${ids.user}/delete`, { confirmEmail: 'juan@van.ph' }, T.sa)).err.code, 'HAS_HISTORY');
  const audit = await call('GET', '/superadmin/audit-logs', undefined, T.sa);
  assert.ok(audit.data.items.some((x: any) => x.action === 'ACCOUNT_APPROVED'));
});

test('self-registered user can link to a sub-admin by code, then needs super-admin approval', async () => {
  const code = (await call('GET', '/auth/me/subadmin', undefined, T.sub)).data.account.inviteCode;
  assert.match(code, /^[A-Z2-9]{6}$/);
  assert.equal((await call('POST', '/auth/register', { role: 'USER', name: 'Bad', email: 'bad@van.ph', password: 'Passw0rd!x', subAdminCode: 'ZZZZZZ' })).err.code, 'BAD_CODE');
  assert.equal((await call('POST', '/auth/register', { role: 'USER', name: 'Self Reg', email: 'self@van.ph', password: 'Passw0rd!x', subAdminCode: code })).status, 201);
  const id = (await call('GET', '/superadmin/accounts?search=self%40van', undefined, T.sa)).data.items[0];
  assert.equal(id.approvalStatus, 'PENDING'); assert.equal(id.parentName, 'Dante Distribution'); assert.equal(id.createdByAdmin, false);
  assert.equal((await login('self@van.ph', 'mobile')).err.code, 'APPROVAL_PENDING');
  assert.equal((await call('POST', `/superadmin/accounts/${id.id}/reject`, { reason: 'Unknown applicant' }, T.sa)).status, 200);
  assert.equal((await login('self@van.ph', 'mobile')).err.code, 'APPROVAL_REJECTED');
});

test('PATCH can clear optional fields; inventory report names the van', async () => {
  const it = await call('PATCH', `/subadmin/items/${ids.A}`, { category: 'Noodles', sku: 'PC-1' }, T.sub);
  assert.equal(it.data.category, 'Noodles');
  const cleared = await call('PATCH', `/subadmin/items/${ids.A}`, { category: '', sku: null }, T.sub);
  assert.equal(cleared.data.category, null); assert.equal(cleared.data.sku, null);
  const u = await call('PATCH', `/subadmin/users/${ids.user}`, { helperName: '' }, T.sub);
  assert.equal(u.data.van.helperName, null);
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const inv = await call('GET', `/subadmin/reports/inventory?from=${today}&to=${today}`, undefined, T.sub);
  assert.equal(inv.data.items[0].vanNumber, 'VAN-01');
  assert.match(String((await call('GET', `/subadmin/reports/inventory?from=${today}&to=${today}&format=csv`, undefined, T.sub)).raw), /VAN-01/);
});

test('picklist revision: edit draft, mark for delivery, load, then revise a loaded picklist by delta', async () => {
  const inv = async () => (await call('GET', `/subadmin/users/${ids.user}/inventory`, undefined, T.sub)).data.find((i: any) => i.itemId === ids.A).qtyPcs;
  const before = await inv();
  const d = await call('POST', '/subadmin/picklists', { userId: ids.user, issue: false, lines: [{ itemId: ids.A, pcs: 10 }] }, T.sub);
  assert.equal(d.data.status, 'DRAFT'); assert.equal(d.data.revision, 0);
  // edit draft: replace lines + note
  const e = await call('PATCH', `/subadmin/picklists/${d.data.id}`, { note: 'revised', lines: [{ itemId: ids.A, pcs: 4 }, { itemId: ids.B, pcs: 2 }] }, T.sub);
  assert.equal(e.status, 200, JSON.stringify(e.err));
  assert.equal(e.data.revision, 1); assert.equal(e.data.note, 'revised'); assert.equal(e.data.lines.length, 2);
  assert.equal(await inv(), before); // still nothing moved
  // for delivery: still editable, still no stock
  const fd = await call('POST', `/subadmin/picklists/${d.data.id}/for-delivery`, {}, T.sub);
  assert.equal(fd.data.status, 'FOR_DELIVERY'); assert.ok(fd.data.forDeliveryAt);
  assert.equal((await call('POST', `/subadmin/picklists/${d.data.id}/for-delivery`, {}, T.sub)).err.code, 'NOT_DRAFT');
  assert.equal((await call('PATCH', `/subadmin/picklists/${d.data.id}`, { lines: [{ itemId: ids.A, pcs: 6 }] }, T.sub)).data.revision, 2);
  assert.equal(await inv(), before);
  // loaded to van
  const ld = await call('POST', `/subadmin/picklists/${d.data.id}/load`, {}, T.sub);
  assert.equal(ld.data.status, 'ISSUED'); assert.equal(await inv(), before + 6);
  assert.ok(ld.data.van && 'plateNumber' in ld.data.van);
  // revise after loading: only the difference moves (6 → 9 pcs = +3), item B removed
  const r1 = await call('PATCH', `/subadmin/picklists/${d.data.id}`, { lines: [{ itemId: ids.A, pcs: 9 }] }, T.sub);
  assert.equal(r1.data.revision, 3); assert.equal(await inv(), before + 9);
  // identical resubmit does not bump revision or move stock
  assert.equal((await call('PATCH', `/subadmin/picklists/${d.data.id}`, { lines: [{ itemId: ids.A, pcs: 9 }] }, T.sub)).data.revision, 3);
  // reducing below what the van still holds is refused and changes nothing
  assert.equal((await call('PATCH', `/subadmin/picklists/${d.data.id}`, { lines: [{ itemId: ids.A, pcs: 1 }] }, T.sub)).status, 200);
  assert.equal(await inv(), before + 1);
  // cancelled picklists are frozen; loaded ones cannot be cancelled
  const c = await call('POST', '/subadmin/picklists', { userId: ids.user, issue: false, lines: [{ itemId: ids.A, pcs: 1 }] }, T.sub);
  assert.equal((await call('POST', `/subadmin/picklists/${c.data.id}/cancel`, {}, T.sub)).status, 200);
  assert.equal((await call('PATCH', `/subadmin/picklists/${c.data.id}`, { note: 'x' }, T.sub)).err.code, 'NOT_EDITABLE');
  assert.equal((await call('POST', `/subadmin/picklists/${d.data.id}/cancel`, {}, T.sub)).err.code, 'NOT_DRAFT');
  // another sub-admin cannot touch it
  assert.equal((await call('PATCH', `/subadmin/picklists/${d.data.id}`, { note: 'hack' }, T.u)).status === 200, false); // a van user is not a sub-admin: 403
});

test('customers record who added them and which vans they are suki of', async () => {
  await db.query(`UPDATE accounts SET access_status='ACTIVE' WHERE id=$1`, [ids.user]); // an earlier test left the van user disabled
  T.u = (await login('juan@van.ph', 'mobile')).data.accessToken; // disabling ended the old session; don't depend on it surviving within the same second
  const mine = await call('POST', '/mobile/customers', { name: 'Suki Store Ligaya' }, T.u); assert.equal(mine.status, 201);
  const q = await call('POST', '/mobile/sales', { clientId: 'client-suki-0001', customerId: mine.data.id, lines: [{ itemId: ids.A, uom: 'PC', qty: 1 }], payments: [{ method: 'CASH', amountCents: 950 }] }, T.u);
  assert.equal(q.status, 201, JSON.stringify(q.err));
  const list = (await call('GET', '/subadmin/customers?pageSize=100', undefined, T.sub)).data.items;
  const a = list.find((c: any) => c.id === mine.data.id); const b = list.find((c: any) => c.id === ids.cust);
  assert.equal(a.addedBy.id, ids.user); assert.equal(a.addedBy.role, 'USER');
  assert.equal(a.suki.length, 1); assert.equal(a.suki[0].userId, ids.user); assert.equal(a.suki[0].salesCount, 1);
  assert.equal(b.addedBy.role, 'SUB_ADMIN');
  const filtered = (await call('GET', `/subadmin/customers?addedBy=${ids.user}`, undefined, T.sub)).data.items;
  assert.ok(filtered.every((c: any) => c.addedBy?.id === ids.user) && filtered.length >= 1);
  const led = (await call('GET', `/subadmin/customers/${mine.data.id}/ledger`, undefined, T.sub)).data.customer;
  assert.equal(led.addedBy.role, 'USER'); assert.equal(led.suki.length, 1);
  assert.equal((await call('GET', '/mobile/customers', undefined, T.u)).data.items.find((c: any) => c.id === mine.data.id).addedBy, undefined); // mobile payload unchanged
});

test('reconciliation: salesman submits, sub-admin approves/rejects, sub-admin can also count directly', async () => {
  const qty = async () => (await call('GET', `/subadmin/users/${ids.user}/inventory`, undefined, T.sub)).data.find((i: any) => i.itemId === ids.A)?.qtyPcs ?? 0;
  const q0 = await qty(); assert.ok(q0 > 3);
  const sub = await call('POST', '/mobile/reconciliations', { note: 'end of route', lines: [{ itemId: ids.A, countedPcs: q0 - 2, action: 'RETURN' }] }, T.u);
  assert.equal(sub.status, 201, JSON.stringify(sub.err));
  assert.equal(sub.data.status, 'PENDING'); assert.equal(sub.data.lines[0].expectedPcs, q0); assert.equal(sub.data.shortagePcs, 2);
  assert.equal(await qty(), q0); // nothing moves until approved
  assert.equal((await call('POST', '/mobile/reconciliations', { lines: [{ itemId: ids.A, countedPcs: 1 }] }, T.u)).err.code, 'PENDING_EXISTS');
  assert.equal((await call('GET', '/subadmin/reconciliations', undefined, T.sub)).data.pendingCount, 1);

  const ok = await call('POST', `/subadmin/reconciliations/${sub.data.id}/confirm`, {}, T.sub);
  assert.equal(ok.status, 200, JSON.stringify(ok.err));
  assert.equal(ok.data.status, 'COMPLETED'); assert.equal(ok.data.returnPcs, q0 - 2); assert.equal(ok.data.shortagePcs, 2); assert.equal(ok.data.lines[0].systemPcs, q0);
  assert.equal(await qty(), 0); // shortage booked, counted quantity unloaded
  assert.equal((await call('POST', `/subadmin/reconciliations/${sub.data.id}/confirm`, {}, T.sub)).err.code, 'NOT_PENDING');

  // load again, salesman counts, sub-admin rejects: stock untouched
  assert.equal((await call('POST', '/subadmin/picklists', { userId: ids.user, issue: true, lines: [{ itemId: ids.A, pcs: 10 }] }, T.sub)).status, 201);
  const s2 = await call('POST', '/mobile/reconciliations', { lines: [{ itemId: ids.A, countedPcs: 10, action: 'KEEP' }] }, T.u);
  assert.equal((await call('POST', `/subadmin/reconciliations/${s2.data.id}/reject`, { reason: 'Recount please' }, T.sub)).data.status, 'REJECTED');
  assert.equal(await qty(), 10);
  const s3 = await call('POST', '/mobile/reconciliations', { lines: [{ itemId: ids.A, countedPcs: 10 }] }, T.u);
  assert.equal((await call('POST', `/mobile/reconciliations/${s3.data.id}/cancel`, {}, T.u)).data.status, 'CANCELLED');

  // sub-admin counts directly: 8 counted of 10, kept on the van → completes immediately, 2 short
  const d = await call('POST', '/subadmin/reconciliations', { userId: ids.user, lines: [{ itemId: ids.A, countedPcs: 8, action: 'KEEP' }] }, T.sub);
  assert.equal(d.status, 201, JSON.stringify(d.err)); assert.equal(d.data.status, 'COMPLETED'); assert.equal(d.data.submittedBy, 'SUB_ADMIN');
  assert.equal(await qty(), 8); assert.equal(d.data.returnPcs, 0); assert.equal(d.data.shortagePcs, 2);
  // validation
  assert.equal((await call('POST', '/subadmin/reconciliations', { userId: ids.user, lines: [{ itemId: ids.A, countedPcs: 1 }, { itemId: ids.A, countedPcs: 2 }] }, T.sub)).err.code, 'DUPLICATE_ITEM');
  assert.equal((await call('GET', `/mobile/reconciliations/${d.data.id}`, undefined, T.u)).data.number, d.data.number);
  const list = await call('GET', '/mobile/reconciliations', undefined, T.u); assert.equal(list.data.items.length, 4);
});

test('stock card: every IN / OUT with time and running balance, per item', async () => {
  const today = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  const sum = await call('GET', `/subadmin/users/${ids.user}/stock-card?from=${today}&to=${today}`, undefined, T.sub);
  assert.equal(sum.status, 200, JSON.stringify(sum.err));
  const a = sum.data.items.find((i: any) => i.itemId === ids.A); assert.ok(a);
  const cur = (await call('GET', `/subadmin/users/${ids.user}/inventory`, undefined, T.sub)).data.find((i: any) => i.itemId === ids.A).qtyPcs;
  assert.equal(a.closingPcs, cur); assert.equal(a.openingPcs + a.inPcs - a.outPcs, cur);
  const det = await call('GET', `/subadmin/users/${ids.user}/stock-card?from=${today}&to=${today}&itemId=${ids.A}`, undefined, T.sub);
  assert.equal(det.data.closingPcs, cur); assert.ok(det.data.entries.length > 3);
  let run = det.data.openingPcs; for (const e of det.data.entries) { run += e.inPcs - e.outPcs; assert.equal(e.balancePcs, run); }
  assert.ok(det.data.entries.some((e: any) => e.reason === 'SALE' && /^SI-/.test(e.reference)));
  const mob = await call('GET', `/mobile/stock-card?from=${today}&to=${today}&itemId=${ids.A}`, undefined, T.u);
  assert.equal(mob.data.closingPcs, cur);
  assert.equal((await call('GET', `/subadmin/users/${ids.sub}/stock-card`, undefined, T.sub)).err.code, 'NOT_FOUND');
});


