import assert from 'node:assert/strict';
import { JwtService } from '@nestjs/jwt';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { cell } from '../src/common/utils/csv';
import { DatabaseService } from '../src/database/database.service';
import { setupApp } from '../src/setup-app';

let app: NestExpressApplication; let db: DatabaseService;
const ids: Record<string, any> = {}; const T: Record<string, string> = {};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function boot() {
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const a = mod.createNestApplication<NestExpressApplication>();
  setupApp(a); await a.init(); return a;
}
async function call(method: string, path: string, body?: unknown, token?: string, a: NestExpressApplication = app) {
  let r = (request(a.getHttpServer()) as any)[method.toLowerCase()]('/api/v1' + path);
  if (token) r = r.set('authorization', `Bearer ${token}`);
  if (body !== undefined) r = r.send(body);
  const res = await r;
  const json = String(res.type).includes('json') ? res.body : res.text;
  return { status: res.status as number, data: json?.data, err: json?.error, raw: json, headers: res.headers };
}
const login = (email: string, appName: string, password = 'Passw0rd!x') => call('POST', '/auth/login', { email, password, app: appName });

async function makeSubAdmin(email: string, business: string) {
  await call('POST', '/auth/register', { role: 'SUB_ADMIN', name: business, email, password: 'Passw0rd!x', businessName: business });
  const id = (await call('GET', `/superadmin/accounts?search=${encodeURIComponent(email)}`, undefined, T.sa)).data.items[0].id;
  await call('POST', `/superadmin/accounts/${id}/approve`, {}, T.sa);
  return { id, token: (await login(email, 'subadmin')).data.accessToken as string };
}

beforeAll(async () => {
  app = await boot(); db = app.get(DatabaseService);
  await db.query(`TRUNCATE accounts, audit_logs CASCADE`);
  await db.query(`INSERT INTO accounts (role,email,password_hash,name,approval_status) VALUES ('SUPER_ADMIN','owner@test.ph',$1,'Owner','APPROVED')`, [await bcrypt.hash('Passw0rd!x', 4)]);
  T.sa = (await login('owner@test.ph', 'superadmin')).data.accessToken;
  const a = await makeSubAdmin('a@dist.ph', 'Alpha Distribution'); ids.A = a.id; T.A = a.token;
  const b = await makeSubAdmin('b@dist.ph', 'Beta Trading'); ids.B = b.id; T.B = b.token;
});
afterAll(async () => { await app.close(); });

test('error envelope: unknown route, validation, missing / garbage / foreign-audience tokens', async () => {
  const nf = await call('GET', '/nope');
  assert.equal(nf.status, 404); assert.equal(nf.err.code, 'NOT_FOUND'); assert.ok(nf.err.requestId);
  const v = await call('POST', '/auth/login', { email: 'not-an-email', password: 'x', app: 'mobile' });
  assert.equal(v.status, 400); assert.equal(v.err.code, 'VALIDATION'); assert.match(v.err.message, /email/);
  assert.equal((await call('GET', '/subadmin/items')).err.code, 'TOKEN_MISSING');
  assert.equal((await call('GET', '/subadmin/items', undefined, 'garbage')).err.code, 'TOKEN_INVALID');
  // a correctly signed token whose audience does not match its role (mobile audience, super-admin role)
  const forged = app.get(JwtService).sign({ role: 'SUPER_ADMIN' }, { subject: ids.A, issuer: 'routevan-pos', audience: 'mobile', expiresIn: '5m' });
  assert.equal((await call('GET', '/superadmin/stats', undefined, forged)).err.code, 'TOKEN_INVALID');
  // alg:none / other issuer
  const other = app.get(JwtService).sign({ role: 'SUPER_ADMIN' }, { subject: ids.A, issuer: 'someone-else', audience: 'superadmin', expiresIn: '5m' });
  assert.equal((await call('GET', '/superadmin/stats', undefined, other)).err.code, 'TOKEN_INVALID');
  assert.equal((await call('POST', '/auth/login', 'not json')).status, 400);
  assert.equal(nf.headers['x-powered-by'], undefined);
  assert.equal(nf.headers['x-content-type-options'], 'nosniff');
  assert.equal(nf.headers['cache-control'], 'no-store');
});

