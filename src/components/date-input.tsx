'use client';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import * as React from 'react';
import { addDays, bkkDate, fmtDate, fmtMonth, weekday } from '@/lib/format';
import { cn } from '@/lib/utils';
import { useApp } from './app-context';
import { Button, IconButton, Popover, Select } from './ui';

const shift = (d: string, n: number) => { const [y, m] = d.split('-').map(Number); return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10); };
/** ช่องเลือกวันที่แบบไทย (พ.ศ.) — ช่อง date ของเบราว์เซอร์แสดง ค.ศ. จึงไม่ใช้ ค่าเข้า/ออกเป็น YYYY-MM-DD */
export function DateInput({ value, onChange, label, min, max, clearable, className }: { value: string; onChange: (v: string) => void; label: string; min?: string; max?: string; clearable?: boolean; className?: string }) {
  const { settings } = useApp(), today = bkkDate(), [open, setOpen] = React.useState(false), [m, setM] = React.useState((value || today).slice(0, 8) + '01');
  const first = addDays(m, -((weekday(m) + 6) % 7)), pick = (d: string) => { onChange(d); setOpen(false); };
  return <Popover open={open} onOpenChange={(o) => { setOpen(o); if (o) setM((value || today).slice(0, 8) + '01'); }} className="w-[268px]" trigger={<button type="button" aria-label={`${label} ${value ? fmtDate(value, 'long') : 'ยังไม่เลือก'}`} title={label} data-value={value} className={cn('tnum inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-md border bg-white px-3 text-left text-sm hover:border-royal/50', !value && 'text-[#7a889d]', className)}><CalendarDays className="size-4 shrink-0 text-dim" />{value ? fmtDate(value, settings.date_format) : label}</button>}>
    <div className="mb-2 flex items-center justify-between"><IconButton label="เดือนก่อน" icon={ChevronLeft} onClick={() => setM(shift(m, -1))} /><b className="text-sm">{fmtMonth(m)}</b><IconButton label="เดือนถัดไป" icon={ChevronRight} onClick={() => setM(shift(m, 1))} /></div>
    <div className="grid grid-cols-7 text-center text-xs text-dim">{['จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส', 'อา'].map((d) => <span key={d} className="py-1">{d}</span>)}</div>
    <div className="grid grid-cols-7 gap-y-0.5">{Array.from({ length: 42 }, (_, i) => addDays(first, i)).map((d) => <button key={d} type="button" data-date={d} disabled={(!!min && d < min) || (!!max && d > max)} aria-label={fmtDate(d, 'long')} aria-pressed={d === value} onClick={() => pick(d)} className={cn('tnum mx-auto size-8 rounded-full text-[13px] hover:bg-wash disabled:opacity-30', d.slice(0, 7) !== m.slice(0, 7) && 'text-[#9aa7ba]', d === today && 'font-bold text-navy ring-1 ring-navy/40', d === value && 'bg-navy font-bold text-white hover:bg-navy')}>{Number(d.slice(8))}</button>)}</div>
    <div className="mt-2 flex justify-between border-t pt-2"><Button size="sm" variant="ghost" onClick={() => pick(today)}>วันนี้</Button>{clearable && <Button size="sm" variant="ghost" disabled={!value} onClick={() => pick('')}>ไม่กำหนด</Button>}</div></Popover>;
}
const two = (n: number) => String(n).padStart(2, '0');
export function TimeInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [h, mi] = value.split(':'), mins = [...new Set([...Array.from({ length: 12 }, (_, i) => two(i * 5)), mi])].sort();
  return <span className="flex items-center gap-1.5"><Select aria-label="ชั่วโมง" value={h} onChange={(e) => onChange(`${e.target.value}:${mi}`)} wrap="flex-1">{Array.from({ length: 24 }, (_, i) => <option key={i}>{two(i)}</option>)}</Select>:<Select aria-label="นาที" value={mi} onChange={(e) => onChange(`${h}:${e.target.value}`)} wrap="flex-1">{mins.map((x) => <option key={x}>{x}</option>)}</Select><span className="text-sm">น.</span></span>;
}
