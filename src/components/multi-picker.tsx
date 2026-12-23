'use client';
import { Search, X } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';
import { Button, Checkbox, Input } from './ui';

export interface Opt { id: string; label: string; sub?: string; mono?: boolean }
/** รายการเลือกหลายตัว ค้นหาได้ วางหลาย SKU คั่นด้วยเว้นวรรค/ลูกน้ำได้ รองรับหลายพันรายการ */
export function MultiPicker({ options, value, onChange, placeholder, height = 220, extra }: { options: Opt[]; value: string[]; onChange: (v: string[]) => void; placeholder: string; height?: number; extra?: React.ReactNode }) {
  const [q, setQ] = React.useState(''), dq = React.useDeferredValue(q), sel = React.useMemo(() => new Set(value), [value]);
  const found = React.useMemo(() => {
    const t = dq.trim().toLowerCase(); if (!t) return [...options].sort((a, b) => Number(sel.has(b.id)) - Number(sel.has(a.id)));
    const multi = t.split(/[\s,;]+/), exact = multi.length > 1 ? options.filter((o) => multi.includes(o.label.toLowerCase())) : [];
    return exact.length ? exact : options.filter((o) => (o.label + ' ' + (o.sub ?? '')).toLowerCase().includes(t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dq, options]);
  const all = found.length > 0 && found.every((o) => sel.has(o.id));
  return <div className="overflow-hidden rounded-lg border"><div className="relative border-b"><Search className="absolute left-3 top-2.5 size-4 text-dim" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} aria-label={placeholder} className="rounded-none border-0 pl-9" /></div>
    <div className="thin-scroll overflow-y-auto" style={{ maxHeight: height }}>{found.slice(0, 150).map((o) => <div key={o.id} className={cn('flex items-center gap-2.5 px-3 py-1.5 hover:bg-wash', sel.has(o.id) && 'bg-[#f3f7ff]')}><Checkbox label={o.label} checked={sel.has(o.id)} onChange={(v) => onChange(v ? [...value, o.id] : value.filter((x) => x !== o.id))} />
      <button type="button" tabIndex={-1} className="min-w-0 flex-1 truncate text-left text-sm" onClick={() => onChange(sel.has(o.id) ? value.filter((x) => x !== o.id) : [...value, o.id])}><span className={cn(o.mono && 'font-bold text-navy')}>{o.label}</span>{o.sub && <span className="text-dim"> {o.sub}</span>}</button></div>)}
      {!found.length && <p className="px-3 py-6 text-center text-sm text-dim">ไม่พบรายการที่ค้นหา</p>}{found.length > 150 && <p className="px-3 py-2 text-xs text-dim">แสดง 150 จาก {found.length.toLocaleString()} รายการ พิมพ์ค้นหาเพื่อให้แคบลง</p>}</div>
    <div className="flex flex-wrap items-center gap-1 border-t bg-canvas px-2 py-1 text-[13px]"><span className="tnum mr-auto pl-1">เลือกแล้ว <b>{value.length.toLocaleString()}</b></span>{extra}
      <Button size="sm" variant="ghost" disabled={!found.length} onClick={() => { const f = new Set(found.map((o) => o.id)); onChange(all ? value.filter((x) => !f.has(x)) : [...new Set([...value, ...f])]); }}>{all ? 'เอาออก' : 'เลือก'}ที่แสดง ({found.length.toLocaleString()})</Button><Button size="sm" variant="ghost" icon={X} disabled={!value.length} onClick={() => onChange([])}>ล้าง</Button></div></div>;
}