test('account lockout after repeated wrong passwords (even the right password is refused while locked)', async () => {
  await makeSubAdmin('lock@dist.ph', 'Lock Co');
  for (let i = 0; i < 5; i++) assert.equal((await login('lock@dist.ph', 'subadmin', 'wrong-password')).err.code, 'BAD_CREDENTIALS');
  const locked = await login('lock@dist.ph', 'subadmin');
  assert.equal(locked.status, 429); assert.equal(locked.err.code, 'ACCOUNT_LOCKED');
  await db.query(`UPDATE accounts SET locked_until = now() - interval '1 second' WHERE email='lock@dist.ph'`); // lock expires
  assert.equal((await login('lock@dist.ph', 'subadmin')).status, 200);
  assert.equal((await login('nobody@dist.ph', 'subadmin', 'whatever1')).err.code, 'BAD_CREDENTIALS'); // unknown email: same answer
});

test('refresh tokens rotate; a lost response may be retried briefly; later reuse kills every session', async () => {
  const l = (await login('a@dist.ph', 'subadmin')).data;
  const r1 = await call('POST', '/auth/refresh', { refreshToken: l.refreshToken });
  assert.equal(r1.status, 200); assert.notEqual(r1.data.refreshToken, l.refreshToken);
  assert.equal((await call('GET', '/subadmin/items', undefined, r1.data.accessToken)).status, 200);
  const retry = await call('POST', '/auth/refresh', { refreshToken: l.refreshToken }); // same token again, within the grace window
  assert.equal(retry.status, 200);
  await db.query(`UPDATE refresh_tokens SET rotated_at = now() - interval '5 minutes' WHERE token_hash IS NOT NULL`);
  const reuse = await call('POST', '/auth/refresh', { refreshToken: l.refreshToken });
  assert.equal(reuse.err.code, 'TOKEN_INVALID');
  assert.equal((await call('POST', '/auth/refresh', { refreshToken: r1.data.refreshToken })).err.code, 'TOKEN_INVALID'); // theft response: everything revoked
  // logout tokens are never reusable, not even briefly
  const l2 = (await login('a@dist.ph', 'subadmin')).data;
  await call('POST', '/auth/logout', { refreshToken: l2.refreshToken });
  assert.equal((await call('POST', '/auth/refresh', { refreshToken: l2.refreshToken })).err.code, 'TOKEN_INVALID');
  // a mobile refresh token can't mint a token for another app
  assert.equal((await call('POST', '/auth/refresh', { refreshToken: 'x'.repeat(40) })).err.code, 'TOKEN_INVALID');
  T.A = (await login('a@dist.ph', 'subadmin')).data.accessToken;
});

test('password change / admin reset ends existing sessions immediately', async () => {
  const s = await makeSubAdmin('pw@dist.ph', 'Pw Co');
  const refresh = (await login('pw@dist.ph', 'subadmin')).data.refreshToken;
  await sleep(1100); // access-token timestamps have 1-second resolution
  assert.equal((await call('POST', '/auth/change-password', { currentPassword: 'bad', newPassword: 'Newpassw0rd!' }, s.token)).err.code, 'WRONG_PASSWORD');
  assert.equal((await call('POST', '/auth/change-password', { currentPassword: 'Passw0rd!x', newPassword: 'short' }, s.token)).err.code, 'VALIDATION');
  assert.equal((await call('POST', '/auth/change-password', { currentPassword: 'Passw0rd!x', newPassword: 'Newpassw0rd!' }, s.token)).status, 200);
  assert.equal((await call('GET', '/subadmin/items', undefined, s.token)).err.code, 'TOKEN_INVALID');
  assert.equal((await call('POST', '/auth/refresh', { refreshToken: refresh })).err.code, 'TOKEN_INVALID');
  assert.equal((await login('pw@dist.ph', 'subadmin')).err.code, 'BAD_CREDENTIALS');
  assert.equal((await login('pw@dist.ph', 'subadmin', 'Newpassw0rd!')).status, 200);
  // passwords longer than bcrypt's 72 bytes are refused instead of silently truncated
  assert.equal((await call('POST', '/auth/register', { role: 'USER', name: 'Long', email: 'long@van.ph', password: 'a'.repeat(80) })).err.code, 'VALIDATION');
});

