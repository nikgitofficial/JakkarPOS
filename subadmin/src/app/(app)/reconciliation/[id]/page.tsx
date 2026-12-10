'use client';
import { Pcs, BoxPcs } from '@/components/Unit';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, useApi } from '@/lib/api';
import { fmtDateTime, num, peso } from '@/lib/format';
import { CashDiff, CashReceived, RemitBreakdown, Tot } from '@/components/Remittance';
import { Async, Card, Confirm, Field, Modal, Notice, PageHeader, Spinner, Table, useToast } from '@/components/ui';
import { ReconBadge, ReconcileCount, countLines, countTotals, type CountRow, type CountState } from '@/components/ReconcileCount';
import { WarehouseSelect, useWarehouses } from '@/components/Warehouse';

export default function ReconciliationDetail() {
  const { id } = useParams<{ id: string }>();
  const st = useApi<any>(`reconciliations/${id}`); const toast = useToast();
  const [review, setReview] = useState(false); const [reject, setReject] = useState(false);
  return (
    <Async state={st}>{(r) => {
      const pending = r.status === 'PENDING'; const van = r.van ?? {};
      return (
        <>
          <PageHeader title={r.number} sub={<span className="inline-flex items-center gap-2"><ReconBadge s={r.status} /><span>{r.vanNumber} · {r.salesman}</span></span>}>
            <Link href="/reconciliation" className="btn-secondary">← All remittances</Link>
            {pending && <button className="btn-danger" onClick={() => setReject(true)}>Reject</button>}
            {pending && <button className="btn-primary" onClick={() => setReview(true)}>Review &amp; approve</button>}
            <button className="btn-secondary" onClick={() => window.print()}>Print</button>
          </PageHeader>
          {pending && <div className="no-print mb-4"><Notice tone="amber"><b>Waiting for your approval.</b> {r.remittance ? 'Count the cash and the stock first. ' : ''}The van stock has not changed yet. Approving corrects the van to the counted quantities and unloads the items marked “Unload to warehouse”.</Notice></div>}
          {r.status === 'REJECTED' && <div className="no-print mb-4"><Notice tone="red">Rejected{r.reviewNote ? `: ${r.reviewNote}` : ''}. The van stock was not changed{r.remittance ? ', and its sales go into the next remittance' : ''}.</Notice></div>}
          <Card className="print-area">
            <div className="mb-4 flex flex-wrap justify-between gap-4">
              <div>
                <div className="text-xs uppercase tracking-wide text-ink-500">{r.remittance ? 'Van remittance & reconciliation' : 'Van reconciliation'}</div>
                <div className="text-2xl font-semibold">{r.number}</div>
                <div className="mt-1 text-sm font-medium">{r.status === 'COMPLETED' ? 'COMPLETED' : r.status === 'PENDING' ? 'AWAITING APPROVAL' : r.status}</div>
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                <dt className="text-ink-500">Van no.</dt><dd>{van.vanNumber ?? r.vanNumber ?? '—'}</dd>
                <dt className="text-ink-500">Plate no.</dt><dd>{van.plateNumber || '—'}</dd>
                <dt className="text-ink-500">Salesman</dt><dd>{r.salesman}</dd>
                <dt className="text-ink-500">Route</dt><dd>{van.route || '—'}</dd>
                <dt className="text-ink-500">Counted by</dt><dd>{r.submittedBy === 'USER' ? 'Salesman (mobile app)' : 'Sub-admin'}</dd>
                <dt className="text-ink-500">Submitted</dt><dd>{fmtDateTime(r.createdAt)}</dd>
                {r.completedAt && <><dt className="text-ink-500">{r.status === 'COMPLETED' ? 'Completed' : 'Closed'}</dt><dd>{fmtDateTime(r.completedAt)}</dd></>}
              </dl>
            </div>
            {r.note && <p className="mb-1 text-sm"><b>Salesman note:</b> {r.note}</p>}
            {r.reviewNote && r.status === 'COMPLETED' && <p className="mb-1 text-sm"><b>Review note:</b> {r.reviewNote}</p>}
            {r.remittance && (
              <div className="mb-5 mt-3">
                <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Tot label="Total sales" v={peso(r.remittance.totalCents)} />
                  <Tot label="Cash expected" v={peso(r.remittance.expectedCashCents)} />
                  <Tot label={r.remittance.receivedCashCents != null ? 'Cash received' : 'Cash declared'} v={r.remittance.receivedCashCents != null ? peso(r.remittance.receivedCashCents) : r.remittance.declaredCashCents != null ? peso(r.remittance.declaredCashCents) : '—'} />
                  <Tot label="Cash short / over" v={<CashDiff cents={r.status === 'PENDING' || r.status === 'COMPLETED' ? r.remittance.differenceCents : null} />} />
                </div>
                <RemitBreakdown m={r.remittance} />
              </div>
            )}
            <h3 className="mt-4 text-sm font-semibold">Stock left in the van</h3>
            {r.stockValue && r.lines.length > 0 && (
              <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Tot label="Value of stock left" v={peso(r.stockValue.countedCents)} />
                <Tot label="Value unloaded" v={peso(r.stockValue.returnCents)} />
                <Tot label="Value kept on van" v={peso(r.stockValue.keepCents)} />
                <Tot label="Value of stock short" v={peso(r.stockValue.shortageCents)} tone={r.stockValue.shortageCents ? 'text-red-600' : ''} />
              </div>
            )}
            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Tot label="Counted" v={<Pcs>{num(r.countedPcs)}</Pcs>} />
              <Tot label={r.warehouse ? `Unloaded to ${r.warehouse.name}` : 'Unloaded to warehouse'} v={<Pcs>{num(r.returnPcs)}</Pcs>} />
              <Tot label="Shortage" v={<Pcs>−{num(r.shortagePcs)}</Pcs>} tone={r.shortagePcs ? 'text-red-600' : ''} />
              <Tot label="Overage" v={<Pcs>+{num(r.overagePcs)}</Pcs>} tone={r.overagePcs ? 'text-emerald-700' : ''} />
            </div>
            <Table className="mt-4" head={[r.status === 'COMPLETED' ? 'Item (system at approval)' : 'Item (system at count)', 'In system', 'Counted', 'Difference', 'Price', 'Value left', 'Left stock']}>
              {r.lines.map((l: any) => {
                const sys = l.systemPcs ?? l.expectedPcs; const d = l.variancePcs;
                return (
                  <tr key={l.itemId}>
                    <td className="td font-medium">{l.name}</td>
                    <td className="td num"><BoxPcs pcs={sys} per={l.pcsPerBox} /></td>
                    <td className="td num"><BoxPcs pcs={l.countedPcs} per={l.pcsPerBox} /></td>
                    <td className={`td num font-medium ${d < 0 ? 'text-red-600' : d > 0 ? 'text-emerald-700' : 'text-ink-400'}`}>{d === 0 ? 'OK' : <Pcs>{d > 0 ? '+' : '−'}{num(Math.abs(d))}</Pcs>}</td>
                    <td className="td num">{l.priceCents == null ? '—' : <>{peso(l.priceCents)} /pc{l.pcsPerBox > 1 && <div className="text-xs text-ink-500">{peso(l.boxPriceCents)} /box</div>}</>}</td>
                    <td className="td num">{l.valueCents == null ? '—' : peso(l.valueCents)}</td>
                    <td className="td">{l.action === 'RETURN' ? (r.warehouse ? `Unloaded to ${r.warehouse.name}` : 'Unloaded to warehouse') : 'Kept on van'}</td>
                  </tr>);
              })}
            </Table>
            <div className="mt-10 grid grid-cols-3 gap-10 text-sm text-ink-500"><div className="border-t border-ink-400 pt-1">{r.remittance ? 'Remitted by (salesman)' : 'Counted by (salesman)'}</div><div className="border-t border-ink-400 pt-1">Checked by (warehouse)</div><div className="border-t border-ink-400 pt-1">{r.remittance ? 'Cash received by' : 'Approved by (sub-admin)'}</div></div>
            <div className="mt-4 hidden text-xs text-ink-500 print:block">Printed {fmtDateTime(new Date().toISOString())}</div>
          </Card>
          {review && <ReviewModal r={r} onClose={() => setReview(false)} onDone={() => { setReview(false); st.reload(); toast.ok(r.remittance ? 'Approved. Cash recorded and van stock updated.' : 'Approved. Van stock updated.'); }} />}
          {reject && <RejectModal id={id} onClose={() => setReject(false)} onDone={() => { setReject(false); st.reload(); toast.ok('Count rejected'); }} />}
        </>
      );
    }}</Async>
  );
}

