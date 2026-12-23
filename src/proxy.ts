import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';

/** ต่ออายุ session และกันหน้าภายในทั้งหมดไว้หลังล็อกอิน (ข้อมูลจริงกันอีกชั้นด้วย RLS) */
export async function proxy(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return NextResponse.next();
  let res = NextResponse.next({ request: req });
  const sb = createServerClient(url, key, {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (all) => { all.forEach((c) => req.cookies.set(c.name, c.value)); res = NextResponse.next({ request: req }); all.forEach((c) => res.cookies.set(c.name, c.value, c.options)); },
    },
  });
  const { data } = await sb.auth.getUser();
  const p = req.nextUrl.pathname;
  const go = (to: string) => { const r = NextResponse.redirect(new URL(to, req.url)); res.cookies.getAll().forEach((c) => r.cookies.set(c)); return r; };
  if (!data.user && p !== '/login') return p.startsWith('/api/') ? NextResponse.json({ error: 'ล็อกอินก่อน' }, { status: 401 }) : go('/login?next=' + encodeURIComponent(p + req.nextUrl.search));
  if (data.user && p === '/login') return go('/');
  return res;
}
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg|.*\\.(?:svg|png|jpg|ico|woff2?)$).*)'] };