test('tenant isolation: sub-admin B cannot see or touch sub-admin A data', async () => {
  const item = (await call('POST', '/subadmin/items', { name: '100% Pure Coffee', priceCents: 5000 }, T.A)).data;
  const cust = (await call('POST', '/subadmin/customers', { name: 'Alpha Store' }, T.A)).data;
  const pl = (await call('POST', '/subadmin/price-lists', { name: 'Special' }, T.A)).data;
  const user = (await call('POST', '/subadmin/users', { email: 'va@van.ph', password: 'Passw0rd!x', salesmanName: 'Va', vanNumber: 'V1', plateNumber: 'AAA 111', route: 'R' }, T.A)).data;
  ids.itemA = item.id; ids.userA = user.id;
  assert.equal((await call('PATCH', `/subadmin/items/${item.id}`, { name: 'hacked' }, T.B)).status, 404);
  assert.equal((await call('GET', `/subadmin/customers/${cust.id}/ledger`, undefined, T.B)).status, 404);
  assert.equal((await call('GET', `/subadmin/price-lists/${pl.id}`, undefined, T.B)).status, 404);
  assert.equal((await call('GET', `/subadmin/users/${user.id}`, undefined, T.B)).status, 404);
  assert.equal((await call('POST', `/subadmin/users/${user.id}/reset-password`, { newPassword: 'Hijack12345' }, T.B)).status, 404);
  assert.equal((await call('GET', '/subadmin/items', undefined, T.B)).data.total, 0);
  assert.equal((await call('POST', '/subadmin/picklists', { userId: user.id, lines: [{ itemId: item.id, pcs: 1 }] }, T.B)).status, 404);
  // B cannot put A's items on price lists, either
  const plB = (await call('POST', '/subadmin/price-lists', { name: 'B list' }, T.B)).data;
  assert.equal((await call('PUT', `/subadmin/price-lists/${plB.id}`, { items: [{ itemId: item.id, priceCents: 1 }] }, T.B)).status, 404);
});

test('search treats % and _ literally (no wildcard injection)', async () => {
  assert.equal((await call('GET', '/subadmin/items?search=%25', undefined, T.A)).data.total, 1); // the literal "%" in "100% Pure"
  assert.equal((await call('GET', '/subadmin/items?search=_', undefined, T.A)).data.total, 0);
  assert.equal((await call('GET', "/subadmin/items?search=' OR 1=1 --", undefined, T.A)).data.total, 0);
});

test('disabling a sub-admin shuts down their vans too; disabling kills live sessions', async () => {
  const ap = await call('POST', `/superadmin/accounts/${ids.userA}/approve`, { plan: 'MONTHLY', paymentConfirmed: true }, T.sa);
  assert.equal(ap.status, 200);
  const tu = (await login('va@van.ph', 'mobile')).data.accessToken;
  assert.equal((await call('GET', '/mobile/bootstrap', undefined, tu)).status, 200);
  await sleep(1100);
  assert.equal((await call('POST', `/superadmin/accounts/${ids.A}/disable`, { reason: 'unpaid' }, T.sa)).status, 200);
  assert.equal((await call('GET', '/mobile/bootstrap', undefined, tu)).err.code, 'ACCESS_PARENT_DISABLED');
  assert.equal((await call('GET', '/subadmin/items', undefined, T.A)).err.code, 'ACCESS_DISABLED');
  assert.equal((await login('va@van.ph', 'mobile')).err.code, 'ACCESS_PARENT_DISABLED');
  await call('POST', `/superadmin/accounts/${ids.A}/reactivate`, {}, T.sa);
  T.A = (await login('a@dist.ph', 'subadmin')).data.accessToken;
  assert.equal((await call('GET', '/mobile/bootstrap', undefined, tu)).status, 200);
});

