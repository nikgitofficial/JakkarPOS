import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { badRequest, conflict, notFound } from '../common/errors';
import { clearable, likeTerm, offsetOf, optStr, pageOut, pageQuery, type PageQuery } from '../common/utils/schemas';
import { insertMany } from '../common/utils/sql';
import { DatabaseService, one } from '../database/database.service';

export const itemBody = z.object({
  name: z.string().trim().min(1).max(160), sku: optStr(60), barcode: optStr(60), category: optStr(60),
  unit: z.string().trim().min(1).max(20).default('pc'),
  pcsPerBox: z.number().int().min(1).max(100_000).default(1),
  priceCents: z.number().int().min(0).max(100_000_000),
  boxPriceCents: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
  costCents: z.number().int().min(0).default(0),
  vatCategory: z.enum(['VATABLE', 'VAT_EXEMPT', 'ZERO_RATED']).default('VATABLE'),
  lowStockThreshold: z.number().int().min(0).default(0),
  isActive: z.boolean().optional(),
});
export const itemPatch = itemBody.partial().extend({ sku: clearable(60), barcode: clearable(60), category: clearable(60) });
export const itemBulk = z.object({ items: z.array(itemBody).min(1).max(500) });
export const itemListQuery = pageQuery.extend({ search: z.string().trim().max(80).optional(), active: z.enum(['true', 'false', 'all']).default('true') });
export const priceListCreate = z.object({ name: z.string().trim().min(2).max(80) });
export const priceListPut = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  items: z.array(z.object({ itemId: z.string().uuid(), priceCents: z.number().int().min(0).nullable(), boxPriceCents: z.number().int().min(0).nullable().optional() })).max(2000),
});

export const itemOut = (i: any) => ({
  id: i.id, name: i.name, sku: i.sku, barcode: i.barcode, category: i.category, unit: i.unit, pcsPerBox: i.pcs_per_box,
  priceCents: i.price_cents, boxPriceCents: i.box_price_cents, effectiveBoxPriceCents: i.box_price_cents ?? i.price_cents * i.pcs_per_box,
  costCents: i.cost_cents, vatCategory: i.vat_category, lowStockThreshold: i.low_stock_threshold, isActive: i.is_active,
});
const ITEM_COLS = ['owner_id', 'name', 'sku', 'barcode', 'category', 'unit', 'pcs_per_box', 'price_cents', 'box_price_cents', 'cost_cents', 'vat_category', 'low_stock_threshold'];
const itemRow = (o: string, b: z.infer<typeof itemBody>) => [o, b.name, b.sku ?? null, b.barcode ?? null, b.category ?? null, b.unit, b.pcsPerBox, b.priceCents, b.boxPriceCents ?? null, b.costCents, b.vatCategory, b.lowStockThreshold];

/** Item catalog (box / pcs) and price lists of one sub-admin. */
@Injectable()
export class CatalogService {
  constructor(private readonly db: DatabaseService) {}

  async listItems(o: string, f: z.infer<typeof itemListQuery>) {
    const p: unknown[] = [o];
    const w = ['owner_id=$1'];
    if (f.active !== 'all') w.push(f.active === 'true' ? 'is_active' : 'NOT is_active');
    if (f.search) { p.push(likeTerm(f.search)); w.push(`(name ILIKE $${p.length} OR sku ILIKE $${p.length} OR barcode ILIKE $${p.length} OR category ILIKE $${p.length})`); }
    const where = w.join(' AND ');
    const [total, { rows }] = await Promise.all([
      this.db.one(`SELECT count(*)::int n FROM items WHERE ${where}`, p),
      this.db.query(`SELECT * FROM items WHERE ${where} ORDER BY name, id LIMIT ${f.pageSize} OFFSET ${offsetOf(f as PageQuery)}`, p),
    ]);
    return { items: rows.map(itemOut), ...pageOut(total!.n, f) };
  }

  async createItem(o: string, b: z.infer<typeof itemBody>) {
    const r = await this.db.one(`INSERT INTO items (${ITEM_COLS.join(',')}) VALUES (${ITEM_COLS.map((_, i) => `$${i + 1}`).join(',')}) RETURNING *`, itemRow(o, b));
    return itemOut(r);
  }

  /** All-or-nothing, one round trip. */
  async bulkItems(o: string, items: z.infer<typeof itemBody>[]) {
    const created = await this.db.tx((c) => insertMany(c, 'items', ITEM_COLS, items.map((b) => itemRow(o, b))));
    return { created };
  }

  async patchItem(o: string, id: string, b: Record<string, unknown>) {
    const map: Record<string, string> = { name: 'name', sku: 'sku', barcode: 'barcode', category: 'category', unit: 'unit', pcsPerBox: 'pcs_per_box', priceCents: 'price_cents', boxPriceCents: 'box_price_cents', costCents: 'cost_cents', vatCategory: 'vat_category', lowStockThreshold: 'low_stock_threshold', isActive: 'is_active' };
    const p: unknown[] = [id, o];
    const sets: string[] = [];
    for (const [k, c] of Object.entries(map)) if (b[k] !== undefined) { p.push(b[k]); sets.push(`${c}=$${p.length}`); }
    if (!sets.length) throw badRequest('Nothing to update');
    const i = await this.db.one(`UPDATE items SET ${sets.join(',')}, updated_at=now() WHERE id=$1 AND owner_id=$2 RETURNING *`, p);
    if (!i) throw notFound('Item');
    return itemOut(i);
  }

