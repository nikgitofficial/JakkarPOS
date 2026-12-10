'use client';
import { Pcs, BoxPcs } from '@/components/Unit';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useApi } from '@/lib/api';
import { fmtDateTime, num, peso } from '@/lib/format';
import { Async, Card, PageHeader, Table } from '@/components/ui';

const Tot = ({ label, v, tone = '' }: { label: string; v: React.ReactNode; tone?: string }) => <div className="rounded-lg border border-ink-200 px-3 py-2"><div className="label !mb-0">{label}</div><div className={`text-base font-semibold tabular-nums ${tone}`}>{v}</div></div>;

/** One saved physical count: what the system said, what was counted, and the difference. Printable. */
export default function StockCountDetail() {
  const { id } = useParams<{ id: string }>();
  const st = useApi<any>(`stock-counts/${id}`);
  return (
    <Async state={st}>{(c) => (
      <>
        <PageHeader title={c.number} sub={`${c.vanNumber ?? '—'} · ${c.salesman}`}>
          <Link href={`/stock-on-hand?userId=${c.userId}`} className="btn-secondary">← Stock on hand</Link>
          <button className="btn-secondary" onClick={() => window.print()}>Print</button>
        </PageHeader>
        <Card className="print-area">
          <div className="mb-4 flex flex-wrap justify-between gap-4">
            <div>
              <div className="text-xs uppercase tracking-wide text-ink-500">Physical stock count</div>
              <div className="text-2xl font-semibold">{c.number}</div>
              <div className="mt-1 text-sm font-medium">{c.countedByRole === 'USER' ? 'COUNTED BY SALESMAN (MOBILE APP)' : 'COUNTED BY SUB-ADMIN'}</div>
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
              <dt className="text-ink-500">Van no.</dt><dd>{c.vanNumber ?? '—'}</dd>
              <dt className="text-ink-500">Salesman</dt><dd>{c.salesman}</dd>
              <dt className="text-ink-500">Counted</dt><dd>{fmtDateTime(c.createdAt)}</dd>
            </dl>
          </div>
          {c.note && <p className="mb-1 text-sm"><b>Note:</b> {c.note}</p>}
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Tot label="Counted" v={<Pcs>{num(c.countedPcs)}</Pcs>} />
            <Tot label="In system" v={<Pcs>{num(c.systemPcs)}</Pcs>} />
            <Tot label="Shortage" v={<><Pcs>−{num(c.shortagePcs)}</Pcs>{`${c.shortageCents ? ` · ${peso(c.shortageCents)}` : ''}`}</>} tone={c.shortagePcs ? 'text-red-600' : ''} />
            <Tot label="Overage" v={<><Pcs>+{num(c.overagePcs)}</Pcs>{`${c.overageCents ? ` · ${peso(c.overageCents)}` : ''}`}</>} tone={c.overagePcs ? 'text-emerald-700' : ''} />
          </div>
          <Table className="mt-4" head={['Item', 'In system', 'Counted', 'Difference']}>
            {c.lines.map((l: any) => {
              const d = l.variancePcs;
              return (
                <tr key={l.itemId}>
                  <td className="td font-medium">{l.name}</td>
                  <td className="td num"><BoxPcs pcs={l.systemPcs} per={l.pcsPerBox} /></td>
                  <td className="td num"><BoxPcs pcs={l.countedPcs} per={l.pcsPerBox} /></td>
                  <td className={`td num font-medium ${d < 0 ? 'text-red-600' : d > 0 ? 'text-emerald-700' : 'text-ink-400'}`}>{d === 0 ? 'OK' : <Pcs>{d > 0 ? '+' : '−'}{num(Math.abs(d))}</Pcs>}</td>
                </tr>);
            })}
          </Table>
          <p className="mt-3 text-xs text-ink-500">Only the items listed here were counted. After this count the stock on hand of these items is the “Counted” quantity; the difference is booked in the stock card as an adjustment.</p>
          <div className="mt-10 grid grid-cols-3 gap-10 text-sm text-ink-500"><div className="border-t border-ink-400 pt-1">Counted by</div><div className="border-t border-ink-400 pt-1">Witnessed by</div><div className="border-t border-ink-400 pt-1">Approved by (sub-admin)</div></div>
          <div className="mt-4 hidden text-xs text-ink-500 print:block">Printed {fmtDateTime(new Date().toISOString())}</div>
        </Card>
      </>
    )}</Async>
  );
}
