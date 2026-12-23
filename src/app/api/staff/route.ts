import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { serverClient } from '@/lib/supabase-server';

const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

async function guard(req: Request) {
  const origin = req.headers.get('origin');
  if (origin && new URL(origin).host !== (req.headers.get('x-forwarded-host') ?? req.headers.get('host'))) return { err: bad('คำขอไม่ถูกต้อง', 403) };
  const sb = await serverClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user) return { err: bad('ล็อกอินก่อน', 401) };
  const { data: me } = await sb.from('profiles').select('role,is_active').eq('id', user.id).single();
  if (me?.role !== 'owner' || !me.is_active) return { err: bad('เฉพาะเจ้าของระบบที่จัดการบัญชีพนักงานได้', 403) };
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) return { err: bad('ยังไม่ได้ตั้งค่า SUPABASE_SERVICE_ROLE_KEY บนเซิร์ฟเวอร์ (ดูขั้นตอนใน README)', 500) };
  return { sb, me: user.id, admin: createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, key, { auth: { persistSession: false, autoRefreshToken: false } }) };
}

/** สร้างบัญชีพนักงาน */
export async function POST(req: Request) {
  const g = await guard(req); if (g.err) return g.err;
  const b = await req.json().catch(() => ({}));
  const email = String(b.email ?? '').trim().toLowerCase(), password = String(b.password ?? '');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return bad('อีเมลไม่ถูกต้อง');
  if (password.length < 8) return bad('รหัสผ่านต้องยาวอย่างน้อย 8 ตัว');
  const { data, error } = await g.admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) return bad(/already|exists/i.test(error.message) ? 'อีเมลนี้มีบัญชีอยู่แล้ว' : /password/i.test(error.message) ? 'รหัสผ่านง่ายเกินไป' : 'สร้างบัญชีไม่สำเร็จ: ' + error.message);
  const { error: e2 } = await g.sb.rpc('admin_save_profile', { p: { ...b, id: data.user.id, password: undefined } }); // ใช้สิทธิ์ของเจ้าของที่ล็อกอิน → audit log มีชื่อผู้ทำ
  if (e2) { await g.admin.auth.admin.deleteUser(data.user.id); return bad(e2.message); }
  return NextResponse.json({ id: data.user.id });
}

/** แก้ข้อมูล / ระงับบัญชี / ตั้งรหัสผ่านใหม่ */
export async function PATCH(req: Request) {
  const g = await guard(req); if (g.err) return g.err;
  const b = await req.json().catch(() => ({}));
  if (typeof b.id !== 'string') return bad('ไม่พบพนักงานคนนี้');
  const password = String(b.password ?? '');
  if (password && password.length < 8) return bad('รหัสผ่านต้องยาวอย่างน้อย 8 ตัว');
  if (b.id === g.me && b.is_active === false) return bad('ระงับบัญชีของตัวเองไม่ได้');
  const { error } = await g.sb.rpc('admin_save_profile', { p: { ...b, password: undefined } });
  if (error) return bad(error.message);
  const { error: e2 } = await g.admin.auth.admin.updateUserById(b.id, { ban_duration: b.is_active === false ? '876000h' : 'none', ...(password ? { password } : {}) });
  if (e2) return bad('บันทึกข้อมูลแล้ว แต่ปรับบัญชีล็อกอินไม่สำเร็จ: ' + e2.message);
  return NextResponse.json({ ok: true });
}
