import assert from 'node:assert/strict';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcrypt';
import { AuditModule } from '../src/audit/audit.module';
import { AppError } from '../src/common/errors';
import type { Actor } from '../src/common/types';
import { ConfigModule } from '../src/config/config.module';
import { DatabaseModule } from '../src/database/database.module';
import { DatabaseService } from '../src/database/database.service';
import { InventoryModule } from '../src/inventory/inventory.module';
import { InventoryService } from '../src/inventory/inventory.service';
import { StockOnHandService } from '../src/stockonhand/stockonhand.service';
import { runMigrations } from '../src/database/migrator';

let db: DatabaseService; let svc: StockOnHandService; let inv: InventoryService;
const ids: Record<string, string> = {};
const act = (id: string, role: string): Actor => ({ id, email: `${role}@t.ph`, role, ip: null });
const qty = async (item: string) => (await db.one(`SELECT qty_pcs FROM van_inventory WHERE user_id=$1 AND item_id=$2`, [ids.van, item]))?.qty_pcs ?? 0;
const code = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return (e as AppError).code ?? (e as Error).message; } };

beforeAll(async () => {
  const mod = await Test.createTestingModule({ imports: [ConfigModule, DatabaseModule, AuditModule, InventoryModule], providers: [StockOnHandService] }).compile();
  await mod.init();
  db = mod.get(DatabaseService); svc = mod.get(StockOnHandService); inv = mod.get(InventoryService);
  await runMigrations(db.pool);
  await db.query(`TRUNCATE accounts, audit_logs CASCADE`);
  const h = await bcrypt.hash('x', 4);
  ids.sub = (await db.one(`INSERT INTO accounts (role,email,password_hash,name,approval_status) VALUES ('SUB_ADMIN','sub@t.ph',$1,'Sub','APPROVED') RETURNING id`, [h]))!.id;
  ids.other = (await db.one(`INSERT INTO accounts (role,email,password_hash,name,approval_status) VALUES ('SUB_ADMIN','other@t.ph',$1,'Other','APPROVED') RETURNING id`, [h]))!.id;
  ids.van = (await db.one(`INSERT INTO accounts (role,email,password_hash,name,parent_id,approval_status) VALUES ('USER','van@t.ph',$1,'Juan',$2,'APPROVED') RETURNING id`, [h, ids.sub]))!.id;
  await db.query(`INSERT INTO van_profiles (account_id,van_number,salesman_name) VALUES ($1,'VAN-01','Juan')`, [ids.van]);
  ids.A = (await db.one(`INSERT INTO items (owner_id,name,pcs_per_box,price_cents) VALUES ($1,'Pancit Canton',24,1000) RETURNING id`, [ids.sub]))!.id;
  ids.B = (await db.one(`INSERT INTO items (owner_id,name,pcs_per_box,price_cents) VALUES ($1,'Coke 1.5L',12,7500) RETURNING id`, [ids.sub]))!.id;
  ids.X = (await db.one(`INSERT INTO items (owner_id,name,pcs_per_box,price_cents) VALUES ($1,'Foreign item',1,100) RETURNING id`, [ids.other]))!.id;
  await db.tx(async (c) => { await inv.moveStock(c, { userId: ids.van, itemId: ids.A, deltaPcs: 50, reason: 'PICKLIST' }); await inv.moveStock(c, { userId: ids.van, itemId: ids.B, deltaPcs: 30, reason: 'PICKLIST' }); });
});
afterAll(async () => { await db.pool.end(); });

test('a physical count becomes the stock on hand; the difference is booked as an adjustment', async () => {
  const r = await svc.record(act(ids.van, 'USER'), ids.sub, ids.van, 'USER', { note: 'morning', lines: [{ itemId: ids.A, countedPcs: 47 }, { itemId: ids.B, countedPcs: 30 }] });
  assert.match(r.number, /^SC-\d{6}$/);
  assert.equal(await qty(ids.A), 47); assert.equal(await qty(ids.B), 30);
  assert.equal(r.shortagePcs, 3); assert.equal(r.overagePcs, 0); assert.equal(r.shortageCents, 3000);
  const a = r.lines!.find((l) => l.itemId === ids.A)!; assert.deepEqual([a.systemPcs, a.countedPcs, a.variancePcs], [50, 47, -3]);
  const mv = await db.one(`SELECT delta_pcs, reason, note FROM stock_movements WHERE user_id=$1 AND item_id=$2 AND reason='ADJUSTMENT'`, [ids.van, ids.A]);
  assert.equal(mv!.delta_pcs, -3); assert.match(mv!.note, /shortage/);
  // item B matched: no movement
  assert.equal((await db.one(`SELECT count(*)::int n FROM stock_movements WHERE item_id=$1 AND reason='ADJUSTMENT'`, [ids.B]))!.n, 0);
});

