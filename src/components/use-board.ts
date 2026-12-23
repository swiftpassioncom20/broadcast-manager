'use client';
import * as React from 'react';
import { bkkDate } from '@/lib/format';
import { rpc, supabase, thaiError } from '@/lib/supabase-client';
import type { BoardRow } from '@/lib/types';

const byName = new Intl.Collator('th', { numeric: true });
type Payload = { date: string; rows: BoardRow[] };
/** ข้อมูลกระดานวันนี้ + Real-time: โหลดใหม่เฉพาะเพจที่เปลี่ยน, เปลี่ยนวันเองตอนเที่ยงคืนเวลาไทย */
export function useBoard() {
  const [rows, setRows] = React.useState<BoardRow[] | null>(null), [date, setDate] = React.useState(bkkDate()), [error, setError] = React.useState(''), [live, setLive] = React.useState(false);
  const pending = React.useRef(new Set<string>()), timer = React.useRef<ReturnType<typeof setTimeout>>(undefined), full = React.useRef(false), at = React.useRef(0), day = React.useRef(date), joined = React.useRef(false);
  const seq = React.useRef(0);
  const reload = React.useCallback(async () => {
    const s = ++seq.current;
    try { const d = await rpc<Payload>('get_board'); if (s !== seq.current) return; at.current = Date.now(); day.current = d.date; setDate(d.date); setRows(d.rows.sort((a, b) => byName.compare(a.page_name, b.page_name))); setError(''); }
    catch (e) { setError(thaiError(e)); }
  }, []);
  const refresh = React.useCallback(async (ids: string[]) => {
    if (!ids.length) return;
    try {
      const d = await rpc<Payload>('get_board', { p_ids: ids });
      if (d.date !== day.current) return reload();
      const m = new Map(d.rows.map((r) => [r.page_id, r])), gone = new Set(ids.filter((i) => !m.has(i)));
      setRows((old) => { if (!old) return old; const seen = new Set<string>(); const n = old.filter((r) => !gone.has(r.page_id)).map((r) => { const x = m.get(r.page_id); if (x) seen.add(r.page_id); return x ?? r; }); m.forEach((v, k) => { if (!seen.has(k)) n.push(v); }); return n; });
      setError('');
    } catch (e) { setError(thaiError(e)); }
  }, [reload]);
  React.useEffect(() => {
    reload();
    const flush = () => { const ids = [...pending.current], f = full.current || ids.length > 150; pending.current.clear(); full.current = false; if (f) reload(); else refresh(ids); };
    const queue = (id?: string) => { if (id) pending.current.add(id); else full.current = true; clearTimeout(timer.current); timer.current = setTimeout(flush, 250); };
    const pid = (k: string) => (p: { new: Record<string, string> | object; old: Record<string, string> | object }) => queue((p.new as Record<string, string>)[k] ?? (p.old as Record<string, string>)[k]);
    const on = { event: '*' as const, schema: 'public' };
    const ch = supabase.channel('board').on('postgres_changes', { ...on, table: 'broadcast_tasks' }, pid('page_id')).on('postgres_changes', { ...on, table: 'broadcast_history' }, pid('page_id'))
      .on('postgres_changes', { ...on, table: 'pages' }, pid('id')).on('postgres_changes', { ...on, table: 'page_products' }, pid('page_id'))
      .on('postgres_changes', { ...on, table: 'products' }, () => queue()).on('postgres_changes', { ...on, table: 'broadcast_schedules' }, () => queue())
      .subscribe((s) => { const j = s === 'SUBSCRIBED'; if (j && !joined.current && at.current) queue(); joined.current = j; setLive(j); });
    const t = setInterval(() => { if (bkkDate() !== day.current || (!document.hidden && Date.now() - at.current > (joined.current ? 180e3 : 20e3))) reload(); }, 10000);
    const vis = () => { if (!document.hidden && Date.now() - at.current > 15e3) reload(); };
    document.addEventListener('visibilitychange', vis); addEventListener('online', vis);
    return () => { clearInterval(t); clearTimeout(timer.current); supabase.removeChannel(ch); document.removeEventListener('visibilitychange', vis); removeEventListener('online', vis); };
  }, [reload, refresh]);
  return { rows, date, error, live, reload, refresh, setRows };
}
