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
  return { status: res.status as number, data: json?.data, err: json?.error };
}
const token = async (email: string, appName: string) => (await call('POST', '/auth/login', { email, password: 'Passw0rd!x', app: appName })).data.accessToken as string;

/** qty of an item in a warehouse / on the van */
const whQty = async (wh: string, item = ids.A) => ((await db.one(`SELECT qty_pcs FROM warehouse_inventory WHERE warehouse_id=$1 AND item_id=$2`, [wh, item]))?.qty_pcs ?? 0) as number;
const vanQty = async (item = ids.A) => ((await db.one(`SELECT qty_pcs FROM van_inventory WHERE user_id=$1 AND item_id=$2`, [ids.user, item]))?.qty_pcs ?? 0) as number;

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
  ids.sub = await add('SUB_ADMIN', 'sub@wh.ph', null);
  ids.other = await add('SUB_ADMIN', 'other@wh.ph', null);
  ids.user = await add('USER', 'van@wh.ph', ids.sub);
  await db.query(`INSERT INTO van_profiles (account_id, van_number, salesman_name) VALUES ($1,'VAN-7','Ben')`, [ids.user]);
  T.sub = await token('sub@wh.ph', 'subadmin'); T.other = await token('other@wh.ph', 'subadmin'); T.u = await token('van@wh.ph', 'mobile');
  ids.A = (await call('POST', '/subadmin/items', { name: 'Sardines', pcsPerBox: 50, priceCents: 2500, costCents: 2000 }, T.sub)).data.id;
  ids.B = (await call('POST', '/subadmin/items', { name: 'Rice 1kg', pcsPerBox: 1, priceCents: 6000 }, T.sub)).data.id;
});
afterAll(async () => { await app.close(); });

test('warehouses: default is created on first use, names are unique, one default at a time', async () => {
  const l = await call('GET', '/subadmin/warehouses', undefined, T.sub);
  assert.equal(l.data.items.length, 1); assert.equal(l.data.items[0].isDefault, true);
  ids.W1 = l.data.items[0].id;
  const w2 = await call('POST', '/subadmin/warehouses', { name: 'Cebu Hub', code: 'ceb', address: 'Mandaue' }, T.sub);
  assert.equal(w2.status, 201); assert.equal(w2.data.code, 'CEB'); assert.equal(w2.data.isDefault, false);
  ids.W2 = w2.data.id;
  assert.equal((await call('POST', '/subadmin/warehouses', { name: 'cebu hub' }, T.sub)).err.code, 'DUPLICATE');
  // switch the default and back
  assert.equal((await call('PATCH', `/subadmin/warehouses/${ids.W2}`, { isDefault: true }, T.sub)).data.isDefault, true);
  assert.equal((await call('GET', `/subadmin/warehouses/${ids.W1}`, undefined, T.sub)).data.isDefault, false);
  assert.equal((await call('PATCH', `/subadmin/warehouses/${ids.W1}`, { isDefault: true }, T.sub)).data.isDefault, true);
  // another sub-admin can't see it
  assert.equal((await call('GET', `/subadmin/warehouses/${ids.W1}`, undefined, T.other)).status, 404);
  assert.equal((await call('GET', `/subadmin/warehouses`, undefined, T.u)).err.code, 'WRONG_ROLE');
});

test('receive stock into a warehouse: receipt number, boxes → pcs, optional item cost update', async () => {
  const r = await call('POST', `/subadmin/warehouses/${ids.W1}/receive`, { supplier: 'Mega', reference: 'DR-77', updateItemCost: true, lines: [{ itemId: ids.A, boxes: 10, unitCostCents: 2100 }, { itemId: ids.B, pcs: 40 }] }, T.sub);
  assert.equal(r.status, 201); assert.match(r.data.number, /^RR-000001$/); assert.equal(r.data.totalPcs, 540);
  assert.equal(await whQty(ids.W1), 500); assert.equal(await whQty(ids.W1, ids.B), 40);
  assert.equal((await db.one(`SELECT cost_cents FROM items WHERE id=$1`, [ids.A]))!.cost_cents, 2100);
  assert.equal((await call('POST', `/subadmin/warehouses/${ids.W1}/receive`, { lines: [{ itemId: ids.B, boxes: 1 }] }, T.sub)).err.code, 'NOT_BOXED');
  assert.equal((await call('POST', `/subadmin/warehouses/${ids.W1}/receive`, { lines: [{ itemId: ids.A, pcs: 1 }] }, T.other)).status, 404);
  const list = await call('GET', '/subadmin/stock-receipts', undefined, T.sub);
  assert.equal(list.data.items.length, 1); assert.equal(list.data.items[0].warehouse.name, 'Main Warehouse');
  assert.equal((await call('GET', `/subadmin/stock-receipts/${r.data.id}`, undefined, T.sub)).data.lines.length, 2);
});

