import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { badRequest } from '../common/errors';
import type { Actor } from '../common/types';
import { dateStr } from '../common/utils/dates';
import { optStr } from '../common/utils/schemas';
import { DatabaseService } from '../database/database.service';

const emptyToUndef = <T extends z.ZodTypeAny>(s: T) => s.optional().or(z.literal('').transform(() => undefined));

export const taxProfileSchema = z.object({
  registeredName: optStr(160),
  tradeName: optStr(160),
  tin: emptyToUndef(z.string().trim().max(30).regex(/^[0-9\-]*$/, 'TIN: digits and dashes only')),
  branchCode: z.string().trim().max(10).default('000'),
  registeredAddress: optStr(300),
  taxType: z.enum(['VAT', 'NON_VAT']),
  vatRateBps: z.number().int().min(0).max(5000).default(1200),
  pctTaxRateBps: z.number().int().min(0).max(5000).default(300),
  atpNo: optStr(60),
  atpDate: emptyToUndef(dateStr),
  ptuNo: optStr(60),
  accreditationNo: optStr(60),
  // BIR e-invoicing (RMC 98-2026): Permit to Issue Electronic Invoice + EIS certification
  ptiNo: optStr(60),
  ptiDate: emptyToUndef(dateStr),
  eisCertNo: optStr(60),
  eisCertDate: emptyToUndef(dateStr),
  invoiceFooter: optStr(300),
});
export type TaxProfileDto = z.infer<typeof taxProfileSchema>;

const d10 = (v: unknown) => (v ? String(v).slice(0, 10) : null);
export const taxOut = (t: any) => ({
  registeredName: t.registered_name, tradeName: t.trade_name, tin: t.tin, branchCode: t.branch_code, registeredAddress: t.registered_address,
  taxType: t.tax_type, vatRateBps: t.vat_rate_bps, pctTaxRateBps: t.pct_tax_rate_bps,
  atpNo: t.atp_no, atpDate: d10(t.atp_date), ptuNo: t.ptu_no, accreditationNo: t.accreditation_no,
  ptiNo: t.pti_no ?? null, ptiDate: d10(t.pti_date), eisCertNo: t.eis_cert_no ?? null, eisCertDate: d10(t.eis_cert_date),
  invoiceFooter: t.invoice_footer,
});

/** One BIR tax profile per sub-admin; it drives how every invoice of every van is computed. */
@Injectable()
export class TaxProfileService {
  constructor(private readonly db: DatabaseService, private readonly audit: AuditService) {}

  /** Read-mostly: a plain SELECT; the default row is created once on first use (no write on every read). */
  async get(ownerId: string) {
    let t = await this.db.one(`SELECT * FROM tax_profiles WHERE owner_id=$1`, [ownerId]);
    if (!t) {
      await this.db.query(`INSERT INTO tax_profiles (owner_id, registered_name) SELECT id, business_name FROM accounts WHERE id=$1 ON CONFLICT (owner_id) DO NOTHING`, [ownerId]);
      t = await this.db.one(`SELECT * FROM tax_profiles WHERE owner_id=$1`, [ownerId]);
    }
    return taxOut(t);
  }

  async update(actor: Actor, ownerId: string, b: TaxProfileDto) {
    if (b.taxType === 'VAT' && !b.tin) throw badRequest('A VAT-registered taxpayer must enter a TIN', 'TIN_REQUIRED');
    await this.db.query(
      `INSERT INTO tax_profiles (owner_id, registered_name, trade_name, tin, branch_code, registered_address, tax_type, vat_rate_bps, pct_tax_rate_bps,
                                 atp_no, atp_date, ptu_no, accreditation_no, pti_no, pti_date, eis_cert_no, eis_cert_date, invoice_footer)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       ON CONFLICT (owner_id) DO UPDATE SET registered_name=$2, trade_name=$3, tin=$4, branch_code=$5, registered_address=$6, tax_type=$7, vat_rate_bps=$8, pct_tax_rate_bps=$9,
          atp_no=$10, atp_date=$11, ptu_no=$12, accreditation_no=$13, pti_no=$14, pti_date=$15, eis_cert_no=$16, eis_cert_date=$17, invoice_footer=$18, updated_at=now()`,
      [ownerId, b.registeredName ?? null, b.tradeName ?? null, b.tin ?? null, b.branchCode, b.registeredAddress ?? null, b.taxType, b.vatRateBps, b.pctTaxRateBps,
        b.atpNo ?? null, b.atpDate ?? null, b.ptuNo ?? null, b.accreditationNo ?? null, b.ptiNo ?? null, b.ptiDate ?? null, b.eisCertNo ?? null, b.eisCertDate ?? null, b.invoiceFooter ?? null],
    );
    await this.audit.log(actor, 'TAX_PROFILE_UPDATED', { id: ownerId }, { taxType: b.taxType, vatRateBps: b.vatRateBps });
    return this.get(ownerId);
  }
}
