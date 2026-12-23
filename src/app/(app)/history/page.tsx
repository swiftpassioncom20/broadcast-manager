import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Spinner } from '@/components/ui';
import { HistoryPage } from './history';
export const metadata: Metadata = { title: 'ประวัติการบรอด' };
export default function Page() { return <Suspense fallback={<Spinner />}><HistoryPage /></Suspense>; }
