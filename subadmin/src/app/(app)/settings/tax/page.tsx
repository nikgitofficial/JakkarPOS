'use client';
import { useEffect, useState } from 'react';
import { api, apiRaw, useApi } from '@/lib/api';
import { Async, Card, CopyButton, Field, Notice, PageHeader, Spinner, useToast } from '@/components/ui';

const TIN = /^\d{3}-\d{3}-\d{3}(-\d{3,5})?$/;

export default function TaxSettings() {
  const st = useApi<any>('tax-profile');
  const [code, setCode] = useState<string | null | undefined>(undefined);
  useEffect(() => { apiRaw('/api/me').then((d) => setCode(d.account.inviteCode ?? null)).catch(() => setCode(null)); }, []);
  return (
    <>
      <PageHeader title="BIR / Tax settings" sub="Used on every sales invoice and in the tax reports." />
      <div className="max-w-3xl space-y-5">
        <Card title="Your invite code">
          {code === undefined ? <Spinner /> : code ? (<div className="flex flex-wrap items-center gap-3"><code className="rounded-lg bg-ink-100 px-4 py-2 text-xl font-semibold tracking-widest">{code}</code><CopyButton text={code} /></div>) : <span className="text-sm text-ink-500">No invite code on this account.</span>}
          <p className="mt-3 text-sm text-ink-600">Salesmen can enter this code when they self-register in the mobile app so they link to your business. They still need super admin approval, and you can load their van after that.</p>
        </Card>
        <Notice>
          <b>About the invoice.</b> Since the EOPT Act (RA 11976), the <b>SALES INVOICE</b> is the primary document for goods, so the app prints &ldquo;SALES INVOICE&rdquo;. The BIR POS permit (PTU) and e-invoicing registration are separate BIR steps that you complete with the BIR; this app only stores the numbers you enter.
        </Notice>
        <Async state={st}>{(d) => <Form d={d} onSaved={st.reload} />}</Async>
      </div>
    </>
  );
}

function Form({ d, onSaved }: { d: any; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ registeredName: d.registeredName ?? '', tradeName: d.tradeName ?? '', tin: d.tin ?? '', branchCode: d.branchCode ?? '000', registeredAddress: d.registeredAddress ?? '', taxType: d.taxType as string, vatRate: String(d.vatRateBps / 100), pctRate: String(d.pctTaxRateBps / 100), atpNo: d.atpNo ?? '', atpDate: d.atpDate ?? '', ptuNo: d.ptuNo ?? '', accreditationNo: d.accreditationNo ?? '', invoiceFooter: d.invoiceFooter ?? '' });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const tinBad = f.tin !== '' && !TIN.test(f.tin);
  async function save(e: React.FormEvent) {
    e.preventDefault(); setErr('');
    if (f.taxType === 'VAT' && !f.tin) return setErr('A VAT-registered taxpayer must enter a TIN.');
    if (tinBad) return setErr('TIN format is ###-###-###-### (branch code may be 000).');
    setBusy(true);
    try {
      await api('tax-profile', { method: 'PUT', body: { registeredName: f.registeredName, tradeName: f.tradeName, tin: f.tin, branchCode: f.branchCode || '000', registeredAddress: f.registeredAddress, taxType: f.taxType, vatRateBps: Math.round(Number(f.vatRate) * 100), pctTaxRateBps: Math.round(Number(f.pctRate) * 100), atpNo: f.atpNo, atpDate: f.atpDate, ptuNo: f.ptuNo, accreditationNo: f.accreditationNo, invoiceFooter: f.invoiceFooter } });
      toast.ok('Tax settings saved'); onSaved();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  }
  return (
    <form onSubmit={save} className="space-y-5">
      <Card title="Taxpayer">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Registered name"><input className="input" value={f.registeredName} onChange={set('registeredName')} /></Field>
          <Field label="Trade name"><input className="input" value={f.tradeName} onChange={set('tradeName')} /></Field>
          <Field label="TIN" hint={tinBad ? <span className="text-red-600">Format: 123-456-789-000</span> : 'Format: ###-###-###-###'}><input className="input" value={f.tin} onChange={set('tin')} placeholder="123-456-789-000" /></Field>
          <Field label="Branch code"><input className="input" maxLength={10} value={f.branchCode} onChange={set('branchCode')} /></Field>
          <Field label="Registered address" className="sm:col-span-2"><input className="input" value={f.registeredAddress} onChange={set('registeredAddress')} /></Field>
        </div>
      </Card>
      <Card title="Tax type">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Tax type"><select className="input" value={f.taxType} onChange={set('taxType')}><option value="VAT">VAT</option><option value="NON_VAT">NON_VAT</option></select></Field>
          <Field label="VAT rate (%)"><input className="input" type="number" step="0.01" min={0} max={50} value={f.vatRate} onChange={set('vatRate')} /></Field>
          <Field label="Percentage tax rate (%)"><input className="input" type="number" step="0.01" min={0} max={50} value={f.pctRate} onChange={set('pctRate')} /></Field>
        </div>
        <p className="mt-3 text-sm text-ink-600"><b>VAT</b> — 12% VAT applies when annual gross sales exceed ₱3,000,000, or if you voluntarily registered for VAT. Prices are treated as VAT-inclusive and invoices show the VAT breakdown. <b>NON_VAT</b> — if you are below the threshold and not VAT-registered, you charge no VAT and pay 3% percentage tax on gross receipts instead.</p>
      </Card>
      <Card title="BIR registration details (optional)">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="ATP no."><input className="input" value={f.atpNo} onChange={set('atpNo')} /></Field>
          <Field label="ATP date"><input className="input" type="date" value={f.atpDate} onChange={set('atpDate')} /></Field>
          <Field label="PTU no. (POS permit)"><input className="input" value={f.ptuNo} onChange={set('ptuNo')} /></Field>
          <Field label="Accreditation no."><input className="input" value={f.accreditationNo} onChange={set('accreditationNo')} /></Field>
          <Field label="Invoice footer" className="sm:col-span-2"><textarea className="input" rows={2} maxLength={300} value={f.invoiceFooter} onChange={set('invoiceFooter')} /></Field>
        </div>
      </Card>
      {err && <Notice tone="red">{err}</Notice>}
      <button className="btn-primary" disabled={busy}>{busy && <Spinner />}Save settings</button>
    </form>
  );
}
