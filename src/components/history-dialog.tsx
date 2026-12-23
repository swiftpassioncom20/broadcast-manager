'use client';
import { ClipboardCopy, History as HistoryIcon } from 'lucide-react';
import * as React from 'react';
import { fmtTime, num } from '@/lib/format';
import { rpc, thaiError } from '@/lib/supabase-client';
import type { HistoryResult, HistoryRow } from '@/lib/types';
import { act, StatusBadge, useApp } from './app-context';
import { Images } from './files';
import { Button, Dialog, Field, Input, Select, Spinner, Textarea } from './ui';

export const copyText = (t: string) => act(() => navigator.clipboard.writeText(t), 'คัดลอกข้อความแล้ว');
export const SkuChip = ({ sku, name }: { sku: string; name?: string }) => <span title={name || undefined} className="inline-block max-w-full truncate rounded bg-[#e6eefe] px-1.5 py-0.5 text-[13px] font-bold text-navy">{sku}</span>;
/** แสดง SKU บรรทัดเดียวในตาราง: สั้นพอก็โชว์ 2 ตัว ที่เหลือเป็น +N */
export function SkuList({ items, more }: { items: { sku: string; name?: string }[]; more?: (n: number) => React.ReactNode }) {
  const n = items.length > 1 && items[0].sku.length + items[1].sku.length <= 11 ? 2 : 1, rest = items.length - n;
  return <span className="flex min-w-0 items-center gap-1" title={more ? undefined : items.map((x) => `${x.sku} ${x.name ?? ''}`).join('\n')}>{items.slice(0, n).map((x) => <span key={x.sku} className={x.sku.length > 13 ? 'flex min-w-0' : 'flex shrink-0'}><SkuChip sku={x.sku} name={x.name} /></span>)}{rest > 0 && (more?.(rest) ?? <b className="text-xs text-navy">+{rest}</b>)}</span>;
}
type Form = Pick<HistoryRow, 'files'> & Record<'broadcast_type' | 'promotion' | 'message' | 'recipients' | 'replies' | 'orders' | 'sales' | 'note' | 'status', string>;

