'use client';
import Link from 'next/link';
import { useState } from 'react';
import { api, useApi } from '@/lib/api';
import { useRouter } from 'next/navigation';
import { Async, Badge, Card, Confirm, Empty, Field, Modal, PageHeader, Table, useToast, Notice } from '@/components/ui';

export default function PriceLists() {
  const st = useApi<any[]>('price-lists'); const toast = useToast(); const router = useRouter();
  const [open, setOpen] = useState(false); const [name, setName] = useState(''); const [err, setErr] = useState(''); const [del, setDel] = useState<any>(null);
  async function create() { setErr(''); try { const r = await api('price-lists', { method: 'POST', body: { name } }); router.push(`/price-lists/${r.id}`); } catch (e: any) { setErr(e.message); } }
  async function remove() { try { await api(`price-lists/${del.id}`, { method: 'DELETE' }); toast.ok('Price list deleted'); setDel(null); st.reload(); } catch (e: any) { toast.err(e.message); setDel(null); } }
  return (
    <>
      <PageHeader title="Price lists" sub="Give different vans different prices. Items without an override use the catalog price."><button className="btn-primary" onClick={() => setOpen(true)}>+ New price list</button></PageHeader>
      <Card pad={false}>
        <Async state={st}>{(d: any[]) => d.length === 0 ? <Empty title="No price lists yet" hint="All vans use catalog prices until you create one." /> : (
          <Table head={['Name', 'Overrides', 'Vans using it', '']}>
            {d.map((p) => (
              <tr key={p.id}><td className="td font-medium"><Link className="link" href={`/price-lists/${p.id}`}>{p.name}</Link> {p.isDefault && <Badge tone="blue">Default</Badge>}</td><td className="td">{p.itemCount}</td><td className="td">{p.vanCount}</td>
                <td className="td text-right"><Link href={`/price-lists/${p.id}`} className="btn-secondary btn-sm">Edit prices</Link>{!p.isDefault && <button className="btn-ghost btn-sm ml-1 text-red-600" onClick={() => setDel(p)}>Delete</button>}</td></tr>
            ))}
          </Table>
        )}</Async>
      </Card>
      <Modal open={open} onClose={() => setOpen(false)} title="New price list" footer={<><button className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button><button className="btn-primary" disabled={name.trim().length < 2} onClick={create}>Create</button></>}>
        <Field label="Name"><input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Wholesale" /></Field>{err && <div className="mt-3"><Notice tone="red">{err}</Notice></div>}
      </Modal>
      <Confirm open={!!del} danger title="Delete price list?" text={<>Delete “{del?.name}”? Vans using it go back to catalog prices.</>} confirmLabel="Delete" onConfirm={remove} onClose={() => setDel(null)} />
    </>
  );
}