test('loading a van takes the stock out of the chosen warehouse; an empty warehouse refuses and nothing moves', async () => {
  const bad = await call('POST', '/subadmin/picklists', { userId: ids.user, warehouseId: ids.W2, lines: [{ itemId: ids.A, pcs: 10 }] }, T.sub);
  assert.equal(bad.status, 409); assert.equal(bad.err.code, 'WAREHOUSE_STOCK'); assert.match(bad.err.message, /Cebu Hub/);
  assert.equal(await vanQty(), 0);

  const p = await call('POST', '/subadmin/picklists', { userId: ids.user, lines: [{ itemId: ids.A, boxes: 2 }] }, T.sub); // default = W1
  assert.equal(p.status, 201); assert.equal(p.data.warehouse.id, ids.W1); assert.equal(p.data.warehouse.name, 'Main Warehouse');
  ids.PL = p.data.id;
  assert.equal(await whQty(ids.W1), 400); assert.equal(await vanQty(), 100);
  // the van's ledger says where it came from, the warehouse's ledger says which van it went to
  assert.equal((await db.one(`SELECT warehouse_id FROM stock_movements WHERE ref_id=$1`, [ids.PL]))!.warehouse_id, ids.W1);
  const m = await db.one(`SELECT * FROM warehouse_movements WHERE ref_id=$1`, [ids.PL]);
  assert.equal(m!.reason, 'LOAD_TO_VAN'); assert.equal(m!.van_user_id, ids.user); assert.equal(m!.delta_pcs, -100);
  // van stock card shows the warehouse
  const card = await call('GET', `/subadmin/users/${ids.user}/stock-card?itemId=${ids.A}`, undefined, T.sub);
  assert.equal(card.data.entries[0].warehouse.name, 'Main Warehouse');
  // more than the warehouse holds is refused whole
  assert.equal((await call('POST', '/subadmin/picklists', { userId: ids.user, lines: [{ itemId: ids.A, pcs: 401 }] }, T.sub)).err.code, 'WAREHOUSE_STOCK');
  assert.equal(await whQty(ids.W1), 400); assert.equal(await vanQty(), 100);
});

test('revising a loaded picklist moves only the difference between warehouse and van; its warehouse is then locked', async () => {
  await call('PATCH', `/subadmin/picklists/${ids.PL}`, { lines: [{ itemId: ids.A, boxes: 3 }] }, T.sub);
  assert.equal(await whQty(ids.W1), 350); assert.equal(await vanQty(), 150);
  await call('PATCH', `/subadmin/picklists/${ids.PL}`, { lines: [{ itemId: ids.A, boxes: 1 }] }, T.sub);
  assert.equal(await whQty(ids.W1), 450); assert.equal(await vanQty(), 50);
  assert.equal((await call('PATCH', `/subadmin/picklists/${ids.PL}`, { warehouseId: ids.W2 }, T.sub)).err.code, 'WAREHOUSE_LOCKED');
  // a draft can switch warehouse freely, and loads from the one chosen last
  const d = await call('POST', '/subadmin/picklists', { userId: ids.user, issue: false, lines: [{ itemId: ids.B, pcs: 5 }] }, T.sub);
  assert.equal(d.data.warehouse.id, ids.W1);
  assert.equal((await call('PATCH', `/subadmin/picklists/${d.data.id}`, { warehouseId: ids.W2 }, T.sub)).data.warehouse.id, ids.W2);
  assert.equal((await call('POST', `/subadmin/picklists/${d.data.id}/load`, {}, T.sub)).err.code, 'WAREHOUSE_STOCK'); // W2 has no rice
  assert.equal((await call('PATCH', `/subadmin/picklists/${d.data.id}`, { warehouseId: ids.W1 }, T.sub)).status, 200);
  assert.equal((await call('POST', `/subadmin/picklists/${d.data.id}/load`, {}, T.sub)).data.status, 'ISSUED');
  assert.equal(await whQty(ids.W1, ids.B), 35); assert.equal(await vanQty(ids.B), 5);
  // the list can be filtered by warehouse
  assert.equal((await call('GET', `/subadmin/picklists?warehouseId=${ids.W1}`, undefined, T.sub)).data.items.length, 2);
});

