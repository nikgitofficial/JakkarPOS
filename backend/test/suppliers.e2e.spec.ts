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

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = mod.createNestApplication<NestExpressApplication>();
  setupApp(app);
  await app.init();
  db = app.get(DatabaseService);
  await db.query(`TRUNCATE accounts, audit_logs CASCADE`);
  const hash = await bcrypt.hash('Passw0rd!x', 4);
  for (const email of ['sub@sup.ph', 'other@sup.ph']) {
    await db.query(`INSERT INTO accounts (role,email,password_hash,name,approval_status,plan,subscription_ends_at) VALUES ('SUB_ADMIN',$1,$2,$1,'APPROVED','YEARLY',now()+interval '1 year')`, [email, hash]);
  }
  T.sub = await token('sub@sup.ph', 'subadmin'); T.other = await token('other@sup.ph', 'subadmin');
  ids.A = (await call('POST', '/subadmin/items', { name: 'Sardines', pcsPerBox: 50, priceCents: 2500 }, T.sub)).data.id;
  ids.W = (await call('GET', '/subadmin/warehouses', undefined, T.sub)).data.items[0].id;
});
afterAll(async () => { await app.close(); });

const receive = (body: object) => call('POST', `/subadmin/warehouses/${ids.W}/receive`, { ...body, lines: [{ itemId: ids.A, pcs: 5 }] }, T.sub);

test('suppliers: add, edit, clear a field, unique name, private to the sub-admin', async () => {
  const r = await call('POST', '/subadmin/suppliers', { name: 'Mega Global', phone: '0917', email: '' }, T.sub);
  assert.equal(r.status, 201); assert.equal(r.data.isActive, true); assert.equal(r.data.email, null);
  ids.S = r.data.id;
  assert.equal((await call('POST', '/subadmin/suppliers', { name: 'mega global' }, T.sub)).err.code, 'DUPLICATE');
  const p = await call('PATCH', `/subadmin/suppliers/${ids.S}`, { contactPerson: 'Ana', phone: '' }, T.sub);
  assert.equal(p.data.contactPerson, 'Ana'); assert.equal(p.data.phone, null); assert.equal(p.data.name, 'Mega Global');
  assert.equal((await call('GET', '/subadmin/suppliers', undefined, T.other)).data.items.length, 0);
  assert.equal((await call('PATCH', `/subadmin/suppliers/${ids.S}`, { name: 'Hijack' }, T.other)).status, 404);
});

test('receiving links the delivery to the supplier, by id or by matching name', async () => {
  const a = await receive({ supplierId: ids.S });
  assert.equal(a.status, 201); assert.equal(a.data.supplier, 'Mega Global');
  assert.equal((await receive({ supplier: 'MEGA GLOBAL' })).data.supplier, 'Mega Global');
  assert.equal((await receive({ supplier: 'Walk-in seller' })).data.supplier, 'Walk-in seller');
  assert.equal((await receive({})).data.supplier, null);
  const l = (await call('GET', '/subadmin/suppliers', undefined, T.sub)).data.items;
  assert.equal(l[0].receiptCount, 2); assert.ok(l[0].lastReceivedAt);
  const foreign = (await call('POST', '/subadmin/suppliers', { name: 'Theirs' }, T.other)).data.id;
  assert.equal((await receive({ supplierId: foreign })).status, 404);
});

test('deactivated suppliers drop out of the active list but stay on record', async () => {
  assert.equal((await call('PATCH', `/subadmin/suppliers/${ids.S}`, { isActive: false }, T.sub)).data.isActive, false);
  assert.equal((await call('GET', '/subadmin/suppliers?active=true', undefined, T.sub)).data.items.length, 0);
  assert.equal((await call('GET', '/subadmin/suppliers?active=all', undefined, T.sub)).data.items.length, 1);
});
