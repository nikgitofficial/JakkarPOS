'use client';
import { Pcs } from '@/components/Unit';
import Link from 'next/link';
import { useState } from 'react';
import { useApi } from '@/lib/api';
import { ago, num, peso } from '@/lib/format';
import { Async, Badge, Card, Empty, PageHeader, Table, useToast } from '@/components/ui';
import { WarehouseModal } from '@/components/WarehouseModal';

export default function Warehouses() {
  const st = useApi<any>('warehouses'); const toast = useToast();
  const [edit, setEdit] = useState<any | 'new' | null>(null);
  return (
    <>
      <PageHeader title="Warehouses" sub="Where your stock is kept. Vans are loaded from a warehouse and unloaded back into one.">
        <Link href="/inventory" className="btn-secondary">Inventory overview</Link>
        <button className="btn-primary" onClick={() => setEdit('new')}>+ New warehouse</button>
      </PageHeader>
      <Card pad={false}>
        <Async state={st}>{(d) => d.items.length === 0 ? <Empty title="No warehouses yet" /> : (
          <Table head={['Warehouse', 'Address', 'Items in stock', 'Total pcs', 'Value (cost)', 'Last movement', '']}>
            {d.items.map((w: any) => (
              <tr key={w.id} className={w.isActive ? 'hover:bg-ink-50' : 'opacity-60'}>
                <td className="td"><Link href={`/warehouses/${w.id}`} className="link">{w.name}</Link>{w.code && <span className="ml-1.5 text-xs text-ink-500">{w.code}</span>}
                  <div className="mt-0.5 flex gap-1">{w.isDefault && <Badge tone="blue">Default</Badge>}{!w.isActive && <Badge>Inactive</Badge>}</div></td>
                <td className="td text-ink-600">{w.address || '—'}</td>
                <td className="td num">{num(w.itemCount)}</td>
                <td className="td num font-medium"><Pcs>{num(w.totalPcs)}</Pcs></td>
                <td className="td num">{peso(w.costValueCents)}</td>
                <td className="td text-ink-500">{w.lastMovementAt ? ago(w.lastMovementAt) : 'never'}</td>
                <td className="td whitespace-nowrap text-right">
                  <Link href={`/inventory/receive?warehouseId=${w.id}`} className="btn-secondary btn-sm">Receive</Link>{' '}
                  <button className="btn-ghost btn-sm" onClick={() => setEdit(w)}>Edit</button>
                </td>
              </tr>
            ))}
          </Table>
        )}</Async>
      </Card>
      {edit && <WarehouseModal w={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); st.reload(); toast.ok('Warehouse saved'); }} />}
    </>
  );
}
