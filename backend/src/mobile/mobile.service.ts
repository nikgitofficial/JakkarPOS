import { Inject, Injectable } from '@nestjs/common';
import { subscriptionOf } from '../auth/auth.service';
import type { Principal } from '../common/types';
import { APP_CONFIG, type AppConfig } from '../config/config.module';
import { DatabaseService } from '../database/database.service';
import { TaxProfileService } from '../tax/tax-profile.service';
import { boxPrice } from '../tax/tax';

@Injectable()
export class MobileService {
  constructor(private readonly db: DatabaseService, private readonly tax: TaxProfileService, @Inject(APP_CONFIG) private readonly cfg: AppConfig) {}

  async subscription(u: Principal) {
    const a = await this.db.one(`SELECT * FROM accounts WHERE id=$1`, [u.id]);
    return {
      ...subscriptionOf(a),
      prices: { MONTHLY: this.cfg.PLAN_MONTHLY_PRICE_CENTS, YEARLY: this.cfg.PLAN_YEARLY_PRICE_CENTS },
      paymentInstructions: this.cfg.PAYMENT_INSTRUCTIONS, supportContact: this.cfg.SUPPORT_CONTACT ?? null,
    };
  }

  /** Everything the phone needs to sell offline: profile, tax settings, the van's stock with resolved prices, customers. */
  async bootstrap(u: Principal) {
    const van = await this.db.one(`SELECT * FROM van_profiles WHERE account_id=$1`, [u.id]);
    let items: any[] = [], customers: any[] = [], tax: any = null, owner: any = null;
    if (u.ownerId) {
      const [inv, cus, t, o] = await Promise.all([
        this.db.query(
          `SELECT i.*, vi.qty_pcs, pli.price_cents AS pl_price, pli.box_price_cents AS pl_box
             FROM van_inventory vi JOIN items i ON i.id=vi.item_id
             LEFT JOIN price_list_items pli ON pli.item_id=i.id AND pli.price_list_id=$2
            WHERE vi.user_id=$1 AND i.is_active AND vi.qty_pcs > 0 ORDER BY i.name`, [u.id, van?.price_list_id ?? null]),
        this.db.query(`SELECT id,name,phone,address,tin,credit_limit_cents,balance_cents FROM customers WHERE owner_id=$1 AND is_active ORDER BY name LIMIT 2000`, [u.ownerId]),
        this.tax.get(u.ownerId),
        this.db.one(`SELECT name, business_name, phone FROM accounts WHERE id=$1`, [u.ownerId]),
      ]);
      items = inv.rows.map((i) => {
        const perPc = i.pl_price ?? i.price_cents;
        const perBox = i.pl_price != null ? (i.pl_box ?? i.pl_price * i.pcs_per_box) : boxPrice(i);
        return { id: i.id, name: i.name, sku: i.sku, barcode: i.barcode, category: i.category, unit: i.unit, pcsPerBox: i.pcs_per_box, pricePcCents: perPc, priceBoxCents: perBox, vatCategory: i.vat_category, qtyPcs: i.qty_pcs, lowStockThreshold: i.low_stock_threshold };
      });
      customers = cus.rows.map((c) => ({ id: c.id, name: c.name, phone: c.phone, address: c.address, tin: c.tin, creditLimitCents: c.credit_limit_cents, balanceCents: c.balance_cents }));
      tax = t; owner = o;
    }
    return {
      user: { id: u.id, name: u.name, email: u.email },
      van: van && { vanNumber: van.van_number, plateNumber: van.plate_number, salesmanName: van.salesman_name, driverName: van.driver_name, helperName: van.helper_name, route: van.route, invoicePrefix: van.invoice_prefix },
      business: owner && { name: owner.business_name ?? owner.name, phone: owner.phone },
      tax, items, customers, linkedToSubAdmin: !!u.ownerId, serverTime: new Date().toISOString(),
    };
  }
}