function ReviewModal({ r, onClose, onDone }: { r: any; onClose: () => void; onDone: () => void }) {
  const rows: CountRow[] = r.lines.map((l: any) => ({ itemId: l.itemId, name: l.name, pcsPerBox: l.pcsPerBox, expectedPcs: l.expectedPcs }));
  const [state, setState] = useState<CountState>(() => Object.fromEntries(r.lines.map((l: any) => [l.itemId, { counted: l.countedPcs, action: l.action }])));
  const [note, setNote] = useState(r.reviewNote ?? ''); const [ask, setAsk] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const [cash, setCash] = useState<number | null>(null);
  const whs = useWarehouses(); const [warehouseId, setWarehouseId] = useState('');
  useEffect(() => { if (!warehouseId && whs.def) setWarehouseId(whs.def.id); }, [whs.def, warehouseId]);
  useEffect(() => setErr(''), [state, cash]);
  const t = countTotals(rows, state);
  async function go() {
    setBusy(true); setErr('');
    try { await api(`reconciliations/${r.id}/confirm`, { method: 'POST', body: { note: note.trim() || undefined, lines: countLines(state), cashReceivedCents: r.remittance ? cash : undefined, warehouseId: warehouseId || undefined } }); onDone(); }
    catch (e: any) { setErr(e.message); setAsk(false); setBusy(false); }
  }
  return (
    <>
      <Modal open onClose={onClose} wide title={`Review ${r.number}`} footer={<><button className="btn-secondary" onClick={onClose}>Close</button><button className="btn-primary" disabled={!!r.remittance && cash === null} onClick={() => setAsk(true)}>Approve…</button></>}>
        {r.remittance && <div className="mb-3"><CashReceived value={cash} onChange={setCash} expected={r.remittance.expectedCashCents} declared={r.remittance.declaredCashCents} /></div>}
        {rows.length > 0 && <div className="-mx-5 mb-3 border-y border-ink-100">
          <ReconcileCount rows={rows} state={state} onChange={setState} />
        </div>}
        {t.ret > 0 && <Field label="Unload into warehouse" className="mb-3"><WarehouseSelect list={whs.all} value={warehouseId} onChange={setWarehouseId} /></Field>}
        <p className="mb-3 text-xs text-ink-500">The “In system” quantity is what the van showed when the salesman counted. Sales made since then are taken into account when you approve: the van is corrected to the counted quantity.</p>
        <Field label="Review note"><input className="input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" /></Field>
        {err && <div className="mt-3"><Notice tone="red">{err}</Notice></div>}
      </Modal>
      <Confirm open={ask} busy={busy} title={r.remittance ? 'Approve this remittance?' : 'Approve this count?'} confirmLabel="Approve" onConfirm={go} onClose={() => setAsk(false)}
        text={`${r.remittance ? `Cash received: ${peso(cash ?? 0)} of ${peso(r.remittance.expectedCashCents)} expected. ` : ''}This unloads ${num(t.ret)} pcs from the van into ${whs.all.find((w) => w.id === warehouseId)?.name ?? 'the warehouse'}, keeps ${num(t.keep)} pcs on the van, and records ${num(t.short)} pcs short and ${num(t.over)} pcs over. The van inventory changes right away.`} />
    </>
  );
}

function RejectModal({ id, onClose, onDone }: { id: string; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  async function go() { setBusy(true); setErr(''); try { await api(`reconciliations/${id}/reject`, { method: 'POST', body: { reason: reason.trim() } }); onDone(); } catch (e: any) { setErr(e.message); setBusy(false); } }
  return (
    <Modal open onClose={onClose} title="Reject this count" footer={<><button className="btn-secondary" onClick={onClose}>Cancel</button><button className="btn-danger" disabled={busy || reason.trim().length < 3} onClick={go}>{busy && <Spinner />}Reject</button></>}>
      <Field label="Reason *" hint="The salesman sees this on their phone and can count again."><input className="input" maxLength={200} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      {err && <div className="mt-3"><Notice tone="red">{err}</Notice></div>}
    </Modal>
  );
}
