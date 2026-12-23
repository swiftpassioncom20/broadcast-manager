'use client';
import { ChevronLeft, ChevronRight, ClipboardCopy, FileDown, FilterX, History as HIcon, Image as ImageIcon, Search } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import * as React from 'react';
import { toast } from 'sonner';
import { act, StatusBadge, useApp } from '@/components/app-context';
import { DateInput } from '@/components/date-input';
import { DataTable, type Column } from '@/components/data-table';
import { copyText, HistoryDialog, SkuList } from '@/components/history-dialog';
import { Button, Empty, IconButton, Input, Select, Spinner } from '@/components/ui';
import { exportXlsx } from '@/lib/excel';
import { addDays, bkkDate, fmtTime } from '@/lib/format';
import { rpc, thaiError } from '@/lib/supabase-client';
import type { HistoryResult, HistoryRow } from '@/lib/types';

type F = Record<'from' | 'to' | 'sku' | 'product' | 'page' | 'category' | 'staff' | 'status' | 'type' | 'page_id', string>;
const SIZE = 50;
const make = (): F => ({ from: addDays(bkkDate(), -29), to: bkkDate(), sku: '', product: '', page: '', category: '', staff: '', status: '', type: '', page_id: '' });
export function HistoryPage() {
  const { isManager, staff, categories, settings, date } = useApp(), params = useSearchParams(), router = useRouter();
  const [f, setF] = React.useState<F>(() => { const d = make(); if (params.get('page_id')) d.from = ''; for (const k of Object.keys(d) as (keyof F)[]) if (params.has(k)) d[k] = params.get(k)!; if (params.get('name')) d.page = params.get('name')!; return d; });
  const [r, setR] = React.useState<HistoryResult | null>(null), [p, setP] = React.useState(0), [err, setErr] = React.useState(''), [busy, setBusy] = React.useState(true), [id, setId] = React.useState<string | null>(null), [exp, setExp] = React.useState(''), seq = React.useRef(0);
  React.useEffect(() => { if ([...params.keys()].length) router.replace('/history'); }, [params, router]);
  const query = React.useMemo(() => Object.fromEntries(Object.entries(f).filter(([k, x]) => x && !(k === 'page' && f.page_id))), [f]);
  const load = React.useCallback(async (q: object, pg: number) => { const s = ++seq.current; setBusy(true); try { const x = await rpc<HistoryResult>('search_history', { f: q, p_limit: SIZE, p_offset: pg * SIZE }); if (s === seq.current) { setR(x); setErr(''); } } catch (e) { if (s === seq.current) setErr(thaiError(e)); } if (s === seq.current) setBusy(false); }, []);
  React.useEffect(() => { const t = setTimeout(() => load(query, p), 300); return () => clearTimeout(t); }, [query, p, load]);
  const set = (k: keyof F) => (e: { target: { value: string } }) => { const v = e.target.value; setF((o) => ({ ...o, [k]: v, ...(k === 'page' ? { page_id: '' } : {}) })); setP(0); };
  const range = (from: string, to: string) => { setF((o) => ({ ...o, from, to })); setP(0); }, today = bkkDate();
  const cols: Column<HistoryRow>[] = [
    { key: 'date', header: 'วันที่', width: 116, render: (h) => <span className="tnum leading-tight">{date(h.work_date)}<span className="block text-xs text-dim">รอบที่ {h.round_no}</span></span> },
    { key: 'sku', header: 'SKU', width: 134, render: (h) => <SkuList items={h.products} /> },
    { key: 'pn', header: 'ชื่อสินค้า', width: 160, render: (h) => <span className="line-clamp-2">{h.products.map((x) => x.name).filter(Boolean).join(', ') || '—'}</span> }, { key: 'page', header: 'ชื่อเพจ', width: 170, render: (h) => <b className="line-clamp-2">{h.page_name}</b> },
    { key: 'cat', header: 'หมวดหมู่', width: 106, render: (h) => <span className="line-clamp-2 text-[13px]">{h.category_names || '—'}</span> }, { key: 'who', header: 'ผู้รับผิดชอบ', width: 118, render: (h) => <span className="truncate text-[13px]">{h.assignee_name ?? '—'}</span> }, { key: 'by', header: 'ผู้บรอดจริง', width: 118, render: (h) => <span className="truncate text-[13px]">{h.broadcaster_name}</span> },
    { key: 's', header: 'เริ่ม', width: 66, render: (h) => <span className="tnum">{fmtTime(h.started_at)}</span> }, { key: 'e', header: 'เสร็จ', width: 66, render: (h) => <span className="tnum">{h.finished_at ? fmtTime(h.finished_at) : '—'}</span> },
    { key: 'type', header: 'ประเภท', width: 126, render: (h) => <span className="line-clamp-2 text-[13px]">{h.broadcast_type ?? '—'}</span> }, { key: 'st', header: 'สถานะ', width: 150, render: (h) => <StatusBadge status={h.status} /> },
    { key: 'msg', header: 'ข้อความที่ใช้บรอด', width: 200, render: (h) => h.message ? <span className="flex min-w-0 items-center gap-1"><span className="line-clamp-2 flex-1 text-[13px]">{h.message}</span><IconButton label="คัดลอกข้อความ" icon={ClipboardCopy} onClick={(e) => { e.stopPropagation(); copyText(h.message!); }} /></span> : <span className="text-dim">—</span> },
    { key: 'img', header: 'รูปภาพ', width: 74, render: (h) => h.files.length ? <span className="tnum flex items-center gap-1 text-navy"><ImageIcon className="size-4" />{h.files.length}</span> : <span className="text-dim">—</span> }, { key: 'note', header: 'หมายเหตุ', width: 150, render: (h) => <span className="line-clamp-2 text-[13px] text-dim">{h.note}</span> }];
  const download = () => act(async () => {
    const all: HistoryRow[] = []; const n = r!.total; for (let o = 0; o < n; o += 1000) { setExp(`${Math.min(o, n).toLocaleString()}/${n.toLocaleString()}`); all.push(...(await rpc<HistoryResult>('search_history', { f: query, p_limit: 1000, p_offset: o })).rows); }
    await exportXlsx(`ประวัติบรอด_${f.from || 'ทั้งหมด'}_${f.to || today}.xlsx`, 'ประวัติการบรอด', ['วันที่', 'รอบที่', 'SKU', 'ชื่อสินค้า', 'ชื่อเพจ', 'หมวดหมู่', 'ผู้รับผิดชอบ', 'ผู้บรอดจริง', 'เวลาเริ่ม', 'เวลาเสร็จ', 'ประเภทการบรอด', 'สถานะ', 'โปรโมชั่น', 'ข้อความที่ใช้บรอด', 'จำนวนรูป', 'ผู้รับข้อความ', 'ตอบกลับ', 'ออเดอร์ (กรอกเอง)', 'ยอดขาย (กรอกเอง)', 'หมายเหตุ'],
      all.map((h) => [date(h.work_date), h.round_no, h.products.map((x) => x.sku).join(', '), h.products.map((x) => x.name).join(', '), h.page_name, h.category_names, h.assignee_name, h.broadcaster_name, fmtTime(h.started_at), h.finished_at ? fmtTime(h.finished_at) : '', h.broadcast_type, h.status === 'cancelled' ? 'ยกเลิก' : settings.statuses[h.status].label, h.promotion, h.message, h.files.length, h.recipients, h.replies, h.orders, h.sales, h.note]), [14, 7, 16, 30, 28, 16, 16, 16, 9, 9, 18, 18, 20, 44, 9, 12, 9, 12, 14, 24]);
    toast.success(`ส่งออก ${all.length.toLocaleString()} รายการแล้ว`);
  }).finally(() => setExp(''));
  const pages = Math.max(1, Math.ceil((r?.total ?? 0) / SIZE));
  return <div className="flex min-h-0 flex-1 flex-col">
    <div className="shrink-0 space-y-2.5 border-b bg-white px-3 py-3 sm:px-5"><div className="flex flex-wrap items-center gap-2">
      <DateInput label="ตั้งแต่วันที่" clearable value={f.from} max={f.to || undefined} onChange={(v) => range(v, f.to)} /><span className="text-dim">ถึง</span><DateInput label="ถึงวันที่" clearable value={f.to} min={f.from || undefined} onChange={(v) => range(f.from, v)} />
      {([['วันนี้', today, today], ['เมื่อวาน', addDays(today, -1), addDays(today, -1)], ['7 วัน', addDays(today, -6), today], ['30 วัน', addDays(today, -29), today], ['ทั้งหมด', '', '']] as const).map(([l, a, b]) => <Button key={l} size="sm" variant={f.from === a && f.to === b ? 'primary' : 'ghost'} onClick={() => range(a, b)}>{l}</Button>)}
      <Button variant="outline" icon={FileDown} busy={!!exp} disabled={!r?.total} className="ml-auto" onClick={download}>{exp ? `กำลังส่งออก ${exp}` : 'ส่งออก Excel'}</Button></div>
      <div className="flex flex-wrap items-center gap-2"><span className="relative"><Search className="absolute left-3 top-2.5 size-4 text-dim" /><Input aria-label="ค้นหา SKU" placeholder="SKU (หลายตัวได้)" value={f.sku} onChange={set('sku')} className="w-44 pl-9" /></span><Input aria-label="ค้นหาชื่อสินค้า" placeholder="ชื่อสินค้า" value={f.product} onChange={set('product')} className="w-36" /><Input aria-label="ค้นหาชื่อเพจ" placeholder="ชื่อเพจ" value={f.page} onChange={set('page')} className="w-44" />
        <Select aria-label="หมวดหมู่" value={f.category} onChange={set('category')} wrap="w-40"><option value="">ทุกหมวดหมู่</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>{isManager && <Select aria-label="พนักงาน" title="ผู้รับผิดชอบหรือผู้บรอดจริง" value={f.staff} onChange={set('staff')} wrap="w-40"><option value="">พนักงานทุกคน</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</Select>}
        <Select aria-label="สถานะ" value={f.status} onChange={set('status')} wrap="w-44"><option value="">ทุกสถานะ</option>{(['done', 'in_progress', 'problem'] as const).map((s) => <option key={s} value={s}>{settings.statuses[s].label}</option>)}<option value="cancelled">ยกเลิก</option></Select><Select aria-label="ประเภทการบรอด" value={f.type} onChange={set('type')} wrap="w-44"><option value="">ทุกประเภท</option>{settings.broadcast_types.map((t) => <option key={t}>{t}</option>)}</Select>
        <Button variant="ghost" icon={FilterX} onClick={() => { setF(make()); setP(0); }}>ล้างตัวกรอง</Button></div>
      {r && <p className="tnum text-sm" aria-live="polite">พบ <b>{r.total.toLocaleString()}</b> ครั้ง · บรอดเรียบร้อย <b>{r.done.toLocaleString()}</b> · พบปัญหา <b>{r.problem.toLocaleString()}</b> · กำลังบรอด <b>{r.in_progress.toLocaleString()}</b> · ยกเลิก <b>{r.cancelled.toLocaleString()}</b>{(r.orders != null || r.sales != null) && <span className="text-dim"> · ออเดอร์ {(r.orders ?? 0).toLocaleString()} · ยอดขาย {(r.sales ?? 0).toLocaleString()} บาท (พนักงานกรอกเอง)</span>}</p>}</div>
    {!r ? (err ? <Empty icon={HIcon} title="โหลดประวัติไม่สำเร็จ">{err}</Empty> : <Spinner />) : <DataTable id="history" busy={busy} rows={r.rows} columns={cols} rowKey={(h) => h.id} onRowClick={(h) => setId(h.id)} empty={<Empty icon={HIcon} title="ไม่มีประวัติในช่วงที่เลือก">ลองขยายช่วงวันที่ หรือล้างตัวกรอง</Empty>} />}
    <footer className="tnum flex shrink-0 items-center gap-2 border-t bg-white px-3 py-1.5 text-[13px] sm:px-5">{err && r && <span className="text-red-700">{err}</span>}<span className="text-dim">คลิกแถวเพื่อดูรายละเอียด</span><span className="ml-auto">หน้า {p + 1} / {pages.toLocaleString()}</span><IconButton label="หน้าก่อน" icon={ChevronLeft} variant="outline" disabled={!p || busy} onClick={() => setP(p - 1)} /><IconButton label="หน้าถัดไป" icon={ChevronRight} variant="outline" disabled={p + 1 >= pages || busy} onClick={() => setP(p + 1)} /></footer>
    {id && <HistoryDialog id={id} onClose={() => setId(null)} onSaved={() => load(query, p)} />}</div>;
}