  /** Soft delete: items with history must stay for BIR records. */
  async deactivateItem(o: string, id: string) {
    if (!(await this.db.one(`UPDATE items SET is_active=false, updated_at=now() WHERE id=$1 AND owner_id=$2 RETURNING id`, [id, o]))) throw notFound('Item');
    return { deactivated: true };
  }

  async listPriceLists(o: string) {
    const { rows } = await this.db.query(
      `SELECT pl.*, (SELECT count(*)::int FROM price_list_items WHERE price_list_id=pl.id) AS item_count,
              (SELECT count(*)::int FROM van_profiles WHERE price_list_id=pl.id) AS van_count
         FROM price_lists pl WHERE pl.owner_id=$1 ORDER BY pl.is_default DESC, pl.name`, [o]);
    return rows.map((r) => ({ id: r.id, name: r.name, isDefault: r.is_default, itemCount: r.item_count, vanCount: r.van_count }));
  }

  async createPriceList(o: string, name: string) {
    const r = await this.db.one(`INSERT INTO price_lists (owner_id,name) VALUES ($1,$2) RETURNING *`, [o, name]);
    return { id: r!.id, name: r!.name, isDefault: r!.is_default };
  }

  async getPriceList(o: string, id: string) {
    const pl = await this.db.one(`SELECT * FROM price_lists WHERE id=$1 AND owner_id=$2`, [id, o]);
    if (!pl) throw notFound('Price list');
    const { rows } = await this.db.query(
      `SELECT i.id, i.name, i.pcs_per_box, i.price_cents, i.box_price_cents, pli.price_cents AS pl_price, pli.box_price_cents AS pl_box
         FROM items i LEFT JOIN price_list_items pli ON pli.item_id=i.id AND pli.price_list_id=$1
        WHERE i.owner_id=$2 AND i.is_active ORDER BY i.name`, [pl.id, o]);
    return {
      id: pl.id, name: pl.name, isDefault: pl.is_default,
      items: rows.map((r) => ({ itemId: r.id, name: r.name, pcsPerBox: r.pcs_per_box, catalogPriceCents: r.price_cents, catalogBoxPriceCents: r.box_price_cents ?? r.price_cents * r.pcs_per_box, priceCents: r.pl_price, boxPriceCents: r.pl_box })),
    };
  }

  /** Set-based save: one ownership check, one upsert, one delete — however many items. */
  async savePriceList(o: string, id: string, b: z.infer<typeof priceListPut>) {
    await this.db.tx(async (c) => {
      const pl = await one(c, `SELECT id FROM price_lists WHERE id=$1 AND owner_id=$2 FOR UPDATE`, [id, o]);
      if (!pl) throw notFound('Price list');
      if (b.name) await c.query(`UPDATE price_lists SET name=$2 WHERE id=$1`, [pl.id, b.name]);
      const ids = [...new Set(b.items.map((i) => i.itemId))];
      if (ids.length) {
        const mine = await one(c, `SELECT count(*)::int n FROM items WHERE owner_id=$1 AND id = ANY($2::uuid[])`, [o, ids]);
        if (mine!.n !== ids.length) throw notFound('Item');
      }
      const last = new Map(b.items.map((i) => [i.itemId, i])); // a repeated item: the last entry wins
      const drop = [...last.values()].filter((i) => i.priceCents === null).map((i) => i.itemId); // null = back to the catalog price
      const put = [...last.values()].filter((i) => i.priceCents !== null);
      if (drop.length) await c.query(`DELETE FROM price_list_items WHERE price_list_id=$1 AND item_id = ANY($2::uuid[])`, [pl.id, drop]);
      await insertMany(c, 'price_list_items', ['price_list_id', 'item_id', 'price_cents', 'box_price_cents'], put.map((i) => [pl.id, i.itemId, i.priceCents, i.boxPriceCents ?? null]),
        'ON CONFLICT (price_list_id, item_id) DO UPDATE SET price_cents=EXCLUDED.price_cents, box_price_cents=EXCLUDED.box_price_cents');
    });
    return { saved: true };
  }

  async deletePriceList(o: string, id: string) {
    const pl = await this.db.one(`SELECT is_default FROM price_lists WHERE id=$1 AND owner_id=$2`, [id, o]);
    if (!pl) throw notFound('Price list');
    if (pl.is_default) throw conflict('The default price list cannot be deleted', 'DEFAULT_LIST');
    await this.db.query(`DELETE FROM price_lists WHERE id=$1`, [id]);
    return { deleted: true };
  }
}
