'use client';
import dynamic from 'next/dynamic';
import { useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useState } from 'react';
import { useApi } from '@/lib/api';
import { ago, fmtTime, peso, todayYmd } from '@/lib/format';
import { Async, Card, Empty, Loading, Skeleton, PageHeader, Notice, Stat } from '@/components/ui';
import type { MapMarker } from '@/components/LeafMap';

const LeafMap = dynamic(() => import('@/components/LeafMap'), { ssr: false, loading: () => <Skeleton className="h-[480px] w-full rounded-xl" /> });
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const COLORS = { moving: '#16a34a', online: '#2563eb', offline: '#94a3b8' };
const state = (v: any) => (v.moving ? 'moving' : v.online ? 'online' : 'offline') as keyof typeof COLORS;

export default function Tracking() { return <Suspense fallback={<Loading />}><TrackingInner /></Suspense>; }

function TrackingInner() {
  const [tab, setTab] = useState<'live' | 'route'>(useSearchParams().get('userId') ? 'route' : 'live');
  return (
    <>
      <PageHeader title="Map tracking" sub="Where your vans are, and where they have been." />
      <div className="mb-4 flex gap-1 border-b border-ink-200">{([['live', 'Live map'], ['route', 'Route history']] as const).map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${tab === k ? 'border-brand-600 text-brand-700' : 'border-transparent text-ink-500 hover:text-ink-800'}`}>{l}</button>)}</div>
      {tab === 'live' ? <Live /> : <Suspense fallback={<Loading />}><RouteTab /></Suspense>}
    </>
  );
}

function Live() {
  const st = useApi<any[]>('tracking/live', undefined, { refreshMs: 15000 });
  const [sel, setSel] = useState<string | null>(null);
  const markers: MapMarker[] = useMemo(() => (st.data ?? []).filter((v) => v.position).map((v) => ({
    id: v.userId, lat: v.position.lat, lng: v.position.lng, color: COLORS[state(v)], radius: 10, label: `${v.vanNumber} · ${v.salesman}`,
    popup: `<b>${esc(v.vanNumber)}</b> · ${esc(v.salesman)}<br/>${esc(v.plateNumber)} · ${esc(v.route)}<br/>Last seen ${esc(ago(v.position.recordedAt))}${v.position.batteryPct != null ? `<br/>Battery ${esc(v.position.batteryPct)}%` : ''}<br/>Sales today: ${esc(v.salesToday)} (${esc(peso(v.totalTodayCents))})`,
  })), [st.data]);
  return (
    <Async state={st}>{(vans: any[]) => vans.length === 0 ? <Card><Empty title="No approved vans yet" hint="Vans appear here once the super admin approves them." /></Card> : (
      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-4 text-xs text-ink-600">
            {(['moving', 'online', 'offline'] as const).map((k) => <span key={k} className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-full" style={{ background: COLORS[k] }} />{k[0]!.toUpperCase() + k.slice(1)}</span>)}
            <span className="text-ink-400">Auto-refreshes every 15 seconds</span>
          </div>
          <LeafMap markers={markers} focusId={sel} fitKey="live" onSelect={setSel} />
        </div>
        <Card pad={false} title={`Vans (${vans.length})`}>
          <ul className="max-h-[480px] divide-y divide-ink-100 overflow-y-auto">
            {vans.map((v) => (
              <li key={v.userId}><button onClick={() => setSel(v.userId)} disabled={!v.position} className={`block w-full px-4 py-3 text-left hover:bg-ink-50 disabled:opacity-60 ${sel === v.userId ? 'bg-brand-50' : ''}`}>
                <div className="flex items-center justify-between"><span className="font-medium">{v.vanNumber}</span><span className="inline-flex items-center gap-1.5 text-xs"><span className="h-2.5 w-2.5 rounded-full" style={{ background: COLORS[state(v)] }} />{state(v)}</span></div>
                <div className="text-sm text-ink-600">{v.salesman}</div>
                <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-ink-500"><span>{v.position ? `Seen ${ago(v.position.recordedAt)}` : 'No location yet'}</span>{v.position?.batteryPct != null && <span>🔋 {v.position.batteryPct}%</span>}<span>{v.salesToday} sales · {peso(v.totalTodayCents)}</span></div>
              </button></li>))}
          </ul>
        </Card>
      </div>)}</Async>
  );
}

function RouteTab() {
  const sp = useSearchParams();
  const users = useApi<any>('users', { pageSize: 200, approval: 'APPROVED' });
  const [userId, setUserId] = useState(sp.get('userId') ?? ''); const [date, setDate] = useState(todayYmd());
  const st = useApi<any>(userId ? 'tracking/route' : null, { userId, date });
  const d = st.data;
  const { markers, line } = useMemo(() => {
    const m: MapMarker[] = []; const pts: [number, number][] = (d?.points ?? []).map((p: any) => [p.lat, p.lng]);
    if (pts.length) {
      m.push({ id: 'start', lat: pts[0]![0], lng: pts[0]![1], color: '#16a34a', radius: 9, label: `Start ${fmtTime(d.points[0].at)}`, popup: `<b>Start</b><br/>${esc(fmtTime(d.points[0].at))}` });
      const l = pts.length - 1; m.push({ id: 'end', lat: pts[l]![0], lng: pts[l]![1], color: '#dc2626', radius: 9, label: `Last seen ${fmtTime(d.points[l].at)}`, popup: `<b>End / last ping</b><br/>${esc(fmtTime(d.points[l].at))}` });
    }
    for (const s of d?.stops ?? []) if (s.lat != null && s.lng != null) m.push({ id: 'sale' + s.saleId, lat: s.lat, lng: s.lng, color: s.status === 'VOIDED' ? '#94a3b8' : '#f59e0b', radius: 7, label: s.invoice, popup: `<b>${esc(s.invoice)}</b>${s.status === 'VOIDED' ? ' (voided)' : ''}<br/>${esc(s.customer || 'Walk-in')}<br/>${esc(peso(s.totalCents))} · ${esc(fmtTime(s.at))}` });
    return { markers: m, line: { points: pts } };
  }, [d]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label><span className="label">Van</span><select className="input !w-auto min-w-[12rem]" value={userId} onChange={(e) => setUserId(e.target.value)}><option value="">Select van…</option>{(users.data?.items ?? []).map((u: any) => <option key={u.id} value={u.id}>{u.van.vanNumber} · {u.van.salesmanName}</option>)}</select></label>
        <label><span className="label">Date</span><input type="date" className="input !w-auto" value={date} max={todayYmd()} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
      </div>
      {!userId ? <Card><Empty title="Pick a van and a date" hint="You will see its path, stops and distance." /></Card> : st.error && !d ? <Notice tone="red">{st.error}</Notice> : st.loading && !d ? <Loading /> : d && (<>
        <div className="grid grid-cols-3 gap-3"><Stat label="Distance" value={`${d.distanceKm} km`} /><Stat label="GPS points" value={d.points.length} /><Stat label="Sale stops" value={d.stops.length} /></div>
        {d.points.length === 0 && <Notice tone="amber">No GPS points were recorded for {d.vanNumber} on {d.date}.</Notice>}
        <LeafMap markers={markers} line={line} fitKey={`${userId}${date}`} />
        <div className="flex flex-wrap gap-4 text-xs text-ink-600"><span><b className="text-emerald-600">●</b> Start</span><span><b className="text-red-600">●</b> End</span><span><b className="text-amber-500">●</b> Sale stop</span><span><b className="text-ink-400">●</b> Voided sale</span></div>
      </>)}
    </div>
  );
}