test('a RETURN picklist unloads the van into the chosen warehouse', async () => {
  const r = await call('POST', '/subadmin/picklists', { userId: ids.user, kind: 'RETURN', warehouseId: ids.W2, lines: [{ itemId: ids.A, pcs: 20 }] }, T.sub);
  assert.equal(r.status, 201); assert.equal(r.data.warehouse.id, ids.W2);
  assert.equal(await vanQty(), 30); assert.equal(await whQty(ids.W2), 20);
  assert.equal((await db.one(`SELECT reason FROM warehouse_movements WHERE ref_id=$1`, [r.data.id]))!.reason, 'UNLOAD_FROM_VAN');
  // can't return more than the van has; the warehouse is untouched
  assert.equal((await call('POST', '/subadmin/picklists', { userId: ids.user, kind: 'RETURN', warehouseId: ids.W2, lines: [{ itemId: ids.A, pcs: 31 }] }, T.sub)).err.code, 'INSUFFICIENT_STOCK');
  assert.equal(await whQty(ids.W2), 20);
});

test('transfer between warehouses and a physical count', async () => {
  assert.equal((await call('POST', '/subadmin/warehouse-transfers', { fromWarehouseId: ids.W1, toWarehouseId: ids.W1, lines: [{ itemId: ids.A, pcs: 1 }] }, T.sub)).status, 400);
  assert.equal((await call('POST', '/subadmin/warehouse-transfers', { fromWarehouseId: ids.W2, toWarehouseId: ids.W1, lines: [{ itemId: ids.A, pcs: 21 }] }, T.sub)).err.code, 'WAREHOUSE_STOCK');
  const t = await call('POST', '/subadmin/warehouse-transfers', { fromWarehouseId: ids.W1, toWarehouseId: ids.W2, note: 'restock Cebu', lines: [{ itemId: ids.A, boxes: 2 }] }, T.sub);
  assert.equal(t.status, 201); assert.match(t.data.number, /^TR-000001$/);
  assert.equal(await whQty(ids.W1), 350); assert.equal(await whQty(ids.W2), 120);

  const c = await call('POST', `/subadmin/warehouses/${ids.W2}/count`, { note: 'monthly', lines: [{ itemId: ids.A, countedPcs: 117 }] }, T.sub);
  assert.equal(c.status, 200); assert.match(c.data.number, /^WC-/); assert.equal(c.data.shortagePcs, 3);
  assert.equal(await whQty(ids.W2), 117);
  const st = await call('GET', `/subadmin/warehouses/${ids.W2}/stock`, undefined, T.sub);
  assert.equal(st.data.items.find((i: any) => i.itemId === ids.A).lastCountedPcs, 117);
});

test('reconciliation unloads RETURN lines into the warehouse the sub-admin picks', async () => {
  // sub-admin counts the van directly into Cebu Hub
  const r = await call('POST', '/subadmin/reconciliations', { userId: ids.user, warehouseId: ids.W2, lines: [{ itemId: ids.A, countedPcs: 30, action: 'RETURN' }, { itemId: ids.B, countedPcs: 5, action: 'KEEP' }] }, T.sub);
  assert.equal(r.status, 201); assert.equal(r.data.warehouse.id, ids.W2);
  assert.equal(await vanQty(), 0); assert.equal(await whQty(ids.W2), 147); assert.equal(await vanQty(ids.B), 5);

  // the salesman submits (no warehouse), the sub-admin picks one on approval
  const s = await call('POST', '/mobile/reconciliations', { lines: [{ itemId: ids.B, countedPcs: 4, action: 'RETURN' }] }, T.u);
  assert.equal(s.status, 201); assert.equal(s.data.warehouse, null);
  const ok = await call('POST', `/subadmin/reconciliations/${s.data.id}/confirm`, { warehouseId: ids.W1 }, T.sub);
  assert.equal(ok.data.status, 'COMPLETED'); assert.equal(ok.data.warehouse.name, 'Main Warehouse');
  assert.equal(await whQty(ids.W1, ids.B), 39); assert.equal(await vanQty(ids.B), 0);
});

