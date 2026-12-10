import { formatDateTime } from './dates';
import { formatPeso } from './money';
import { PAY_LABEL, PENDING_NO_TEXT, type InvoiceData } from './invoice';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** Printable SALES INVOICE (80mm-style). Used by expo-print for PDF / printing. */
export function invoiceHtml(d: InvoiceData): string {
  const vat = d.taxType === 'VAT';
  const row = (l: string, v: string, bold = false) => `<tr class="${bold ? 'b' : ''}"><td>${esc(l)}</td><td class="r">${esc(v)}</td></tr>`;
  const lines = d.lines.map((l) =>
    `<tr><td colspan="2">${esc(l.name)}</td></tr><tr><td class="sm">${l.qty} ${l.uom === 'BOX' ? 'box' : 'pc'} x ${esc(formatPeso(l.unitPriceCents))}</td><td class="r">${esc(formatPeso(l.totalCents))}</td></tr>`).join('');
  const scpwd = d.discountType === 'SENIOR' || d.discountType === 'PWD';
  const discLabel = scpwd ? `Less: ${d.discountType === 'SENIOR' ? 'SC' : 'PWD'} Discount (20%)` : 'Less: Discount';
  const vatRows = vat
    ? row('VATABLE SALES', formatPeso(d.vatableSalesCents)) + row(`VAT ${(d.vatRateBps / 100).toString().replace(/\.0+$/, '')}%`, formatPeso(d.vatCents)) +
      row('VAT-EXEMPT SALES', formatPeso(d.vatExemptSalesCents)) + row('ZERO-RATED SALES', formatPeso(d.zeroRatedSalesCents))
    : row('NON-VAT SALES', formatPeso(d.nonVatSalesCents));
  const pays = d.payments.map((p) => row(`${PAY_LABEL[p.method]}${p.reference ? ` (${p.reference})` : ''}`, formatPeso(p.amountCents))).join('');
  const cash = d.tenderedCents != null && d.tenderedCents > 0 ? row('Cash tendered', formatPeso(d.tenderedCents)) + row('Change', formatPeso(d.changeCents ?? 0)) : '';
  const tinLine = d.business.tin ? `${vat ? 'VAT REG' : 'NON-VAT REG'} TIN: ${d.business.tin}` : vat ? '' : 'NON-VAT REG';
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
 body{font-family:Helvetica,Arial,sans-serif;font-size:12px;color:#111;margin:0;padding:12px;max-width:300px}
 h1{font-size:15px;margin:0;text-align:center} h2{font-size:14px;margin:8px 0 2px;text-align:center;letter-spacing:1px}
 .c{text-align:center} .sm{font-size:11px;color:#333} table{width:100%;border-collapse:collapse} td{padding:1px 0;vertical-align:top}
 .r{text-align:right;white-space:nowrap} .b td{font-weight:700;font-size:14px;border-top:1px solid #111;padding-top:4px}
 hr{border:0;border-top:1px dashed #666;margin:7px 0} .void{color:#b00020;font-size:20px;text-align:center;font-weight:800;border:2px solid #b00020;margin:6px 0;padding:2px}
 .pend{font-style:italic}
</style></head><body>
<h1>${esc(d.business.name)}</h1>
${d.business.address ? `<div class="c sm">${esc(d.business.address)}</div>` : ''}
${tinLine ? `<div class="c sm">${esc(tinLine)}</div>` : ''}
${d.business.phone ? `<div class="c sm">Tel: ${esc(d.business.phone)}</div>` : ''}
<h2>SALES INVOICE</h2>
${d.voided ? `<div class="void">VOID${d.voidReason ? `<div style="font-size:11px">${esc(d.voidReason)}</div>` : ''}</div>` : ''}
<table>
 <tr><td>Invoice No.</td><td class="r ${d.pending ? 'pend' : ''}">${esc(d.invoiceLabel ?? PENDING_NO_TEXT)}</td></tr>
 <tr><td>Date</td><td class="r">${esc(formatDateTime(d.soldAt))}</td></tr>
 <tr><td>Van</td><td class="r">${esc([d.vanNumber, d.plate].filter(Boolean).join(' / ') || '-')}</td></tr>
 <tr><td>Salesman</td><td class="r">${esc(d.salesman ?? '-')}</td></tr>
 <tr><td>Customer</td><td class="r">${esc(d.customerName ?? 'Walk-in')}</td></tr>
 ${d.customerTin ? `<tr><td>Customer TIN</td><td class="r">${esc(d.customerTin)}</td></tr>` : ''}
</table><hr>
<table>${lines}</table><hr>
<table>
 ${row('Gross amount', formatPeso(d.grossCents))}
 ${d.discountCents > 0 ? row(discLabel, `-${formatPeso(d.discountCents)}`) : ''}
 ${row('TOTAL AMOUNT DUE', formatPeso(d.totalCents), true)}
</table>
${scpwd ? `<div class="sm" style="margin-top:4px">${d.discountType === 'SENIOR' ? 'Senior Citizen' : 'PWD'} ID No.: ${esc(d.discountIdNo)}<br>Name: ${esc(d.discountHolder)}<br>Signature: ______________________</div>` : ''}
<hr><table>${vatRows}</table><hr>
<table>${pays}${cash}</table>
${d.note ? `<div class="sm" style="margin-top:4px">Note: ${esc(d.note)}</div>` : ''}
<hr>
${vat ? '' : `<div class="c b2"><b>NON-VAT</b><div class="sm">THIS DOCUMENT IS NOT VALID FOR CLAIMING INPUT TAX.</div></div><hr>`}
<div class="sm c">
 ${d.atpNo ? `ATP No.: ${esc(d.atpNo)}${d.atpDate ? ` (${esc(d.atpDate)})` : ''}<br>` : ''}
 ${d.ptuNo ? `PTU No.: ${esc(d.ptuNo)}<br>` : ''}
 ${d.accreditationNo ? `Accreditation No.: ${esc(d.accreditationNo)}<br>` : ''}
 ${d.footer ? `${esc(d.footer)}<br>` : ''}
 ${d.pending ? 'Invoice number will be assigned when this sale syncs.<br>' : ''}
 Thank you! Salamat po!
</div></body></html>`;
}

/** Page height (pt) that fits the content for expo-print's printToFileAsync. */
export const invoicePageHeight = (d: InvoiceData) => 620 + d.lines.length * 34 + d.payments.length * 16 + (d.discountType !== 'NONE' ? 70 : 0);
