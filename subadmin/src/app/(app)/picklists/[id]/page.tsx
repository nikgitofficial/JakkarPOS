'use client';
import { Pcs, Boxes } from '@/components/Unit';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { fmtDateTime, num } from '@/lib/format';
import { Async, Card, Confirm, Notice, PageHeader, StatusBadge, Table, useToast } from '@/components/ui';

type Act = 'for-delivery' | 'load' | 'cancel';

export default function PicklistDetail() {
  const { id } = useParams<{ id: string }>();
  const st = useApi<any>(`picklists/${id}`); const toast = useToast();
  const [act, setAct] = useState<Act | null>(null); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  async function run() {
    setBusy(true); setErr('');
    try {
      await api(`picklists/${id}/${act}`, { method: 'POST', body: {} });
      toast.ok(act === 'load' ? 'Loaded to van. Van inventory updated.' : act === 'for-delivery' ? 'Marked for delivery.' : 'Picklist cancelled');
      setAct(null); st.reload();
    } catch (e: any) { setErr(e.message); setAct(null); } finally { setBusy(false); }
  }
  return (
    <Async state={st}>{(p) => {
      const open = p.status === 'DRAFT' || p.status === 'FOR_DELIVERY';
      const isLoad = p.kind === 'LOAD';
      const van = p.van ?? {};
      return (
        <>
          <PageHeader title={p.number} sub={<span className="inline-flex gap-2"><StatusBadge s={p.kind} /><StatusBadge s={p.status} />{p.revision > 0 && <span className="text-ink-500">Rev {p.revision}</span>}</span>}>
            <Link href="/picklists" className="btn-secondary">← All picklists</Link>
            {open && <button className="btn-danger" onClick={() => setAct('cancel')}>Cancel</button>}
            {p.status !== 'CANCELLED' && <Link href={`/picklists/${id}/edit`} className="btn-secondary">{p.status === 'ISSUED' ? 'Revise' : 'Edit'}</Link>}
            {p.status === 'DRAFT' && <button className="btn-secondary" onClick={() => setAct('for-delivery')}>For delivery</button>}
            {open && <button className="btn-primary" onClick={() => setAct('load')}>{isLoad ? 'Loaded to van' : 'Returned from van'}</button>}
            <button className="btn-secondary" onClick={() => window.print()}>Print</button>
          </PageHeader>
          {err && <div className="no-print mb-4"><Notice tone="red">{err}</Notice></div>}
          {p.status === 'ISSUED' && <div className="no-print mb-4"><Notice tone="blue">Already {isLoad ? 'loaded to' : 'returned from'} the van. Use <b>Revise</b> to correct quantities. Only the difference is applied to the van inventory.</Notice></div>}
          <Card className="print-area">
            <div className="mb-4 flex flex-wrap justify-between gap-4">
              <div>
                <div className="text-xs uppercase tracking-wide text-ink-500">{isLoad ? 'Picklist (load)' : 'Return slip'}</div>
                <div className="text-2xl font-semibold">{p.number}{p.revision > 0 && <span className="ml-2 text-base font-normal text-ink-500">Rev {p.revision}</span>}</div>
                <div className="mt-1 text-sm font-medium">{p.status === 'ISSUED' ? (isLoad ? 'LOADED TO VAN' : 'RETURNED FROM VAN') : p.status.replace(/_/g, ' ')}</div>
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
                <dt className="text-ink-500">{isLoad ? 'From warehouse' : 'To warehouse'}</dt><dd className="font-medium">{p.warehouse ? <Link className="link" href={`/warehouses/${p.warehouse.id}`}>{p.warehouse.name}</Link> : <span className="font-normal text-ink-500">not tracked</span>}</dd>
                <dt className="text-ink-500">Van no.</dt><dd>{van.vanNumber ?? p.vanNumber ?? '—'}</dd>
                <dt className="text-ink-500">Plate no.</dt><dd>{van.plateNumber || '—'}</dd>
                <dt className="text-ink-500">Salesman</dt><dd>{p.salesman}</dd>
                <dt className="text-ink-500">Driver</dt><dd>{van.driver || '—'}</dd>
                <dt className="text-ink-500">Helper</dt><dd>{van.helper || '—'}</dd>
                <dt className="text-ink-500">Route</dt><dd>{van.route || '—'}</dd>
                <dt className="text-ink-500">Created</dt><dd>{fmtDateTime(p.createdAt)}</dd>
                {p.forDeliveryAt && <><dt className="text-ink-500">For delivery</dt><dd>{fmtDateTime(p.forDeliveryAt)}</dd></>}
                {p.issuedAt && <><dt className="text-ink-500">{isLoad ? 'Loaded' : 'Returned'}</dt><dd>{fmtDateTime(p.issuedAt)}</dd></>}
                {p.status === 'ISSUED' && <><dt className="text-ink-500">Salesman</dt><dd>{p.receivedAt ? `Received ${fmtDateTime(p.receivedAt)}` : 'Not yet confirmed'}</dd></>}
                {p.revisedAt && <><dt className="text-ink-500">Last revised</dt><dd>{fmtDateTime(p.revisedAt)}</dd></>}
              </dl>
            </div>
            {p.note && <p className="mb-3 text-sm"><b>Note:</b> {p.note}</p>}
            <Table head={['Item', 'Pcs/box', 'Boxes', 'Pcs', 'Total pcs', 'Checked']}>
              {p.lines.map((l: any) => <tr key={l.itemId}><td className="td">{l.name}</td><td className="td num">{l.pcsPerBox}</td><td className="td num"><Boxes>{l.boxes}</Boxes></td><td className="td num"><Pcs>{l.pcs}</Pcs></td><td className="td num font-medium"><Pcs>{num(l.qtyPcs)}</Pcs></td><td className="td"><span className="inline-block h-4 w-4 border border-ink-400" /></td></tr>)}
              <tr className="font-semibold"><td className="td" colSpan={4}>Total</td><td className="td num"><Pcs>{num(p.lines.reduce((s: number, l: any) => s + l.qtyPcs, 0))}</Pcs></td><td /></tr>
            </Table>
            <div className="mt-10 grid grid-cols-3 gap-10 text-sm text-ink-500"><div className="border-t border-ink-400 pt-1">Prepared by (warehouse)</div><div className="border-t border-ink-400 pt-1">Driver / helper</div><div className="border-t border-ink-400 pt-1">Received by (salesman)</div></div>
            <div className="mt-4 hidden text-xs text-ink-500 print:block">Printed {fmtDateTime(new Date().toISOString())}</div>
          </Card>
          <Confirm open={act !== null} busy={busy} danger={act === 'cancel'}
            title={act === 'load' ? (isLoad ? 'Loaded to van?' : 'Returned from van?') : act === 'for-delivery' ? 'Mark as for delivery?' : 'Cancel this picklist?'}
            confirmLabel={act === 'load' ? 'Confirm' : act === 'for-delivery' ? 'Mark for delivery' : 'Cancel picklist'}
            text={act === 'load' ? (isLoad ? `This takes the stock out of ${p.warehouse?.name ?? 'the default warehouse'} and adds it to the van inventory right away.` : `This takes the stock off the van and puts it back into ${p.warehouse?.name ?? 'the default warehouse'} right away.`) : act === 'for-delivery' ? 'The picklist is being prepared and delivered. The van inventory does not change until you confirm it is loaded.' : 'The picklist will be marked cancelled. Nothing changes on the van.'}
            onConfirm={run} onClose={() => setAct(null)} />
        </>
      );
    }}</Async>
  );
}
