import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Spinner } from '@/components/ui';
import { CalendarPage } from './calendar';
export const metadata: Metadata = { title: 'ปฏิทินบรอดแคสต์' };
export default function Page() { return <Suspense fallback={<Spinner />}><CalendarPage /></Suspense>; }