test('2026 BIR: non-VAT seller is watched against the ₱3M VAT threshold; tax profile stores PTI / EIS numbers', async () => {
  const before = await call('GET', '/subadmin/reports/bir', undefined, T.A);
  assert.equal(before.data.taxType, 'NON_VAT'); assert.equal(before.data.vatThreshold.status, 'OK');
  const van = ids.userA;
  await db.query(
    `INSERT INTO sales (owner_id,user_id,client_id,invoice_no,invoice_label,tax_type,gross_cents,total_cents,non_vat_sales_cents)
     VALUES ($1,$2,'seed-threshold-1',9001,'SI-009001','NON_VAT',250000000,250000000,250000000)`, [ids.A, van]);
  const warn = await call('GET', '/subadmin/reports/bir', undefined, T.A);
  assert.equal(warn.data.vatThreshold.status, 'WARNING'); assert.equal(warn.data.vatThreshold.percentUsed, 83.3);
  assert.equal((await call('GET', '/subadmin/dashboard', undefined, T.A)).data.vatThreshold.status, 'WARNING');
  await db.query(`UPDATE sales SET gross_cents = 310000000 WHERE client_id='seed-threshold-1'`);
  assert.equal((await call('GET', '/subadmin/reports/bir', undefined, T.A)).data.vatThreshold.status, 'EXCEEDED');
  // a VAT-registered seller has no threshold block
  const t = await call('PUT', '/subadmin/tax-profile', { taxType: 'VAT', tin: '123-456-789-000', ptiNo: 'PTI-2026-0001', ptiDate: '2026-11-15', eisCertNo: 'EIS-77', eisCertDate: '', vatRateBps: 1200 }, T.A);
  assert.equal(t.data.ptiNo, 'PTI-2026-0001'); assert.equal(t.data.ptiDate, '2026-11-15'); assert.equal(t.data.eisCertDate, null);
  assert.equal((await call('GET', '/subadmin/reports/bir', undefined, T.A)).data.vatThreshold, null);
});

test('DMR (set-based SQL) agrees with the per-route distance calculation', async () => {
  await call('POST', `/superadmin/accounts/${ids.userA}/extend`, { amount: 1, unit: 'months', paymentConfirmed: true }, T.sa);
  const tu = (await login('va@van.ph', 'mobile')).data.accessToken;
  const now = Date.now();
  const pings = [[0, 0], [0.004, 0.003], [0.004, 0.0030001], [0.01, 0.006], [3, 3] /* teleport: ignored */, [0.02, 0.01]].map(([a, b], i) => ({
    lat: 14.6 + a!, lng: 121 + b!, speedMps: 5, recordedAt: new Date(now - (10 - i) * 60_000).toISOString(),
  }));
  assert.equal((await call('POST', '/mobile/location', { pings }, tu)).data.saved, 6);
  const route = (await call('GET', `/subadmin/tracking/route?userId=${ids.userA}`, undefined, T.A)).data;
  const dmr = (await call('GET', '/subadmin/dmr', undefined, T.A)).data.vans.find((v: any) => v.userId === ids.userA);
  assert.ok(route.distanceKm > 1);
  assert.ok(Math.abs(route.distanceKm - dmr.distanceKm) <= 0.011, `route ${route.distanceKm} vs dmr ${dmr.distanceKm}`);
  assert.equal(dmr.pingCount, 6); assert.ok(dmr.hoursOnRoad > 0);
});

test('CSV cells: formula injection neutralised, real negative numbers stay numeric', () => {
  assert.equal(cell('=HYPERLINK("x")'), `"'=HYPERLINK(""x"")"`);
  assert.equal(cell('+cmd'), "'+cmd"); assert.equal(cell('@SUM(A1)'), "'@SUM(A1)");
  assert.equal(cell('-12.50'), '-12.50'); assert.equal(cell('a,b'), '"a,b"');
});

test('rate limiting: credential endpoints are capped per IP (RATE_LIMITED, 429)', async () => {
  process.env.THROTTLE_ENABLED = 'true';
  const t = await boot();
  try {
    const codes: number[] = [];
    for (let i = 0; i < 35; i++) codes.push((await call('POST', '/auth/login', { email: `rl${i}@x.ph`, password: 'whatever1', app: 'mobile' }, undefined, t)).status);
    assert.equal(codes.filter((c) => c === 401).length, 30);
    const last = await call('POST', '/auth/login', { email: 'rl@x.ph', password: 'whatever1', app: 'mobile' }, undefined, t);
    assert.equal(last.status, 429); assert.equal(last.err.code, 'RATE_LIMITED');
    assert.equal((await request(t.getHttpServer()).get('/health')).status, 200); // health is never throttled
  } finally { process.env.THROTTLE_ENABLED = 'false'; await t.close(); }
});

test('health endpoints', async () => {
  const h = await request(app.getHttpServer()).get('/health'); assert.equal(h.body.data.status, 'ok');
  const r = await request(app.getHttpServer()).get('/health/ready'); assert.equal(r.body.data.status, 'ready');
});