test('stock on hand shows the last count and what moved since', async () => {
  const before = await svc.onHand(ids.van);
  const a0 = before.items.find((i) => i.itemId === ids.A)!;
  assert.equal(a0.qtyPcs, 47); assert.equal(a0.lastCountedPcs, 47); assert.equal(a0.movementSinceCountPcs, 0); assert.equal(a0.boxes, 1); assert.equal(a0.loosePcs, 23);
  assert.ok(before.lastCountedAt);
  await new Promise((r) => setTimeout(r, 20));
  await db.tx((c) => inv.moveStock(c, { userId: ids.van, itemId: ids.A, deltaPcs: -5, reason: 'SALE' }));
  const a1 = (await svc.onHand(ids.van)).items.find((i) => i.itemId === ids.A)!;
  assert.equal(a1.qtyPcs, 42); assert.equal(a1.lastCountedPcs, 47); assert.equal(a1.movementSinceCountPcs, -5);
});

test('overage: counting more than the system adds stock; a new item can be counted in', async () => {
  const r = await svc.record(act(ids.sub, 'SUB_ADMIN'), ids.sub, ids.van, 'SUB_ADMIN', { lines: [{ itemId: ids.A, countedPcs: 45 }] });
  assert.equal(r.overagePcs, 3); assert.equal(r.shortagePcs, 0); assert.equal(r.countedByRole, 'SUB_ADMIN');
  assert.equal(await qty(ids.A), 45);
  const last = (await svc.onHand(ids.van)).items.find((i) => i.itemId === ids.A)!; assert.equal(last.movementSinceCountPcs, 0);
  // item never on the van: counting 4 found pcs creates the stock
  const c = await db.one(`INSERT INTO items (owner_id,name,pcs_per_box,price_cents) VALUES ($1,'Found item',1,500) RETURNING id`, [ids.sub]);
  const r2 = await svc.record(act(ids.van, 'USER'), ids.sub, ids.van, 'USER', { lines: [{ itemId: c!.id, countedPcs: 4 }] });
  assert.equal(r2.overagePcs, 4); assert.equal((await db.one(`SELECT qty_pcs FROM van_inventory WHERE user_id=$1 AND item_id=$2`, [ids.van, c!.id]))!.qty_pcs, 4);
  // counting 0 sets stock to zero
  await svc.record(act(ids.van, 'USER'), ids.sub, ids.van, 'USER', { lines: [{ itemId: c!.id, countedPcs: 0 }] });
  assert.equal((await db.one(`SELECT qty_pcs FROM van_inventory WHERE user_id=$1 AND item_id=$2`, [ids.van, c!.id]))!.qty_pcs, 0);
});

test('the stock ledger still adds up: opening + in - out = closing, and counts are listed', async () => {
  const sum = (await db.one(`SELECT sum(delta_pcs)::int n FROM stock_movements WHERE user_id=$1 AND item_id=$2`, [ids.van, ids.A]))!.n;
  assert.equal(sum, await qty(ids.A));
  const list = await svc.list(ids.sub, { from: '2000-01-01', to: '2099-12-31', page: 1, pageSize: 25 } as any);
  assert.equal(list.total, 4); assert.equal(list.items[0].lines, undefined);
  const mine = await svc.listForUser(ids.van); assert.equal(mine.items.length, 4);
  const one = await svc.getForUser(ids.van, mine.items[mine.items.length - 1].id); assert.equal(one.lines!.length, 2);
  assert.equal(await code(svc.get(ids.other, one.id)), 'NOT_FOUND'); // another sub-admin cannot read it
});

test('validation: duplicate item, foreign item, foreign van; nothing changes on failure', async () => {
  const before = await qty(ids.A);
  assert.equal(await code(svc.record(act(ids.van, 'USER'), ids.sub, ids.van, 'USER', { lines: [{ itemId: ids.A, countedPcs: 1 }, { itemId: ids.A, countedPcs: 2 }] })), 'DUPLICATE_ITEM');
  assert.equal(await code(svc.record(act(ids.van, 'USER'), ids.sub, ids.van, 'USER', { lines: [{ itemId: ids.A, countedPcs: 1 }, { itemId: ids.X, countedPcs: 2 }] })), 'NOT_FOUND');
  assert.equal(await code(svc.record(act(ids.other, 'SUB_ADMIN'), ids.other, ids.van, 'SUB_ADMIN', { lines: [{ itemId: ids.X, countedPcs: 1 }] })), 'NOT_FOUND');
  assert.equal(await code(svc.onHandForOwner(ids.other, ids.van)), 'NOT_FOUND');
  assert.equal(await qty(ids.A), before);
  assert.equal((await db.one(`SELECT count(*)::int n FROM stock_counts`))!.n, 4);
  assert.ok((await db.one(`SELECT 1 FROM audit_logs WHERE action='STOCK_COUNTED'`)));
});
