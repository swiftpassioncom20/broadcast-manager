'use client';
import { Ban, CalendarClock, CircleAlert, Ellipsis, ExternalLink, FilterX, History, Lock, LockOpen, MessageCircleMore, PencilLine, Play, RotateCcw, Search, SearchX, Undo2, UserRoundPlus, WifiOff, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import * as React from 'react';
import { toast } from 'sonner';
import { act, Avatar, CatTag, StatusBadge, useApp, useNow } from '@/components/app-context';
import { AssignDialog } from '@/components/assign-dialog';
import { DataTable, sortRows, type Column, type Sort } from '@/components/data-table';
import { HistoryDialog, SkuChip, SkuList } from '@/components/history-dialog';
import { MultiPicker } from '@/components/multi-picker';
import { Button, Checkbox, CheckRow, Empty, IconButton, Input, Menu, Popover, Select, Spinner, Tip, useAsk } from '@/components/ui';
import { useBoard } from '@/components/use-board';
import { bkkDate, elapsed, fmtDayMonth, fmtTime } from '@/lib/format';
import { makeMatcher } from '@/lib/search';
import { rpc } from '@/lib/supabase-client';
import type { BoardRow, Status } from '@/lib/types';
import { cn } from '@/lib/utils';

const ORDER: Status[] = ['done', 'in_progress', 'problem', 'skipped', 'pending'];
interface F { q: string; cat: string; skus: string[]; who: string; status: Status | ''; overdue: boolean; days: number; plan: boolean; page: string; planId: string }
const EMPTY: F = { q: '', cat: '', skus: [], who: '', status: '', overdue: false, days: 3, plan: false, page: '', planId: '' };

export function Today() {
  const app = useApp(), { me, isManager, canEdit, settings, categories, staff, pref, setPref } = app, router = useRouter(), params = useSearchParams(), ask = useAsk();
  const { rows, error, live, reload, refresh, date } = useBoard(), now = useNow();
  const [f, setF] = React.useState<F>(() => ({ ...EMPTY, days: settings.overdue_days, ...pref<Partial<F>>('today', {}), page: '', planId: '' }));
  const [sort, setSort] = React.useState<Sort | null>(() => pref('today_sort', { key: 'sku', dir: 1 } as Sort)), [auto, setAuto] = React.useState(() => pref('auto_inbox', false));
  const [sel, setSel] = React.useState<Set<string>>(new Set()), [busy, setBusy] = React.useState<Set<string>>(new Set()), [assign, setAssign] = React.useState(false), [detail, setDetail] = React.useState<string | null>(null);
  const searchBox = React.useRef<HTMLInputElement>(null), dq = React.useDeferredValue(f.q), narrow = useNarrow();
  const patch = React.useCallback((p: Partial<F>) => { setF((o) => { const n = { ...o, ...p }; const { page: _p, planId: _i, ...keep } = n; setPref('today', keep); return n; }); setSel(new Set()); }, [setPref]);

  // ลิงก์จาก Dashboard / แจ้งเตือน กำหนดตัวกรองผ่าน URL
  React.useEffect(() => {
    if (![...params.keys()].length) return; const g = (k: string) => params.get(k) ?? '';
    setF((o) => ({ ...EMPTY, days: o.days, page: g('page'), planId: g('plan'), status: g('status') as Status | '', cat: g('category'), who: g('mine') ? me.id : g('assignee'), overdue: g('view') === 'overdue' })); setSel(new Set()); router.replace('/today', { scroll: false });
  }, [params, me.id, router]);
  React.useEffect(() => { const h = (e: KeyboardEvent) => { if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) { e.preventDefault(); searchBox.current?.focus(); } }; addEventListener('keydown', h); return () => removeEventListener('keydown', h); }, []);

  const skuOpts = React.useMemo(() => { const m = new Map<string, { id: string; label: string; sub: string; mono: true }>(); rows?.forEach((r) => r.products.forEach((p) => m.set(p.id, { id: p.id, label: p.sku, sub: p.name, mono: true }))); return [...m.values()].sort((a, b) => a.label.localeCompare(b.label, 'th', { numeric: true })); }, [rows]);
  const base = React.useMemo(() => {
    if (!rows) return []; const m = makeMatcher(dq, skuOpts.map((o) => o.label));
    return rows.filter((r) => (!m || m(r)) && (!f.skus.length || r.products.some((p) => f.skus.includes(p.id))) && (!f.who || (f.who === 'none' ? !r.assignee_id : r.assignee_id === f.who)) && (!f.overdue || r.days_since == null || r.days_since >= f.days) && (!f.plan || r.plans.length > 0) && (!f.page || r.page_id === f.page) && (!f.planId || r.plans.some((p) => p.id === f.planId)));
  }, [rows, dq, skuOpts, f.skus, f.who, f.overdue, f.days, f.plan, f.page, f.planId]);
  const inCat = React.useMemo(() => (f.cat ? base.filter((r) => r.category_ids.includes(f.cat)) : base), [base, f.cat]);
  const counts = React.useMemo(() => { const c = { pending: 0, in_progress: 0, done: 0, problem: 0, skipped: 0 } as Record<Status, number>; inCat.forEach((r) => c[r.status]++); return c; }, [inCat]);
  const catCount = React.useMemo(() => { const c = new Map<string, number>(); base.forEach((r) => r.category_ids.forEach((x) => c.set(x, (c.get(x) ?? 0) + 1))); return c; }, [base]);
  const mine = React.useMemo(() => (rows ?? []).filter((r) => r.active?.by === me.id).sort((a, b) => a.active!.started_at.localeCompare(b.active!.started_at)), [rows, me.id]);
  const dirty = !!(f.q || f.cat || f.skus.length || f.who || f.status || f.overdue || f.plan || f.page || f.planId);

  const run = async (ids: string[], fn: () => Promise<unknown>, ok?: string) => { setBusy((b) => new Set([...b, ...ids])); const r = await act(fn, ok); await refresh(ids); setBusy((b) => { const n = new Set(b); ids.forEach((i) => n.delete(i)); return n; }); return r; };
  const start = (r: BoardRow, skus: string[], plan: string | null) => {
    const tab = auto && r.inbox_url ? window.open('', '_blank') : null; if (tab) tab.opener = null; // เปิดแท็บทันทีตอนกด ไม่งั้นเบราว์เซอร์บล็อก
    run([r.page_id], () => rpc('start_broadcast', { p_page_id: r.page_id, p_product_ids: skus, p_schedule_id: plan })).then((ok) => { if (tab) { if (ok) tab.location.href = r.inbox_url!; else tab.close(); } });
  };
  const finish = async (r: BoardRow) => { const id = r.active!.id; if (await run([r.page_id], () => rpc('finish_broadcast', { p_history_id: id }))) toast.success(`บรอดเรียบร้อย: ${r.page_name}`, { action: { label: 'เพิ่มรายละเอียด', onClick: () => setDetail(id) }, duration: 7000 }); };
  const problem = (r: BoardRow) => ask({ title: `แจ้งปัญหา: ${r.page_name}`, reason: 'ปัญหาที่พบ', quick: ['ลิงก์เปิดไม่ได้', 'เพจถูกจำกัดการส่งข้อความ', 'ไม่มีสิทธิ์เข้าเพจ', 'เพจถูกปิด'], action: 'แจ้งปัญหา', danger: true, run: (x) => run([r.page_id], () => rpc('report_problem', { p_page_id: r.page_id, p_reason: x }), 'แจ้งปัญหาแล้ว หัวหน้าได้รับแจ้งเตือน') });
  const unlock = (r: BoardRow) => ask({ title: `ปลดล็อก: ${r.page_name}`, body: <p>รอบที่ {r.active!.name} เริ่มไว้จะถูกบันทึกเป็น “ยกเลิก” แล้วคนอื่นรับงานต่อได้</p>, reason: 'เหตุผลที่ปลดล็อก', action: 'ปลดล็อกงาน', danger: true, run: (x) => run([r.page_id], () => rpc('unlock_broadcast', { p_page_id: r.page_id, p_reason: x }), 'ปลดล็อกแล้ว') });
  const setWho = (r: BoardRow, id: string) => { const go = (reason: string | null) => run([r.page_id], () => rpc('assign_pages', { p_page_ids: [r.page_id], p_assignee: id || null, p_scope: 'today', p_reason: reason }), id ? `มอบหมายให้ ${app.staffName(id)} (เฉพาะวันนี้)` : 'ยกเลิกการมอบหมายวันนี้แล้ว');
    if (r.active && r.active.by !== id) ask({ title: 'เพจนี้กำลังบรอดอยู่', body: <p>{r.active.name} กำลังบรอดเพจนี้ การเปลี่ยนผู้รับผิดชอบไม่หยุดงานที่ทำอยู่</p>, reason: 'เหตุผลที่เปลี่ยนคน', action: 'เปลี่ยนผู้รับผิดชอบ', run: go }); else go(null); };
  const setStatus = (ids: string[], s: 'skipped' | 'pending') => run(ids, async () => { const n = await rpc<number>('set_task_status', { p_page_ids: ids, p_status: s }); toast.success(n ? `${s === 'skipped' ? 'งดบรอดวันนี้' : 'คืนสถานะ'}แล้ว ${n} เพจ` : 'ไม่มีเพจที่เปลี่ยน (เพจที่กำลังบรอดจะไม่ถูกแตะ)'); setSel(new Set()); });
  const cancel = (r: BoardRow) => run([r.page_id], () => rpc('cancel_broadcast', { p_history_id: r.active!.id }), 'ยกเลิกรอบนี้แล้ว');

  const menu = (r: BoardRow) => <Menu trigger={<Button size="icon" variant="ghost" aria-label={`เมนูเพิ่มเติม ${r.page_name}`} title="เมนูเพิ่มเติม"><Ellipsis className="size-4" /></Button>} items={[
    (!r.active || r.active.by === me.id || isManager) && { label: 'แจ้งปัญหา', icon: CircleAlert, onSelect: () => problem(r) },
    r.active?.by === me.id && { label: 'ยกเลิกรอบนี้ (กดผิด)', icon: Undo2, onSelect: () => cancel(r) },
    isManager && !!r.active && r.active.by !== me.id && { label: 'ปลดล็อกงาน', icon: LockOpen, danger: true, onSelect: () => unlock(r) },
    !r.active && (r.status === 'skipped' || r.status === 'problem' ? { label: 'คืนสถานะ', icon: RotateCcw, onSelect: () => setStatus([r.page_id], 'pending') } : r.status === 'pending' && { label: 'งดบรอดวันนี้', icon: Ban, onSelect: () => setStatus([r.page_id], 'skipped') }),
    'sep', { label: 'ดูประวัติเพจนี้', icon: History, onSelect: () => router.push(`/history?page_id=${r.page_id}&name=${encodeURIComponent(r.page_name)}`) }, canEdit && { label: 'แก้ข้อมูลเพจ / ลิงก์', icon: PencilLine, onSelect: () => router.push(`/catalog?page=${r.page_id}`) }]} />;
  const main = (r: BoardRow, wide = false) => r.active ? (r.active.by === me.id ? <DoneCheck busy={busy.has(r.page_id)} onDone={() => finish(r)} wide={wide} /> : <Tip label={`${r.active.name} กำลังบรอดเพจนี้ เริ่ม ${fmtTime(r.active.started_at)} น.\nรับงานซ้ำไม่ได้`}><span className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] text-dim"><Lock className="size-4 shrink-0" /><span className="truncate">{r.active.name}</span></span></Tip>)
    : <StartButton row={r} busy={busy.has(r.page_id)} onStart={start} wide={wide} />;
  const links = (r: BoardRow) => ({
    fb: r.page_url ? <Tip label="เปิดหน้าเพจ Facebook (แท็บใหม่)"><a href={r.page_url} target="_blank" rel="noopener noreferrer" aria-label={`เปิดเพจ ${r.page_name}`} className="inline-flex h-8 items-center gap-1.5 rounded-md border px-2 text-[13px] font-bold hover:border-royal/50 hover:bg-wash"><ExternalLink className="size-4" />เพจ</a></Tip> : <span className="text-xs text-dim">ไม่มีลิงก์</span>,
    inbox: r.inbox_url ? <Tip label="เปิด Inbox ใน Business Suite (แท็บใหม่)"><a href={r.inbox_url} target="_blank" rel="noopener noreferrer" aria-label={`เปิด Inbox ${r.page_name}`} className="inline-flex h-8 items-center gap-1.5 rounded-md bg-wash px-2.5 text-[13px] font-bold text-navy hover:bg-royal/20"><MessageCircleMore className="size-4" />Inbox</a></Tip> : <span className="text-xs text-dim">ไม่มีลิงก์</span> });
  const sub = (r: BoardRow) => { const next = r.plans.find((p) => !p.done);
    if (r.active) return <span className="truncate">{r.active.name} · {elapsed(r.active.started_at, now)}{r.active.work_date !== date && <b className="text-orange-700"> · ค้างจาก {fmtDayMonth(r.active.work_date)}</b>}</span>;
    if (r.status === 'problem' && r.problem_reason) return <Tip label={r.problem_reason}><span className="truncate text-red-700">{r.problem_reason}</span></Tip>;
    return next ? <Tip label={['แผนบรอด', next.type, next.promotion, next.message].filter(Boolean).join('\n')}><span className="flex items-center gap-1 text-navy"><CalendarClock className="size-3.5" />แผน {fmtTime(next.at)} น.</span></Tip> : null; };
  const who = (r: BoardRow) => isManager ? <span className="flex w-full items-center gap-1.5">{r.assignee_id && <Avatar id={r.assignee_id} size={22} />}<Select aria-label={`ผู้รับผิดชอบ ${r.page_name}`} title="เปลี่ยนผู้รับผิดชอบเฉพาะวันนี้" value={r.assignee_id ?? ''} disabled={busy.has(r.page_id)} onChange={(e) => setWho(r, e.target.value)} wrap="min-w-0 flex-1" className={cn('h-8 border-transparent bg-transparent px-1 pr-6 text-[13px] hover:border-line', !r.assignee_id && 'text-dim')}><option value="">ยังไม่มอบหมาย</option>{staff.filter((s) => s.is_active || s.id === r.assignee_id).map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</Select></span>
    : <span className="flex min-w-0 items-center gap-1.5 text-[13px]">{r.assignee_id ? <><Avatar id={r.assignee_id} size={22} /><span className="truncate">{app.staffName(r.assignee_id)}</span></> : <span className="text-dim">ยังไม่มอบหมาย</span>}</span>;
  const lastAt = (r: BoardRow) => !r.last_broadcast_at ? <span className="text-[13px] text-dim">ยังไม่เคย</span> : <span className="tnum leading-tight">{bkkDate(r.last_broadcast_at) === date ? <>{fmtTime(r.last_broadcast_at)} น.</> : <>{fmtDayMonth(r.last_broadcast_at)}<span className={cn('block text-xs', (r.days_since ?? 0) >= settings.overdue_days ? 'font-bold text-red-700' : 'text-dim')}>{r.days_since} วันก่อน</span></>}</span>;
  const saveNote = (r: BoardRow, v: string) => run([r.page_id], () => rpc('set_task_note', { p_page_id: r.page_id, p_note: v }), 'บันทึกหมายเหตุแล้ว');

  const cols: Column<BoardRow>[] = [
    { key: 'sku', header: 'SKU', width: 140, min: 84, sort: (r) => r.products[0]?.sku ?? null, render: (r) => <SkuCell r={r} /> },
    { key: 'product', header: 'ชื่อสินค้า', width: 138, min: 90, sort: (r) => r.products[0]?.name ?? null, render: (r) => <span className="line-clamp-2 leading-snug" title={r.products.map((p) => p.name).join('\n')}>{r.products[0]?.name || '—'}{r.products.length > 1 && <span className="text-dim"> และอีก {r.products.length - 1}</span>}</span> },
    { key: 'page', header: 'ชื่อเพจ', width: 152, min: 90, sort: (r) => r.page_name, render: (r) => <span className="line-clamp-2 font-bold leading-snug" title={r.page_name}>{r.page_name}</span> },
    { key: 'cat', header: 'หมวดหมู่', width: 98, min: 70, sort: (r) => app.cat(r.category_ids[0])?.sort_order ?? null, render: (r) => <span className="min-w-0">{r.category_ids.slice(0, 2).map((c) => <span key={c} className="block"><CatTag id={c} /></span>)}</span> },
    { key: 'fb', header: 'หน้าเพจ', width: 80, min: 76, render: (r) => links(r).fb }, { key: 'inbox', header: 'Inbox', width: 92, min: 90, render: (r) => links(r).inbox },
    { key: 'who', header: 'ผู้รับผิดชอบ', width: 124, min: 100, sort: (r) => app.staffName(r.assignee_id), render: who },
    { key: 'status', header: 'สถานะ', width: 156, min: 110, sort: (r) => ['in_progress', 'problem', 'pending', 'done', 'skipped'].indexOf(r.status), render: (r) => <span className="min-w-0 max-w-full"><StatusBadge status={r.status} /><span className="mt-0.5 flex min-w-0 text-xs text-dim">{sub(r)}</span></span> },
    { key: 'n', header: 'วันนี้', title: 'จำนวนครั้งที่บรอดวันนี้', width: 72, min: 60, sort: (r) => r.count_today, render: (r) => <span className={cn('tnum', r.count_today ? 'font-bold' : 'text-dim')}>{r.count_today} ครั้ง</span> },
    { key: 'last', header: 'บรอดล่าสุด', width: 112, min: 90, sort: (r) => r.last_broadcast_at, render: lastAt },
    { key: 'note', header: 'หมายเหตุ', width: 150, min: 90, render: (r) => <Note value={r.note ?? ''} onSave={(v) => saveNote(r, v)} /> },
    { key: 'act', header: 'จัดการ', width: 178, min: 170, pin: 'right', render: (r) => <span className="flex w-full items-center justify-between gap-1">{main(r)}{menu(r)}</span> },
  ];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const shown = React.useMemo(() => sortRows(f.status ? inCat.filter((r) => r.status === f.status) : inCat, cols, sort), [inCat, f.status, sort, staff]);
  const selIds = [...sel], active = inCat.length - counts.skipped;

  if (!rows) return error ? <Empty icon={WifiOff} title="โหลดรายการไม่สำเร็จ">{error}<div className="mt-3"><Button onClick={reload}>ลองใหม่</Button></div></Empty> : <Spinner label="กำลังโหลดรายการวันนี้…" />;
  return <div className="flex min-h-0 flex-1 flex-col">
    <div className="shrink-0 space-y-2.5 border-b bg-white px-3 pb-2.5 pt-3 sm:px-5">
      {/* แถบความคืบหน้า = ตัวกรองสถานะ */}
      <div><div className="flex h-2 gap-px overflow-hidden rounded-full bg-line" role="img" aria-label={`บรอดแล้ว ${counts.done} จาก ${active} เพจ`}>{inCat.length > 0 && ORDER.filter((s) => counts[s]).map((s) => <span key={s} style={{ flexGrow: counts[s], background: s === 'pending' ? '#d5deeb' : settings.statuses[s].color }} className="transition-[flex-grow] duration-300" />)}</div>
        <div className="mt-2 flex gap-1.5 overflow-x-auto" role="group" aria-label="กรองตามสถานะ">
          <StatusTab on={!f.status} onClick={() => patch({ status: '' })} label="ทั้งหมด" n={inCat.length} />
          {(['pending', 'in_progress', 'done', 'problem', 'skipped'] as Status[]).map((s) => <StatusTab key={s} on={f.status === s} onClick={() => patch({ status: f.status === s ? '' : s })} label={settings.statuses[s].label} n={counts[s]} color={settings.statuses[s].color} />)}
          <span className="tnum ml-auto hidden items-center gap-2 whitespace-nowrap pl-3 text-sm xl:flex">{!live && <Tip label="การอัปเดต Real-time หลุดชั่วคราว ระบบดึงข้อมูลใหม่ให้ทุก 20 วินาที"><WifiOff className="size-4 text-orange-600" /></Tip>}คืบหน้า <b className="text-lg text-navy">{active ? Math.round((counts.done / active) * 100) : 0}%</b></span></div></div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1 xl:max-w-sm"><Search className="absolute left-3 top-2.5 size-4 text-dim" /><Input ref={searchBox} type="search" value={f.q} onChange={(e) => patch({ q: e.target.value })} onPaste={(e) => { const t = e.clipboardData.getData('text'); if (/\n/.test(t.trim())) { e.preventDefault(); patch({ q: t.trim().split(/\s*\n\s*/).join(', ') }); } }} placeholder="ค้นหา SKU หลายตัว ชื่อสินค้า หรือชื่อเพจ" aria-label="ค้นหา" className="pl-9" /></div>
        <Popover className="w-80 p-2" trigger={<Button variant="outline" className={cn(f.skus.length && 'border-navy text-navy')}>SKU{f.skus.length ? ` (${f.skus.length})` : ''}</Button>}><MultiPicker options={skuOpts} value={f.skus} onChange={(v) => patch({ skus: v })} placeholder="ค้นหาหรือวางหลาย SKU" /></Popover>
        <Select aria-label="กรองผู้รับผิดชอบ" value={f.who} onChange={(e) => patch({ who: e.target.value })} wrap="w-44 max-sm:w-auto max-sm:flex-1" className={cn(f.who && 'border-navy text-navy')}><option value="">ผู้รับผิดชอบทุกคน</option><option value={me.id}>งานของฉัน</option><option value="none">ยังไม่มอบหมาย</option>{staff.filter((s) => s.is_active && s.id !== me.id).map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</Select>
        <span className={cn('flex h-9 items-center gap-2 rounded-md border bg-white pl-3 pr-1.5 text-sm', f.overdue && 'border-navy text-navy')}><Checkbox label="เฉพาะเพจที่ไม่ได้บรอดเกินจำนวนวันที่กำหนด" checked={f.overdue} onChange={(v) => patch({ overdue: v })} /><button className="whitespace-nowrap" onClick={() => patch({ overdue: !f.overdue })}>ไม่ได้บรอดเกิน</button><input type="number" min={1} max={365} aria-label="จำนวนวัน" value={f.days} onChange={(e) => patch({ days: Math.max(1, Number(e.target.value) || 1), overdue: true })} className="tnum h-6 w-12 rounded border text-center" />วัน</span>
        <Button variant="outline" icon={CalendarClock} aria-pressed={f.plan} className={cn(f.plan && 'border-navy bg-wash text-navy')} onClick={() => patch({ plan: !f.plan })}>มีแผนวันนี้</Button>
        {dirty && <Button variant="ghost" icon={FilterX} onClick={() => patch({ ...EMPTY, days: f.days })}>ล้างตัวกรอง</Button>}
        <span className="ml-auto flex items-center gap-2">{isManager && <Button variant="outline" icon={UserRoundPlus} onClick={() => setAssign(true)}>มอบหมายงาน</Button>}
          <Popover align="end" trigger={<IconButton label="ตัวเลือกการทำงาน" icon={Ellipsis} variant="outline" className="size-9" />}><CheckRow label="เปิด Inbox ให้ทันทีเมื่อกดเริ่มบรอด" checked={auto} onChange={(v) => { setAuto(v); setPref('auto_inbox', v); }}>ลดไปอีก 1 คลิก จำค่าไว้เฉพาะบัญชีของคุณ</CheckRow></Popover></span>
      </div>
      <div className="flex gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="กรองตามหมวดหมู่">{[{ id: '', name: 'ทุกหมวดหมู่', color: '' }, ...categories.filter((c) => c.is_active)].map((c) => <button key={c.id} aria-pressed={f.cat === c.id} onClick={() => patch({ cat: c.id })} className={cn('flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px]', f.cat === c.id ? 'border-navy bg-navy font-bold text-white' : 'bg-white hover:bg-wash')}>{c.color && <span className="size-2 rounded-sm" style={{ background: c.color }} />}{c.name}<span className="tnum opacity-70">{(c.id ? catCount.get(c.id) ?? 0 : base.length).toLocaleString()}</span></button>)}</div>
    </div>

    {mine.length > 0 && <section aria-label="งานที่คุณกำลังบรอด" className="shrink-0 border-b border-orange-200 bg-orange-50 px-3 py-2 sm:px-5"><div className="thin-scroll flex max-h-36 flex-col gap-1.5 overflow-y-auto">{mine.map((r) => <div key={r.page_id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
      <span className="size-2 shrink-0 rounded-full bg-orange-600" /><b className="max-w-72 truncate">{r.page_name}</b><span className="flex gap-1">{r.active!.skus.slice(0, 4).map((s) => <SkuChip key={s} sku={s} />)}{r.active!.skus.length > 4 && `+${r.active!.skus.length - 4}`}</span><span className="tnum text-[13px] text-orange-900">เริ่ม {fmtTime(r.active!.started_at)} น. · {elapsed(r.active!.started_at, now)}{r.active!.work_date !== date && ` · งานของวันที่ ${fmtDayMonth(r.active!.work_date)}`}</span>
      <span className="ml-auto flex items-center gap-1.5">{links(r).inbox}<DoneCheck busy={busy.has(r.page_id)} onDone={() => finish(r)} />{menu(r)}</span></div>)}</div></section>}

    {sel.size > 0 && <div className="flex shrink-0 flex-wrap items-center gap-2 bg-navy px-3 py-2 text-white sm:px-5"><b className="tnum mr-2 text-sm">เลือกแล้ว {sel.size.toLocaleString()} เพจ</b>
      {isManager && <Button size="sm" variant="outline" icon={UserRoundPlus} onClick={() => setAssign(true)}>มอบหมาย</Button>}<Button size="sm" variant="outline" icon={Ban} onClick={() => setStatus(selIds, 'skipped')}>งดบรอดวันนี้</Button><Button size="sm" variant="outline" icon={RotateCcw} onClick={() => setStatus(selIds, 'pending')}>คืนสถานะ</Button>
      <Button size="sm" variant="ghost" className="ml-auto text-white hover:bg-white/15" icon={X} onClick={() => setSel(new Set())}>ยกเลิกการเลือก</Button></div>}

    {narrow ? <Cards rows={shown} render={(r) => <article key={r.page_id} className="space-y-2.5 rounded-xl border bg-white p-3.5" data-row={r.page_id}><div className="flex items-start gap-2.5"><Checkbox label="เลือกเพจนี้" checked={sel.has(r.page_id)} onChange={(v) => setSel((s) => { const n = new Set(s); if (v) n.add(r.page_id); else n.delete(r.page_id); return n; })} className="mt-0.5" /><div className="min-w-0 flex-1"><b className="block break-words leading-snug">{r.page_name}</b><SkuCell r={r} /></div><span className="max-w-[45%] text-right"><StatusBadge status={r.status} /><span className="flex justify-end text-xs text-dim">{sub(r)}</span></span></div>
      <div className="flex items-center gap-2 text-[13px]"><span className="min-w-0 flex-1">{who(r)}</span><span>{r.count_today} ครั้ง</span><span className="text-right">{lastAt(r)}</span></div><Note value={r.note ?? ''} onSave={(v) => saveNote(r, v)} />
      <div className="flex items-center gap-2">{links(r).fb}{links(r).inbox}<span className="ml-auto" />{main(r)}{menu(r)}</div></article>} empty={<None dirty={dirty} canEdit={canEdit} total={rows.length} clear={() => patch({ ...EMPTY, days: f.days })} />} />
      : <DataTable id="today" rows={shown} columns={cols} rowKey={(r) => r.page_id} sort={sort} onSort={(s) => { setSort(s); setPref('today_sort', s); }} selected={sel} onSelect={setSel} rowClass={(r) => (r.active?.by === me.id ? 'bg-orange-50 hover:bg-orange-50' : r.status === 'done' ? 'bg-[#f7fcf9]' : undefined)} empty={<None dirty={dirty} canEdit={canEdit} total={rows.length} clear={() => patch({ ...EMPTY, days: f.days })} />} />}
    <footer className="tnum flex shrink-0 flex-wrap items-center gap-x-4 border-t bg-white px-3 py-1.5 text-[13px] text-dim sm:px-5"><span aria-live="polite">กำลังแสดง <b className="text-ink">{shown.length.toLocaleString()}</b> จาก {rows.length.toLocaleString()} เพจ</span>{error && <span className="text-red-700">{error}</span>}<span className="ml-auto hidden md:block">กด / เพื่อค้นหา · Shift+คลิก เลือกเป็นช่วง</span></footer>

    {assign && <AssignDialog pages={rows.map((r) => ({ id: r.page_id, name: r.page_name, skus: r.products, cats: r.category_ids }))} selected={selIds} scope="today" onClose={() => setAssign(false)} onDone={() => { setSel(new Set()); reload(); }} />}
    {detail && <HistoryDialog id={detail} onClose={() => setDetail(null)} />}
  </div>;
}

function useNarrow() { const [n, s] = React.useState(false); React.useEffect(() => { const m = matchMedia('(max-width: 767px)'); const h = () => s(m.matches); h(); m.addEventListener('change', h); return () => m.removeEventListener('change', h); }, []); return n; }
const StatusTab = ({ on, onClick, label, n, color }: { on: boolean; onClick: () => void; label: string; n: number; color?: string }) => <button aria-pressed={on} onClick={onClick} className={cn('flex h-9 shrink-0 items-center gap-2 rounded-lg border px-3 text-[13px]', on ? 'border-navy bg-wash font-bold text-navy' : 'border-transparent hover:bg-wash')}>{color && <span className="size-2.5 rounded-full" style={{ background: color }} />}{label}<b className="tnum text-[15px] text-ink">{n.toLocaleString()}</b></button>;

function DoneCheck({ busy, onDone, wide }: { busy: boolean; onDone: () => void; wide?: boolean }) {
  return <label className={cn('inline-flex h-8 items-center gap-2 whitespace-nowrap rounded-md border-2 border-green-700 bg-white px-2 text-[13px] font-bold text-green-800 hover:bg-green-50', busy && 'pointer-events-none opacity-60', wide && 'flex-1')}><input type="checkbox" checked={busy} disabled={busy} onChange={onDone} className="size-4 accent-green-700" />บรอดเรียบร้อย</label>;
}
function StartButton({ row: r, busy, onStart, wide }: { row: BoardRow; busy: boolean; onStart: (r: BoardRow, skus: string[], plan: string | null) => void; wide?: boolean }) {
  const next = r.plans.find((p) => !p.done) ?? null, again = r.count_today > 0, [open, setOpen] = React.useState(false), [pick, setPick] = React.useState<string[]>([]), [use, setUse] = React.useState(true);
  const all = r.products.map((p) => p.id), planned = next ? all.filter((x) => next.product_ids.includes(x)) : [];
  const btn = <Button size="sm" busy={busy} icon={again ? RotateCcw : Play} variant={again ? 'outline' : 'primary'} className={cn(wide && 'flex-1')} onClick={r.products.length > 1 ? undefined : () => onStart(r, all, next?.id ?? null)}>{again ? 'บรอดอีกครั้ง' : 'เริ่มบรอด'}</Button>;
  if (r.products.length <= 1) return btn;
  return <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o) { setPick(planned.length ? planned : all); setUse(true); } }} align="end" className="w-80" trigger={btn}>
    <div className="mb-2 flex items-center justify-between"><b className="text-sm">เลือก SKU ที่จะบรอดรอบนี้</b><Button size="sm" variant="ghost" onClick={() => setPick(pick.length === all.length ? [] : all)}>{pick.length === all.length ? 'เอาออกหมด' : 'เลือกหมด'}</Button></div>
    <div className="thin-scroll max-h-60 space-y-1 overflow-y-auto">{r.products.map((p) => <label key={p.id} className="flex items-center gap-2.5 rounded-md px-1.5 py-1.5 hover:bg-wash"><Checkbox label={p.sku} checked={pick.includes(p.id)} onChange={(v) => setPick(v ? [...pick, p.id] : pick.filter((x) => x !== p.id))} /><SkuChip sku={p.sku} /><span className="truncate text-sm">{p.name}</span></label>)}</div>
    {next && <div className="mt-2 border-t pt-2"><CheckRow label={`ใช้ตามแผน ${fmtTime(next.at)} น.`} checked={use} onChange={setUse}>{[next.type, next.promotion].filter(Boolean).join(' · ') || null}</CheckRow></div>}
    <Button className="mt-3 w-full" icon={Play} disabled={!pick.length} onClick={() => { setOpen(false); onStart(r, pick, use ? next?.id ?? null : null); }}>เริ่มบรอด {pick.length} SKU</Button></Popover>;
}
function SkuCell({ r }: { r: BoardRow }) {
  if (!r.products.length) return <span className="text-xs text-dim">ยังไม่ผูก SKU</span>;
  return <SkuList items={r.products} more={(n) => <Popover className="w-80" trigger={<button title="ดู SKU ทั้งหมดของเพจนี้" className="shrink-0 rounded border border-navy/30 px-1 text-xs font-bold text-navy hover:bg-wash">+{n}</button>}><b className="text-sm">SKU ทั้งหมด {r.products.length} ตัว</b><div className="thin-scroll mt-2 max-h-72 space-y-1.5 overflow-y-auto">{r.products.map((p) => <div key={p.id} className="flex items-center gap-2 text-sm"><SkuChip sku={p.sku} /><span className="truncate">{p.name}</span></div>)}</div></Popover>} />;
}
function Note({ value, onSave }: { value: string; onSave: (v: string) => Promise<unknown> }) {
  const [edit, setEdit] = React.useState(false), [v, setV] = React.useState(value), skip = React.useRef(false);
  const done = () => { setEdit(false); if (!skip.current && v.trim() !== value) onSave(v.trim()); skip.current = false; };
  return edit ? <Input autoFocus aria-label="หมายเหตุ" value={v} maxLength={500} className="h-8 px-2 text-[13px]" onChange={(e) => setV(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.nativeEvent.isComposing) return; if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { skip.current = true; e.currentTarget.blur(); } }} />
    : <button title={value || 'คลิกเพื่อใส่หมายเหตุ กด Enter เพื่อบันทึก'} onClick={() => { setV(value); setEdit(true); }} className={cn('min-h-8 w-full rounded px-1.5 text-left text-[13px] leading-snug hover:bg-wash hover:ring-1 hover:ring-line', !value && 'text-[#7a889d]')}><span className="line-clamp-2">{value || 'ใส่หมายเหตุ'}</span></button>;
}
function Cards({ rows, render, empty }: { rows: BoardRow[]; render: (r: BoardRow) => React.ReactNode; empty: React.ReactNode }) {
  const [n, setN] = React.useState(30);
  return <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">{rows.length ? rows.slice(0, n).map(render) : empty}{rows.length > n && <Button variant="outline" className="w-full" onClick={() => setN(n + 30)}>แสดงเพิ่ม ({(rows.length - n).toLocaleString()} เพจ)</Button>}</div>;
}
const None = ({ dirty, canEdit, total, clear }: { dirty: boolean; canEdit: boolean; total: number; clear: () => void }) => { const router = useRouter(); return dirty && total ? <Empty icon={SearchX} title="ไม่มีเพจที่ตรงกับตัวกรอง"><Button className="mt-2" variant="outline" icon={FilterX} onClick={clear}>ล้างตัวกรอง</Button></Empty>
  : canEdit ? <Empty icon={SearchX} title="ยังไม่มีเพจในระบบ">นำเข้ารายการสินค้าและเพจจาก Excel ก่อน แล้วกลับมาเริ่มบรอดที่หน้านี้<div className="mt-3"><Button onClick={() => router.push('/catalog?import=paste')}>นำเข้าจาก Excel</Button></div></Empty> : <Empty icon={SearchX} title="วันนี้ยังไม่มีเพจที่มอบหมายให้คุณ">ติดต่อหัวหน้าเพื่อรับมอบหมายงาน</Empty>; };
