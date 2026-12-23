import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Spinner } from '@/components/ui';
import { Dashboard } from './dashboard';
export const metadata: Metadata = { title: 'ภาพรวม' };
export default function Page() { return <Suspense fallback={<Spinner />}><Dashboard /></Suspense>; }
