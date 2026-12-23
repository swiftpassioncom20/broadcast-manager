import type { Metadata } from 'next';
import { SetupNotice } from '@/components/setup-notice';
import { isConfigured } from '@/lib/supabase-server';
import { LoginForm } from './form';

export const metadata: Metadata = { title: 'เข้าสู่ระบบ' };
export const dynamic = 'force-dynamic';
export default function Page() { return isConfigured() ? <LoginForm /> : <SetupNotice />; }
