'use client';
import * as React from 'react';
import { toast } from 'sonner';
import { fmtDate } from '@/lib/format';
import { rpc, signedUrl, supabase, thaiError } from '@/lib/supabase-client';
import type { Category, Profile, Settings, Status } from '@/lib/types';
import { cn } from '@/lib/utils';
import { Pill } from './ui';

export interface AppData { me: Profile; staff: Profile[]; categories: Category[]; settings: Settings }
interface Ctx extends AppData { isManager: boolean; isOwner: boolean; canEdit: boolean; date: (d: string | null | undefined) => string; staffName: (id: string | null) => string | null; cat: (id: string | null) => Category | undefined;
  refresh: () => Promise<void>; pref: <T>(k: string, d: T) => T; setPref: (k: string, v: unknown) => void }
const C = React.createContext<Ctx>(null!);
export const useApp = () => React.useContext(C);

export async function fetchAppData(sb: typeof supabase, id: string): Promise<AppData | null> {
  const [p, c, s] = await Promise.all([sb.from('profiles').select('*').order('full_name'), sb.from('categories').select('*').order('sort_order'), sb.from('settings').select('key,value')]);
  const err = p.error ?? c.error ?? s.error; if (err) throw err;
  const me = (p.data as Profile[]).find((x) => x.id === id);
  if (!me) return null;
  return { me, staff: p.data as Profile[], categories: c.data as Category[], settings: Object.fromEntries((s.data ?? []).map((x) => [x.key, x.value])) as unknown as Settings };
}

export function AppProvider({ initial, children }: { initial: AppData; children: React.ReactNode }) {
  const [d, set] = React.useState(initial);
  const prefs = React.useRef<Record<string, unknown>>({ ...initial.me.ui_prefs }), dirty = React.useRef<Record<string, unknown>>({}), timer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  const refresh = React.useCallback(async () => { try { const n = await fetchAppData(supabase, initial.me.id); if (!n || !n.me.is_active) location.reload(); else set(n); } catch { /* เน็ตหลุดชั่วคราว ใช้ข้อมูลเดิมไปก่อน */ } }, [initial.me.id]);
  const flush = React.useCallback(() => { clearTimeout(timer.current); const p = dirty.current; if (Object.keys(p).length) { dirty.current = {}; rpc('update_me', { p_prefs: p }).catch(() => {}); } }, []);
  const setPref = React.useCallback((k: string, v: unknown) => { prefs.current[k] = v; dirty.current[k] = v; clearTimeout(timer.current); timer.current = setTimeout(flush, 700); }, [flush]);
  React.useEffect(() => {
    const ch = supabase.channel('app-config').on('postgres_changes', { event: '*', schema: 'public', table: 'settings' }, refresh).on('postgres_changes', { event: '*', schema: 'public', table: 'categories' }, refresh).subscribe();
    const h = () => { if (document.hidden) flush(); }; document.addEventListener('visibilitychange', h);
    return () => { supabase.removeChannel(ch); document.removeEventListener('visibilitychange', h); flush(); };
  }, [refresh, flush]);
  const v = React.useMemo<Ctx>(() => ({ ...d, isManager: d.me.role !== 'staff', isOwner: d.me.role === 'owner', canEdit: d.me.role === 'owner' || (d.me.role === 'manager' && d.me.can_edit_catalog),
    date: (x) => fmtDate(x, d.settings.date_format), staffName: (id) => d.staff.find((s) => s.id === id)?.full_name ?? null, cat: (id) => d.categories.find((c) => c.id === id), refresh,
    pref: (k, def) => (prefs.current[k] ?? def) as never, setPref }), [d, refresh, setPref]);
  return <C.Provider value={v}>{children}</C.Provider>;
}

/** เรียกงาน + แจ้งผลเป็นภาษาไทย คืน true ถ้าสำเร็จ */
export async function act(fn: () => Promise<unknown>, ok?: string): Promise<boolean> {
  try { await fn(); if (ok) toast.success(ok); return true; } catch (e) { toast.error(thaiError(e)); return false; }
}

export function StatusBadge({ status, className }: { status: Status | 'cancelled'; className?: string }) {
  const { settings } = useApp(), s = status === 'cancelled' ? { label: 'ยกเลิก', color: '#64748B' } : settings.statuses[status];
  return <Pill color={s.color} className={className}>{s.label}</Pill>;
}
export function CatTag({ id }: { id: string }) { const { cat } = useApp(), c = cat(id); return c ? <span className="inline-flex max-w-full items-center gap-1.5 text-[13px]"><span className="size-2 shrink-0 rounded-sm" style={{ background: c.color }} /><span className="truncate">{c.name}</span></span> : null; }

export function Avatar({ id, name, path, size = 26 }: { id?: string | null; name?: string; path?: string | null; size?: number }) {
  const { staff } = useApp(), p = id ? staff.find((s) => s.id === id) : undefined, n = name ?? p?.full_name ?? '?', src = path ?? p?.avatar_path;
  const [url, setUrl] = React.useState<string | null>(null);
  React.useEffect(() => { let on = true; setUrl(null); if (src) signedUrl('company-assets', src).then((u) => on && setUrl(u)); return () => { on = false; }; }, [src]);
  // eslint-disable-next-line @next/next/no-img-element
  return url ? <img src={url} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
    : <span aria-hidden className={cn('inline-flex shrink-0 items-center justify-center rounded-full bg-navy/10 font-bold text-navy')} style={{ width: size, height: size, fontSize: size * 0.42 }}>{[...n.replace(/^[เแโใไ]/, '')][0]}</span>;
}
export function useNow(ms = 30000) { const [n, s] = React.useState(() => Date.now()); React.useEffect(() => { const t = setInterval(() => s(Date.now()), ms); return () => clearInterval(t); }, [ms]); return n; }
