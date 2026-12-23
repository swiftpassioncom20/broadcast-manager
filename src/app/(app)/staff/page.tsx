import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Spinner } from '@/components/ui';
import { StaffPage } from './staff';
export const metadata: Metadata = { title: 'จัดการพนักงาน' };
export default function Page() { return <Suspense fallback={<Spinner />}><StaffPage /></Suspense>; }
