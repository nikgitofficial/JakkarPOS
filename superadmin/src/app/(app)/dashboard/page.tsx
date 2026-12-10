'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useApi } from '@/lib/api';
import { money } from '@/lib/format';
import type { Stats } from '@/lib/types';
import { ErrorState, Loading, PageHeader } from '@/components/ui';

function Stat({ label, value, href, tone = 'text-slate-900', note }: { label: string; value: ReactNode; href?: string; tone?: string; note?: string }) {
  const body = (
    <div className={`h-full rounded-xl border border-slate-200 bg-white p-4 shadow-sm ${href ? 'transition hover:border-brand-500 hover:shadow' : ''}`}>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-2 text-2xl font-semibold tabular-nums ${tone}`}>{value}</p>
      {note && <p className="mt-1 text-xs text-slate-500">{note}</p>}
      {href && <p className="mt-2 text-xs font-medium text-brand-600">Review →</p>}
    </div>
  );
  return href ? <Link href={href}>{body}</Link> : body;
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="mb-8">
    <h2 className="mb-3 text-sm font-semibold text-slate-700">{title}</h2>
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">{children}</div>
  </section>
);

export default function Dashboard() {
  const { data, error, loading, reload } = useApi<Stats>('stats');
  return (
    <>
      <PageHeader title="Dashboard" subtitle="Platform overview" />
      {loading && !data ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : data && (
        <>
          <Group title="Awaiting approval">
            <Stat label="Pending sub-admins" value={data.accounts.pending_sub_admins} href="/approvals?tab=SUB_ADMIN" tone={data.accounts.pending_sub_admins ? 'text-amber-600' : undefined} />
            <Stat label="Pending users" value={data.accounts.pending_users} href="/approvals?tab=USER" tone={data.accounts.pending_users ? 'text-amber-600' : undefined} />
          </Group>
          <Group title="Accounts">
            <Stat label="Active sub-admins" value={data.accounts.sub_admins} />
            <Stat label="Users" value={data.accounts.users} note="Approved van users" />
            <Stat label="Disabled" value={data.accounts.disabled} />
          </Group>
          <Group title="Subscriptions">
            <Stat label="Active" value={data.subscriptions.active} tone="text-emerald-600" />
            <Stat label="Expiring soon" value={data.subscriptions.expiring_soon} tone="text-amber-600" />
            <Stat label="Expired / none" value={data.subscriptions.expired_or_none} tone="text-red-600" />
          </Group>
          <Group title="Sales">
            <Stat label="Sales today" value={money(data.salesToday.totalCents)} note={`${data.salesToday.count} completed sale${data.salesToday.count === 1 ? '' : 's'} (Manila time)`} />
          </Group>
        </>
      )}
    </>
  );
}
