import { redirect } from 'next/navigation';
import { SetupNotice } from '@/components/setup-notice';
import { Blocked, Shell } from '@/components/shell';
import { isConfigured, serverClient } from '@/lib/supabase-server';
import type { AppData } from '@/components/app-context';
import type { Category, Profile, Settings } from '@/lib/types';

export const dynamic = 'force-dynamic';
export default async function Layout({ children }: { children: React.ReactNode }) {
  if (!isConfigured()) return <SetupNotice />;
  const sb = await serverClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) redirect('/login');
  const [p, c, s] = await Promise.all([sb.from('profiles').select('*').order('full_name'), sb.from('categories').select('*').order('sort_order'), sb.from('settings').select('key,value')]);
  if (p.error || c.error || s.error) return <Blocked title="เชื่อมต่อฐานข้อมูลได้ แต่ยังอ่านตารางไม่ได้" body="ตรวจว่ารันไฟล์ supabase/setup-all.sql ในโปรเจกต์ Supabase นี้ครบแล้ว" />;
  const me = (p.data as Profile[]).find((x) => x.id === user.id);
  if (!me) return <Blocked title="บัญชีนี้ยังไม่ได้รับสิทธิ์ใช้งาน" body="ติดต่อเจ้าของระบบให้เพิ่มคุณในหน้าจัดการพนักงาน" />;
  if (!me.is_active) return <Blocked title="บัญชีนี้ถูกระงับ" body="ติดต่อเจ้าของระบบหากต้องการกลับมาใช้งาน" />;
  const initial: AppData = { me, staff: p.data as Profile[], categories: c.data as Category[], settings: Object.fromEntries((s.data ?? []).map((x) => [x.key, x.value])) as unknown as Settings };
  return <Shell initial={initial}>{children}</Shell>;
}
