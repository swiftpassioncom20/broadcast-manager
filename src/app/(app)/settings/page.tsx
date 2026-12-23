import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Spinner } from '@/components/ui';
import { SettingsPage } from './settings';
export const metadata: Metadata = { title: 'ตั้งค่าระบบ' };
export default function Page() { return <Suspense fallback={<Spinner />}><SettingsPage /></Suspense>; }
