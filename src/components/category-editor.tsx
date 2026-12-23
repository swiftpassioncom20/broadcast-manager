'use client';
import { ArrowDown, ArrowUp, Plus } from 'lucide-react';
import * as React from 'react';
import { rpc } from '@/lib/supabase-client';
import type { Category } from '@/lib/types';
import { act, useApp } from './app-context';
import { Button, Checkbox, IconButton, Input } from './ui';

export function CategoryEditor({ counts }: { counts?: Map<string, { products: number; pages: number }> }) {
  const { categories, refresh, canEdit } = useApp(), [name, setName] = React.useState(''), [color, setColor] = React.useState('#3B82F6'), [busy, setBusy] = React.useState(false);
  const move = (i: number, d: number) => { const ids = categories.map((c) => c.id); [ids[i], ids[i + d]] = [ids[i + d], ids[i]]; act(async () => { await rpc('reorder_categories', { p_ids: ids }); await refresh(); }); };
  const save = (c: Partial<Category>, ok = 'บันทึกหมวดหมู่แล้ว') => act(async () => { await rpc('save_category', { p: c }); await refresh(); }, ok);
  return <div className="max-w-3xl"><div className="divide-y rounded-lg border">{categories.map((c, i) => <CatRow key={c.id + c.name + c.color} c={c} edit={canEdit} onSave={save} info={counts && <span className="tnum hidden w-44 text-right text-[13px] text-dim sm:block">{(counts.get(c.id)?.products ?? 0).toLocaleString()} สินค้า · {(counts.get(c.id)?.pages ?? 0).toLocaleString()} เพจ</span>}>
    {canEdit && <><IconButton label="เลื่อนขึ้น" icon={ArrowUp} disabled={i === 0} onClick={() => move(i, -1)} /><IconButton label="เลื่อนลง" icon={ArrowDown} disabled={i === categories.length - 1} onClick={() => move(i, 1)} /></>}</CatRow>)}</div>
    {canEdit && <form className="mt-3 flex items-center gap-2" onSubmit={async (e) => { e.preventDefault(); setBusy(true); if (await save({ name, color }, 'เพิ่มหมวดหมู่แล้ว')) setName(''); setBusy(false); }}><input type="color" aria-label="สีของหมวดหมู่ใหม่" value={color} onChange={(e) => setColor(e.target.value)} className="size-9 rounded border p-0.5" /><Input aria-label="ชื่อหมวดหมู่ใหม่" placeholder="ชื่อหมวดหมู่ใหม่" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className="max-w-72" /><Button type="submit" icon={Plus} busy={busy} disabled={!name.trim()}>เพิ่มหมวดหมู่</Button></form>}</div>;
}
function CatRow({ c, edit, onSave, info, children }: { c: Category; edit: boolean; onSave: (c: Partial<Category>) => void; info?: React.ReactNode; children?: React.ReactNode }) {
  const [n, setN] = React.useState(c.name), [col, setCol] = React.useState(c.color);
  return <div className="flex items-center gap-2 px-3 py-2"><input type="color" aria-label={`สี ${c.name}`} title="เปลี่ยนสี" disabled={!edit} value={col} onChange={(e) => setCol(e.target.value)} onBlur={() => col !== c.color && onSave({ ...c, name: n, color: col })} className="size-8 rounded border p-0.5" />
    <Input aria-label={`ชื่อหมวดหมู่ ${c.name}`} disabled={!edit} value={n} maxLength={60} onChange={(e) => setN(e.target.value)} onBlur={() => n.trim() && n !== c.name ? onSave({ ...c, name: n, color: col }) : setN(n.trim() ? n : c.name)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} className="min-w-0 flex-1" />{info}
    <span className="flex items-center gap-1.5 text-[13px]"><Checkbox label={`แสดง ${c.name} ในตัวกรอง`} disabled={!edit} checked={c.is_active} onChange={(v) => onSave({ ...c, is_active: v })} />แสดง</span>{children}</div>;
}
