import { EscPos, clean } from './escpos';
import { formatDateTime } from './dates';
import { PAY_LABEL, type InvoiceData } from './invoice';
import { formatPeso } from './money';

/** Thermal printers have no ₱ glyph: print "PHP 1,234.00". */
const money = (c: number) => formatPeso(c).replace('₱', 'PHP ');
const amt = (c: number) => (c / 100).toFixed(2);

/** "left ....... right" padded to width w (used inside the box). */
function fmtRow(l: string, r: string, w: number) {
  const right = clean(r);
  const left = clean(l).slice(0, Math.max(0, w - right.length - 1));
  return left + ' '.repeat(Math.max(1, w - left.length - right.length)) + right;
}

/** SALES INVOICE for a 58 mm ESC/POS Bluetooth printer. Same layout style as the Suki Store POS receipt. */
export function buildInvoiceEscPos(d: InvoiceData) {
  const vat = d.taxType === 'VAT';
  const scpwd = d.discountType === 'SENIOR' || d.discountType === 'PWD';
  const p = new EscPos().init();

  // ── header ──
  p.align('center').bold(true).big(true).wrapped(d.business.name, 16).big(false).bold(false);
  if (d.business.address) p.wrapped(d.business.address);
  if (d.business.tin) p.wrapped(`${vat ? 'VAT REG' : 'NON-VAT REG'} TIN: ${d.business.tin}`);
  if (d.business.phone) p.line(`Tel: ${d.business.phone}`);
  p.bold(true).line('SALES INVOICE').bold(false).line().align('left');

  // ── invoice no + date/time ──
  p.line(`Invoice No: ${d.invoiceLabel ?? 'PENDING SYNC'}`);
  p.line(formatDateTime(d.soldAt));
  const van = [d.vanNumber, d.plate].filter(Boolean).join(' / ');
  if (van) p.wrapped(`Van: ${van}`);
  if (d.salesman) p.wrapped(`Salesman: ${d.salesman}`);
  p.wrapped(`Customer: ${d.customerName ?? 'Walk-in'}`);
  if (d.customerTin) p.line(`Cust. TIN: ${d.customerTin}`);
  if (d.voided) { p.bold(true).line('*** VOIDED ***').bold(false); if (d.voidReason) p.wrapped(d.voidReason); }
  p.rule();

  // ── items ──
  for (const l of d.lines) {
    p.wrapped(l.name);
    p.row(`  ${l.qty} ${l.uom === 'BOX' ? 'box' : 'pc'} x ${amt(l.unitPriceCents)}`, amt(l.totalCents));
  }
  p.rule();

  // ── gross amount inside a box ──
  p.line(`+${'-'.repeat(30)}+`);
  p.bold(true).line(`| ${fmtRow('Gross amount', money(d.grossCents), 28)} |`).bold(false);
  p.line(`+${'-'.repeat(30)}+`);

  // ── discount + total ──
  if (d.discountCents > 0) p.row(scpwd ? `Less: ${d.discountType === 'SENIOR' ? 'SC' : 'PWD'} disc. 20%` : 'Less: Discount', `-${money(d.discountCents)}`);
  p.bold(true).row('TOTAL DUE', money(d.totalCents)).bold(false);
  if (scpwd) {
    p.line(`${d.discountType === 'SENIOR' ? 'Senior' : 'PWD'} ID: ${d.discountIdNo ?? ''}`);
    p.wrapped(`Name: ${d.discountHolder ?? ''}`);
  }
  p.rule();

  // ── tax breakdown ──
  if (vat) {
    p.row('VATable sales', money(d.vatableSalesCents));
    p.row(`VAT ${d.vatRateBps / 100}%`, money(d.vatCents));
    p.row('VAT-exempt', money(d.vatExemptSalesCents));
    p.row('Zero-rated', money(d.zeroRatedSalesCents));
  } else p.row('Non-VAT sales', money(d.nonVatSalesCents));
  p.rule();

  // ── payments ──
  if (d.payments.length > 1) p.line('Paid via:');
  for (const pay of d.payments) p.row(`${PAY_LABEL[pay.method]}${pay.reference ? ` (${pay.reference})` : ''}`, money(pay.amountCents));
  if (d.tenderedCents) {
    p.row('Cash received', money(d.tenderedCents));
    p.bold(true).row('Change', money(d.changeCents ?? 0)).bold(false);
  }
  if (d.note) p.wrapped(`Note: ${d.note}`);
  p.rule();

  // ── BIR footer ──
  if (!vat) p.align('center').bold(true).line('NON-VAT').bold(false).wrapped('THIS DOCUMENT IS NOT VALID FOR CLAIMING INPUT TAX.').align('left');
  if (d.atpNo) p.wrapped(`ATP No.: ${d.atpNo}${d.atpDate ? ` (${d.atpDate})` : ''}`);
  if (d.ptuNo) p.wrapped(`PTU No.: ${d.ptuNo}`);
  if (d.accreditationNo) p.wrapped(`Accreditation: ${d.accreditationNo}`);
  if (d.footer) p.wrapped(d.footer);
  if (d.pending) p.wrapped('Official invoice no. is assigned when this sale syncs.');

  p.line().align('center').line('Salamat po! Balik kayo ulit.').line('Powered by JMC POS').feed(4);
  return p.bytes();
}

export function buildTestPage() {
  return new EscPos().init().align('center').bold(true).line('PRINTER TEST').bold(false)
    .line('58mm Bluetooth printer OK').rule('=').align('left').line('12345678901234567890123456789012').feed(4).bytes();
}
