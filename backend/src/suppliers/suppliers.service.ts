import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { notFound } from '../common/errors';
import { clearable, likeTerm, offsetOf, optStr, pageOut, pageQuery } from '../common/utils/schemas';
import { DatabaseService } from '../database/database.service';

const name = z.string().trim().min(2).max(120);

export const supplierListQuery = pageQuery.extend({
  search: z.string().trim().max(80).optional(),
  active: z.enum(['true', 'false', 'all']).default('all'),
});
export const supplierCreateSchema = z.object({
  name,
  contactPerson: optStr(80), phone: optStr(40), email: optStr(120), address: optStr(200), tin: optStr(30), note: optStr(300),
});
export const supplierPatchSchema = z.object({
  name: name.optional(),
  contactPerson: clearable(80), phone: clearable(40), email: clearable(120), address: clearable(200), tin: clearable(30), note: clearable(300),
  isActive: z.boolean().optional(),
});

/** request field → column (code constants, never user input) */
const COLUMNS = {
  name: 'name', contactPerson: 'contact_person', phone: 'phone', email: 'email', address: 'address', tin: 'tin', note: 'note', isActive: 'is_active',
} as const;

const out = (r: any) => ({
  id: r.id, name: r.name, contactPerson: r.contact_person, phone: r.phone, email: r.email, address: r.address, tin: r.tin, note: r.note,
  isActive: r.is_active, receiptCount: Number(r.receipt_count ?? 0), lastReceivedAt: r.last_received_at ?? null,
});

const SELECT = `SELECT s.*, t.receipt_count, t.last_received_at FROM suppliers s
  LEFT JOIN LATERAL (SELECT count(*) AS receipt_count, max(created_at) AS last_received_at FROM stock_receipts WHERE supplier_id=s.id) t ON true`;

@Injectable()
export class SuppliersService {
  constructor(private readonly db: DatabaseService) {}

  async list(ownerId: string, f: z.infer<typeof supplierListQuery>) {
    const p: unknown[] = [ownerId];
    const w = ['s.owner_id=$1'];
    if (f.active !== 'all') { p.push(f.active === 'true'); w.push(`s.is_active=$${p.length}`); }
    if (f.search) { p.push(likeTerm(f.search)); w.push(`(s.name ILIKE $${p.length} OR s.contact_person ILIKE $${p.length} OR s.phone ILIKE $${p.length})`); }
    const where = w.join(' AND ');
    const [total, { rows }] = await Promise.all([
      this.db.one(`SELECT count(*)::int n FROM suppliers s WHERE ${where}`, p),
      this.db.query(`${SELECT} WHERE ${where} ORDER BY lower(s.name), s.id LIMIT ${f.pageSize} OFFSET ${offsetOf(f)}`, p),
    ]);
    return { items: rows.map(out), ...pageOut(total!.n, f) };
  }

  async get(ownerId: string, id: string) {
    const r = await this.db.one(`${SELECT} WHERE s.id=$1 AND s.owner_id=$2`, [id, ownerId]);
    if (!r) throw notFound('Supplier');
    return out(r);
  }

  async create(ownerId: string, b: z.infer<typeof supplierCreateSchema>) {
    const r = await this.db.one(
      `INSERT INTO suppliers (owner_id, name, contact_person, phone, email, address, tin, note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [ownerId, b.name, b.contactPerson || null, b.phone || null, b.email || null, b.address || null, b.tin || null, b.note || null]);
    return this.get(ownerId, r!.id as string);
  }

  async update(ownerId: string, id: string, b: z.infer<typeof supplierPatchSchema>) {
    const p: unknown[] = [id, ownerId];
    const set: string[] = [];
    for (const [key, column] of Object.entries(COLUMNS)) {
      const v = b[key as keyof typeof COLUMNS];
      if (v === undefined) continue;
      p.push(v);
      set.push(`${column}=$${p.length}`);
    }
    if (set.length) await this.db.query(`UPDATE suppliers SET ${set.join(', ')}, updated_at=now() WHERE id=$1 AND owner_id=$2`, p);
    return this.get(ownerId, id);
  }
}
