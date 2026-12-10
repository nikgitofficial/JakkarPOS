'use client';
import { Suspense } from 'react';
import { Loading, PageHeader } from '@/components/ui';
import { PicklistForm } from '@/components/PicklistForm';

export default function NewPicklist() {
  return (<><PageHeader title="New picklist" /><Suspense fallback={<Loading />}><PicklistForm /></Suspense></>);
}
