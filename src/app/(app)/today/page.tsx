import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Spinner } from '@/components/ui';
import { Today } from './today';
export const metadata: Metadata = { title: 'บรอดแคสต์วันนี้' };
export default function Page() { return <Suspense fallback={<Spinner />}><Today /></Suspense>; }