test('ledger, overview and warehouse stock card all agree with the stock on hand', async () => {
  const mv = await call('GET', `/subadmin/warehouse-movements?vanUserId=${ids.user}&pageSize=200`, undefined, T.sub);
  const reasons = new Set(mv.data.items.map((m: any) => m.reason));
  assert.ok(reasons.has('LOAD_TO_VAN') && reasons.has('UNLOAD_FROM_VAN'));
  assert.ok(mv.data.items.every((m: any) => m.van.vanNumber === 'VAN-7'));

  const ov = await call('GET', '/subadmin/warehouses/overview', undefined, T.sub);
  const a = ov.data.items.find((i: any) => i.itemId === ids.A);
  assert.equal(a.byWarehouse[ids.W1], 350); assert.equal(a.byWarehouse[ids.W2], 147); assert.equal(a.onVansPcs, 0); assert.equal(a.totalPcs, 497);

  const card = await call('GET', `/subadmin/warehouses/${ids.W2}/stock-card?itemId=${ids.A}`, undefined, T.sub);
  assert.equal(card.data.closingPcs, 147); assert.equal(card.data.entries.at(-1).balancePcs, 147);

  // every warehouse's ledger adds up to its stock on hand
  const bad = await db.query(`SELECT wi.warehouse_id, wi.item_id FROM warehouse_inventory wi
    LEFT JOIN (SELECT warehouse_id, item_id, sum(delta_pcs) s FROM warehouse_movements GROUP BY 1,2) m USING (warehouse_id, item_id)
    WHERE wi.qty_pcs <> coalesce(m.s,0)`);
  assert.equal(bad.rows.length, 0);
});

test('stock card and stock on hand show the date and time, the warehouse and the van', async () => {
  const get = async (path: string, tok = T.sub) => (await call('GET', path, undefined, tok)).data;
  const iso = /^\d{4}-\d{2}-\d{2}T/;

  for (const d of [await get(`/subadmin/users/${ids.user}/stock-on-hand`), await get('/mobile/stock-on-hand', T.u)]) {
    assert.equal(d.van.vanNumber, 'VAN-7'); assert.equal(d.van.salesman, 'Ben'); assert.match(d.asOf, iso);
    const a = d.items.find((i: any) => i.itemId === ids.A);
    assert.match(a.lastMovementAt, iso); assert.equal(a.warehouse.name, 'Cebu Hub'); // last unload went to Cebu
  }

  const sum = await get(`/subadmin/users/${ids.user}/stock-card`);
  assert.equal(sum.van.vanNumber, 'VAN-7');
  const row = sum.items.find((i: any) => i.itemId === ids.A);
  assert.match(row.lastMovementAt, iso); assert.equal(row.warehouse.name, 'Cebu Hub');
  assert.equal((await get(`/mobile/stock-card?itemId=${ids.A}`, T.u)).van.vanNumber, 'VAN-7');

  const st = await get(`/subadmin/warehouses/${ids.W2}/stock`);
  const w = st.items.find((i: any) => i.itemId === ids.A);
  assert.match(st.asOf, iso); assert.match(w.lastMovementAt, iso); assert.equal(w.lastVan.vanNumber, 'VAN-7');

  const card = await get(`/subadmin/warehouses/${ids.W2}/stock-card`);
  const c = card.items.find((i: any) => i.itemId === ids.A);
  assert.match(c.lastMovementAt, iso); assert.equal(c.lastVan.vanNumber, 'VAN-7');
});

test('a warehouse with stock, or the default one, cannot be deactivated', async () => {
  assert.equal((await call('PATCH', `/subadmin/warehouses/${ids.W1}`, { isActive: false }, T.sub)).err.code, 'WAREHOUSE_DEFAULT');
  assert.equal((await call('PATCH', `/subadmin/warehouses/${ids.W2}`, { isActive: false }, T.sub)).err.code, 'WAREHOUSE_NOT_EMPTY');
  await call('POST', `/subadmin/warehouses/${ids.W2}/count`, { lines: [{ itemId: ids.A, countedPcs: 0 }] }, T.sub);
  assert.equal((await call('PATCH', `/subadmin/warehouses/${ids.W2}`, { isActive: false }, T.sub)).data.isActive, false);
  assert.equal((await call('POST', '/subadmin/picklists', { userId: ids.user, warehouseId: ids.W2, lines: [{ itemId: ids.A, pcs: 1 }] }, T.sub)).err.code, 'WAREHOUSE_INACTIVE');
});
