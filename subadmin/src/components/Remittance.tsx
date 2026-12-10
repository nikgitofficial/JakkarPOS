'use client';
import { BoxPcs } from '@/components/Unit';
import { PAY_LABEL, num, peso } from '@/lib/format';
import { Field, Table } from '@/components/ui';
import { MoneyInput } from '@/components/MoneyInput';

/** "Short ₱5.00" / "Over ₱5.00" / "Exact" */
export function CashDiff({ cents }: { cents: number | null | undefined }) {
  if (cents == null) return <span className="text-ink-400">—</span>;
  if (cents === 0) return <span className="text-emerald-700">Exact</span>;
  return <span className={cents < 0 ? 'text-red-600' : 'text-amber-700'}>{cents < 0 ? 'Short' : 'Over'} {peso(Math.abs(cents))}</span>;
}

export const Tot = ({ label, v, tone = '' }: { label: string; v: React.ReactNode; tone?: string }) => <div className="rounded-lg border border-ink-200 px-3 py-2"><div className="label !mb-0">{label}</div><div className={`text-base font-semibold tabular-nums ${tone}`}>{v}</div></div>;

const Line = ({ label, v, strong }: { label: string; v: string; strong?: boolean }) => (
  <div className={`flex justify-between gap-4 py-1 ${strong ? 'border-t border-ink-200 font-semibold text-ink-900' : 'text-ink-700'}`}><span>{label}</span><span className="tabular-nums">{v}</span></div>
);

/** What the van sold and how it was paid. `m` is the remittance summary from the API. */
export function RemitBreakdown({ m }: { m: any }) {
  return (
    <div className="space-y-4">
      <div>
        <h3 className="mb-1 text-sm font-semibold">Items sold ({num(m.salesCount)} sale{m.salesCount === 1 ? '' : 's'})</h3>
        {m.soldItems.length === 0 ? <p className="text-sm text-ink-500">No sales to remit.</p> : (
          <Table head={['Item', <div key="s" className="text-right">Sold</div>, <div key="a" className="text-right">Amount</div>]}>
            {m.soldItems.map((i: any) => (
              <tr key={i.itemId}><td className="td font-medium">{i.name}</td><td className="td num"><BoxPcs pcs={i.qtyPcs} per={i.pcsPerBox} /></td><td className="td num">{peso(i.amountCents)}</td></tr>
            ))}
            <tr><td className="td font-semibold" colSpan={2}>Total of items</td><td className="td num font-semibold">{peso(m.grossCents)}</td></tr>
          </Table>
        )}
      </div>
      <div className="grid gap-x-10 gap-y-4 text-sm sm:grid-cols-2">
        <div>
          <h3 className="mb-1 font-semibold">How it was paid</h3>
          {m.discountCents > 0 && <Line label="Discounts given" v={`−${peso(m.discountCents)}`} />}
          {Object.entries(m.byMethod as Record<string, number>).filter(([k, v]) => v > 0 || k === 'CASH').map(([k, v]) => <Line key={k} label={PAY_LABEL[k] ?? k} v={peso(v)} />)}
          <Line label="Total sales" v={peso(m.totalCents)} strong />
        </div>
        <div>
          <h3 className="mb-1 font-semibold">Cash to remit</h3>
          <Line label="Cash sales" v={peso(m.byMethod.CASH)} />
          <Line label="Utang collected in cash" v={peso(m.collections.cashCents)} />
          <Line label="Expected cash" v={peso(m.expectedCashCents)} strong />
        </div>
      </div>
      {(m.ePayments.length > 0 || m.collections.list.length > 0) && (
        <div className="grid gap-x-10 gap-y-4 text-sm sm:grid-cols-2">
          {m.ePayments.length > 0 && <div><h3 className="mb-1 font-semibold">GCash / Maya / card to verify</h3>{m.ePayments.map((p: any, i: number) => <Line key={i} label={`${p.invoice} · ${PAY_LABEL[p.method] ?? p.method}${p.reference ? ` · ref ${p.reference}` : ''}`} v={peso(p.amountCents)} />)}</div>}
          {m.collections.list.length > 0 && <div><h3 className="mb-1 font-semibold">Utang collected</h3>{m.collections.list.map((c: any, i: number) => <Line key={i} label={`${c.customer} · ${PAY_LABEL[c.method] ?? c.method}`} v={peso(c.amountCents)} />)}</div>}
        </div>
      )}
    </div>
  );
}

export function CashReceived({ value, onChange, expected, declared }: { value: number | null; onChange: (c: number | null) => void; expected: number; declared?: number | null }) {
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Field label="Cash actually received *" className="w-52" hint={declared != null ? `Salesman declared ${peso(declared)}` : `Expected ${peso(expected)}`}><MoneyInput value={value} onChange={onChange} /></Field>
      {value !== null && <div className="pb-7 text-sm font-semibold"><CashDiff cents={value - expected} /></div>}
    </div>
  );
}
