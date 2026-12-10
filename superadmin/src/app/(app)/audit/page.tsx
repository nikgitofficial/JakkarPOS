'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { qs, useApi } from '@/lib/api';
import { fmtDateTime } from '@/lib/format';
import type { AuditRow, Paged } from '@/lib/types';
import { Badge, Card, DataTable, PageHeader, Pagination, inputCls, useDebounced, type Column } from '@/components/ui';
import { ACTIONS, actionTone, DetailsText } from '@/components/audit';

export default function AuditPage() {
  const [search, setSearch] = useState(''); const [action, setAction] = useState(''); const [page, setPage] = useState(1);
  const dSearch = useDebounced(search.trim());
  useEffect(() => setPage(1), [dSearch, action]);
  const { data, error, loading, reload } = useApi<Paged<AuditRow>>(`audit-logs${qs({ search: dSearch, action, page, pageSize: 50 })}`);

  const cols: Column<AuditRow>[] = [
    { header: 'When', cell: (r) => <span className="whitespace-nowrap text-xs">{fmtDateTime(r.created_at)}</span> },
    { header: 'Action', cell: (r) => <Badge tone={actionTone(r.action)}>{r.action}</Badge> },
    { header: 'Actor', cell: (r) => <div className="break-all text-xs">{r.actor_email}<div className="text-slate-400">{r.actor_role}</div></div> },
    { header: 'Target', cell: (r) => r.target_email ? (r.target_id ? <Link className="break-all text-xs text-brand-600 hover:underline" href={`/accounts/${r.target_id}`}>{r.target_email}</Link> : <span className="break-all text-xs">{r.target_email}</span>) : '—' },
    { header: 'Details', hideOnMobile: true, cell: (r) => <DetailsText details={r.details} /> },
  ];

  return (
    <>
      <PageHeader title="Audit log" subtitle="Every administrative action" />
      <Card>
        <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-2">
          <input aria-label="Search" placeholder="Search actor or target email" className={inputCls} value={search} onChange={(e) => setSearch(e.target.value)} />
          <select aria-label="Action" className={inputCls} value={action} onChange={(e) => setAction(e.target.value)}>
            <option value="">All actions</option>{ACTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>
        <DataTable columns={cols} rows={data?.items} rowKey={(r) => String(r.id)} loading={loading} error={error} onRetry={reload} emptyTitle="No audit entries" emptyHint="Nothing matches these filters." />
        {data && <Pagination {...data} onPage={setPage} />}
      </Card>
    </>
  );
}
