'use client';
import * as React from 'react';
import { toast } from 'sonner';
import { rpc } from '@/lib/supabase-client';
import { act, useApp } from './app-context';
import { MultiPicker } from './multi-picker';
import { Button, Dialog, Field, Input, Segmented, Select } from './ui';

export interface AssignPage { id: string; name: string; skus: { id: string; sku: string; name: string }[]; cats: string[] }
export function AssignDialog({ pages, selected, scope: s0, onClose, onDone }: { pages: AssignPage[]; selected: string[]; scope: 'today' | 'default'; onClose: () => void; onDone: () => void }) {
  const { staff, categories } = useApp();
  const [by, setBy] = React.useState<'sel' | 'sku' | 'cat'>(selected.length ? 'sel' : 'sku'), [skus, setSkus] = React.useState<string[]>([]), [cats, setCats] = React.useState<string[]>([]);
  const [to, setTo] = React.useState(''), [scope, setScope] = React.useState(s0), [reason, setReason] = React.useState(''), [busy, setBusy] = React.useState(false);
  const skuOpts = React.useMemo(() => { const m = new Map<string, { id: string; label: string; sub: string; mono: true }>(); pages.forEach((p) => p.skus.forEach((x) => m.set(x.id, { id: x.id, label: x.sku, sub: x.name, mono: true }))); return [...m.values()].sort((a, b) => a.label.localeCompare(b.label, 'th', { numeric: true })); }, [pages]);
  const ids = React.useMemo(() => by === 'sel' ? selected : pages.filter((p) => by === 'sku' ? p.skus.some((x) => skus.includes(x.id)) : p.cats.some((c) => cats.includes(c))).map((p) => p.id), [by, selected, pages, skus, cats]);
  const go = async () => { setBusy(true); const ok = await act(async () => { let n = 0; for (let i = 0; i < ids.length; i += 500) n += await rpc<number>('assign_pages', { p_page_ids: ids.slice(i, i + 500), p_assignee: to === 'none' ? null : to, p_scope: scope, p_reason: reason || null }); toast.success(n ? `${to === 'none' ? 'ยกเลิกการมอบหมาย' : 'มอบหมาย'}แล้ว ${n.toLocaleString()} เพจ` : 'ทุกเพจเป็นของคนนี้อยู่แล้ว'); }); setBusy(false); if (ok) { onDone(); onClose(); } };
  return <Dialog open onClose={onClose} title="มอบหมายผู้รับผิดชอบ" footer={<><span className="tnum mr-auto text-sm">จะมีผลกับ <b>{ids.length.toLocaleString()}</b> เพจ</span><Button busy={busy} disabled={!ids.length || !to} onClick={go}>{to === 'none' ? 'ยกเลิกการมอบหมาย' : 'มอบหมาย'}</Button></>}>
    <div className="space-y-4"><Segmented label="เลือกเพจตาม" value={by} onChange={setBy} options={[...(selected.length ? [{ value: 'sel' as const, label: `ที่เลือกไว้ (${selected.length.toLocaleString()})` }] : []), { value: 'sku', label: 'ตาม SKU' }, { value: 'cat', label: 'ตามหมวดหมู่' }]} />
      {by === 'sku' && <MultiPicker options={skuOpts} value={skus} onChange={setSkus} placeholder="ค้นหาหรือวางหลาย SKU" />}
      {by === 'cat' && <MultiPicker options={categories.map((c) => ({ id: c.id, label: c.name }))} value={cats} onChange={setCats} placeholder="ค้นหาหมวดหมู่" />}
      <Field label="ผู้รับผิดชอบ" required><Select value={to} onChange={(e) => setTo(e.target.value)}><option value="">เลือกพนักงาน</option>{staff.filter((x) => x.is_active).map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}<option value="none">— ไม่มีผู้รับผิดชอบ (ยกเลิกการมอบหมาย) —</option></Select></Field>
      <div><span className="mb-1 block text-[13px] font-bold">มีผลเมื่อไหร่</span><Segmented label="มีผลเมื่อไหร่" value={scope} onChange={setScope} options={[{ value: 'today', label: 'เฉพาะวันนี้' }, { value: 'default', label: 'ประจำทุกวัน' }]} /></div>
      <Field label="เหตุผล" hint="ต้องใส่เมื่อเปลี่ยนคนระหว่างที่เพจกำลังบรอดอยู่"><Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} /></Field></div></Dialog>;
}