export function HistoryDialog({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved?: () => void }) {
  const { me, isManager, settings, date } = useApp();
  const [h, setH] = React.useState<HistoryRow | null>(null), [f, setF] = React.useState<Form | null>(null), [err, setErr] = React.useState(''), [busy, setBusy] = React.useState(false), [past, setPast] = React.useState<HistoryRow[] | null>(null);
  React.useEffect(() => { rpc<HistoryResult>('search_history', { f: { id } }).then(({ rows: [r] }) => { if (!r) return setErr('ไม่พบรายการนี้ หรือคุณไม่มีสิทธิ์ดู'); setH(r); const s = (v: unknown) => (v == null ? '' : String(v)); setF({ status: r.status, broadcast_type: s(r.broadcast_type), promotion: s(r.promotion), message: s(r.message), recipients: s(r.recipients), replies: s(r.replies), orders: s(r.orders), sales: s(r.sales), note: s(r.note), files: r.files }); }).catch((e) => setErr(thaiError(e))); }, [id]);
  const edit = !!h && (isManager || h.broadcaster_id === me.id), set = (k: keyof Form) => (e: { target: { value: string } }) => setF((x) => x && { ...x, [k]: e.target.value });
  const save = async () => { setBusy(true); const { status, ...rest } = f!; const ok = await act(() => rpc('update_history', { p_id: id, p: status !== h!.status ? f : rest }), 'บันทึกรายละเอียดแล้ว'); setBusy(false); if (ok) { onSaved?.(); onClose(); } };
  const nums = [['recipients', 'ผู้รับข้อความ', '1'], ['replies', 'ลูกค้าตอบกลับ', '1'], ['orders', 'ออเดอร์', '1'], ['sales', 'ยอดขาย (บาท)', '0.01']] as const;
  return <Dialog open onClose={onClose} size="lg" title={h ? h.page_name : 'รายละเอียดการบรอด'} desc={h && <span className="tnum">{date(h.work_date)} · รอบที่ {h.round_no} · {h.finished_at ? `${fmtTime(h.started_at)}–${fmtTime(h.finished_at)} น.` : `เริ่ม ${fmtTime(h.started_at)} น. ยังไม่ปิดงาน`} · บรอดโดย {h.broadcaster_name}</span>}
    footer={h && <>{f?.message && <Button variant="outline" icon={ClipboardCopy} className="mr-auto" onClick={() => copyText(f.message)}>คัดลอกข้อความ</Button>}{edit && <Button busy={busy} onClick={save}>บันทึกรายละเอียด</Button>}</>}>
    {err ? <p className="py-10 text-center text-sm text-red-700">{err}</p> : !h || !f ? <Spinner /> : <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm"><StatusBadge status={h.status} /><span className="flex flex-wrap items-center gap-1.5">{h.products.map((p) => <span key={p.sku} className="flex items-center gap-1.5"><SkuChip sku={p.sku} />{p.name}</span>)}</span>{h.category_names && <span className="text-dim">{h.category_names}</span>}<span className="text-dim">ผู้รับผิดชอบ: {h.assignee_name ?? 'ไม่ได้มอบหมาย'}</span></div>
      <fieldset disabled={!edit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2"><Field label="ประเภทการบรอด"><Select value={f.broadcast_type} onChange={set('broadcast_type')}><option value="">ไม่ระบุ</option>{[...new Set([...settings.broadcast_types, ...(f.broadcast_type ? [f.broadcast_type] : [])])].map((t) => <option key={t}>{t}</option>)}</Select></Field>
          <Field label="โปรโมชั่น"><Input value={f.promotion} maxLength={200} onChange={set('promotion')} placeholder="เช่น ซื้อ 1 แถม 1" /></Field></div>
        <div><div className="mb-1 flex items-end justify-between"><span className="text-[13px] font-bold">ข้อความที่ใช้บรอด</span>{edit && <Button size="sm" variant="ghost" icon={HistoryIcon} onClick={() => act(async () => setPast((await rpc<HistoryResult>('search_history', { f: { page_id: h.page_id }, p_limit: 30 })).rows.filter((x) => x.id !== id && (x.message || x.files.length))))}>ใช้ของครั้งก่อน</Button>}</div>
          {past && <div className="mb-2 max-h-44 divide-y overflow-y-auto rounded-lg border">{past.length ? past.map((p) => <button type="button" key={p.id} className="block w-full px-3 py-2 text-left text-sm hover:bg-wash" onClick={() => { setF({ ...f, message: p.message ?? f.message, promotion: f.promotion || (p.promotion ?? ''), broadcast_type: f.broadcast_type || (p.broadcast_type ?? ''), files: [...f.files, ...p.files.filter((x) => !f.files.some((y) => y.path === x.path))] }); setPast(null); }}><span className="text-xs text-dim">{date(p.work_date)}{p.files.length ? ` · ${p.files.length} รูป` : ''}</span><span className="line-clamp-2">{p.message ?? 'มีแต่รูป'}</span></button>) : <p className="px-3 py-4 text-center text-sm text-dim">เพจนี้ยังไม่มีข้อความเก่าที่บันทึกไว้</p>}</div>}
          <Textarea aria-label="ข้อความที่ใช้บรอด" rows={5} value={f.message} onChange={set('message')} /></div>
        <div><span className="mb-1 block text-[13px] font-bold">รูปภาพโปรโมชั่น</span><Images files={f.files} onChange={edit ? (x) => setF((o) => o && { ...o, files: x }) : undefined} /></div>
        <div><div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{nums.map(([k, l, st]) => <Field key={k} label={l}>{edit ? <Input type="number" inputMode="decimal" min={0} step={st} value={f[k]} onChange={set(k)} className="tnum" /> : <span className="tnum">{num(h[k])}</span>}</Field>)}</div><p className="mt-1 text-xs text-dim">ตัวเลขชุดนี้พนักงานกรอกเอง ไม่ได้ดึงจาก Facebook</p></div>
        <Field label="หมายเหตุ"><Textarea rows={2} className="min-h-14" value={f.note} onChange={set('note')} /></Field>
        {isManager && h.status !== 'in_progress' && <Field label="แก้สถานะย้อนหลัง" hint="การแก้ไขทุกครั้งถูกเก็บใน Audit Log"><Select value={f.status} onChange={set('status')} wrap="max-w-xs"><option value="done">{settings.statuses.done.label}</option><option value="problem">{settings.statuses.problem.label}</option><option value="cancelled">ยกเลิก (ไม่นับเป็นการบรอด)</option></Select></Field>}
      </fieldset></div>}</Dialog>;
}
