'use client';
import { useParams } from 'next/navigation';
import { Suspense } from 'react';
import { useApi } from '@/lib/api';
import { Async, Loading, Notice, PageHeader } from '@/components/ui';
import { PicklistForm } from '@/components/PicklistForm';

export default function EditPicklist() {
  const { id } = useParams<{ id: string }>();
  const st = useApi<any>(`picklists/${id}`);
  return (
    <Async state={st}>{(p) => (
      <>
        <PageHeader title={`Edit ${p.number}`} sub={p.revision ? `Revision ${p.revision}` : undefined} />
        {p.status === 'CANCELLED'
          ? <Notice tone="red">A cancelled picklist cannot be edited.</Notice>
          : <Suspense fallback={<Loading />}><PicklistForm picklist={p} /></Suspense>}
      </>
    )}</Async>
  );
}
