import type { Metadata } from 'next';
import { Suspense } from 'react';
import { Spinner } from '@/components/ui';
import { CatalogPage } from './catalog';
export const metadata: Metadata = { title: 'จัดการสินค้าและเพจ' };
export default function Page() { return <Suspense fallback={<Spinner />}><CatalogPage /></Suspense>; }
