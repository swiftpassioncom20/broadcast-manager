import '@fontsource/line-seed-sans-th/400.css';
import '@fontsource/line-seed-sans-th/700.css';
import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = { title: { default: 'Broadcast Manager', template: '%s · Broadcast Manager' }, description: 'ระบบจัดการบรอดแคสต์ส่วนกลาง', icons: '/icon.svg', robots: { index: false, follow: false } };
export const viewport: Viewport = { themeColor: '#0f1f52', width: 'device-width', initialScale: 1 };
export default function Root({ children }: { children: React.ReactNode }) { return <html lang="th"><body>{children}</body></html>; }
