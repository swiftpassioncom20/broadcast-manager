import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';

export const isConfigured = () => /^https?:\/\//.test(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '') && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export async function serverClient() {
  const jar = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: { getAll: () => jar.getAll(), setAll: (all) => { try { all.forEach((c) => jar.set(c.name, c.value, c.options)); } catch { /* Server Component เขียนคุกกี้ไม่ได้ proxy.ts ต่ออายุให้แล้ว */ } } },
  });
}
