'use client';
import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';
import { useApp } from './app-context';
import { Checkbox } from './ui';

export interface Column<T> { key: string; header: string; width: number; min?: number; sort?: (r: T) => string | number | null; render: (r: T, i: number) => React.ReactNode; className?: string; pin?: 'right'; title?: string }
export type Sort = { key: string; dir: 1 | -1 };
const collator = new Intl.Collator('th', { numeric: true, sensitivity: 'base' });

export function sortRows<T>(rows: T[], cols: Column<T>[], s: Sort | null): T[] {
  const f = s && cols.find((c) => c.key === s.key)?.sort; if (!f) return rows;
  return rows.map((r) => [f(r), r] as const).sort(([a], [b]) => (a == null || a === '' ? (b == null || b === '' ? 0 : 1) : b == null || b === '' ? -1 : (typeof a === 'number' && typeof b === 'number' ? a - b : collator.compare(String(a), String(b))) * s!.dir)).map(([, r]) => r);
}

/** ตารางแบบ Virtualized: หัวตารางค้าง ปรับความกว้างคอลัมน์ได้ จำค่าไว้ต่อผู้ใช้ */
export function DataTable<T>({ id, rows, columns, rowKey, rowHeight = 56, sort, onSort, selected, onSelect, empty, rowClass, onRowClick, busy }: {
  id: string; rows: T[]; columns: Column<T>[]; rowKey: (r: T, i: number) => string; rowHeight?: number; sort?: Sort | null; onSort?: (s: Sort) => void;
  selected?: Set<string>; onSelect?: (s: Set<string>) => void; empty?: React.ReactNode; rowClass?: (r: T) => string | undefined; onRowClick?: (r: T) => void; busy?: boolean;
}) {
  const { pref, setPref } = useApp();
  const box = React.useRef<HTMLDivElement>(null), last = React.useRef<number | null>(null);
  const [w, setW] = React.useState<Record<string, number>>(() => pref('cols_' + id, {}));
  const [view, setView] = React.useState({ top: 0, h: 800 });
  React.useLayoutEffect(() => { const el = box.current!; const ro = new ResizeObserver(() => setView((v) => ({ ...v, h: el.clientHeight }))); ro.observe(el); return () => ro.disconnect(); }, []);
  React.useEffect(() => { const el = box.current!; if (el.scrollTop > rows.length * rowHeight) el.scrollTop = 0; }, [rows.length, rowHeight]);
  const width = (c: Column<T>) => w[c.key] ?? c.width, total = columns.reduce((a, c) => a + width(c), selected ? 44 : 0);
  const from = Math.max(0, Math.floor(view.top / rowHeight) - 8), to = Math.min(rows.length, Math.ceil((view.top + view.h) / rowHeight) + 8);
  const resize = (c: Column<T>, x0: number) => {
    const w0 = width(c); let v = w0;
    const mv = (e: PointerEvent) => { v = Math.max(c.min ?? 56, Math.round(w0 + (e.clientX - x0) * (c.pin ? -1 : 1))); setW((p) => ({ ...p, [c.key]: v })); };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); document.body.style.cursor = ''; setPref('cols_' + id, { ...w, [c.key]: v }); };
    document.body.style.cursor = 'col-resize'; addEventListener('pointermove', mv); addEventListener('pointerup', up);
  };
  const toggle = (i: number, on: boolean, shift: boolean) => {
    const s = new Set(selected), a = shift && last.current != null ? Math.min(last.current, i) : i, b = shift && last.current != null ? Math.max(last.current, i) : i;
    for (let k = a; k <= b; k++) { const id = rowKey(rows[k], k); if (on) s.add(id); else s.delete(id); } last.current = i; onSelect!(s);
  };
  const nSel = selected ? rows.reduce((n, r, i) => n + (selected.has(rowKey(r, i)) ? 1 : 0), 0) : 0;
  const cell = (c: Column<T>) => ({ width: width(c), flex: `1 0 ${width(c)}px` });
  return <div ref={box} onScroll={(e) => { const t = e.currentTarget.scrollTop; setView((v) => (Math.abs(v.top - t) >= rowHeight / 2 || t === 0 ? { ...v, top: t } : v)); }} className="thin-scroll relative min-h-0 flex-1 overflow-auto" role="table" aria-rowcount={rows.length} aria-busy={busy} data-table={id}>
    <div style={{ minWidth: total }}>
      <div role="row" className="sticky top-0 z-20 flex h-10 border-b bg-[#eaf0fb] text-[13px] font-bold text-navy-dark">
        {selected && <div role="columnheader" className="flex w-11 shrink-0 items-center justify-center"><Checkbox label={`เลือกทั้งหมด ${rows.length} รายการที่แสดง`} checked={nSel === 0 ? false : nSel === rows.length ? true : 'indeterminate'} onChange={() => { const all = nSel === rows.length, s = new Set(selected); rows.forEach((r, i) => (all ? s.delete(rowKey(r, i)) : s.add(rowKey(r, i)))); onSelect!(s); }} /></div>}
        {columns.map((c) => <div key={c.key} role="columnheader" title={c.title} aria-sort={sort?.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined} style={cell(c)} className={cn('relative flex items-center', c.pin && 'sticky right-0 border-l bg-[#eaf0fb]')}>
          {c.sort && onSort ? <button className="flex h-full min-w-0 flex-1 items-center gap-1 px-2.5 text-left hover:text-navy" onClick={() => onSort({ key: c.key, dir: sort?.key === c.key && sort.dir === 1 ? -1 : 1 })}><span className="truncate">{c.header}</span>
            {sort?.key === c.key ? (sort.dir === 1 ? <ArrowUp className="size-3.5 shrink-0" /> : <ArrowDown className="size-3.5 shrink-0" />) : <ChevronsUpDown className="size-3.5 shrink-0 opacity-40" />}</button> : <span className="truncate px-2.5">{c.header}</span>}
          <span aria-hidden title="ลากเพื่อปรับความกว้าง ดับเบิลคลิกเพื่อคืนค่า" onPointerDown={(e) => { e.preventDefault(); resize(c, e.clientX); }} onDoubleClick={() => { const n = { ...w }; delete n[c.key]; setW(n); setPref('cols_' + id, n); }}
            className={cn('absolute top-2 h-6 w-2 cursor-col-resize touch-none before:absolute before:inset-y-0 before:left-1/2 before:w-px before:bg-royal/30 hover:before:w-0.5 hover:before:bg-royal', c.pin ? 'left-0' : 'right-0')} /></div>)}
      </div>
      <div style={{ height: rows.length * rowHeight, position: 'relative' }}>
        {rows.slice(from, to).map((r, k) => { const i = from + k, id = rowKey(r, i), on = selected?.has(id), tone = rowClass?.(r);
          return <div key={id} role="row" aria-rowindex={i + 1} aria-selected={on} data-row={id} onClick={onRowClick ? () => onRowClick(r) : undefined} style={{ height: rowHeight, transform: `translateY(${i * rowHeight}px)` }}
            className={cn('group absolute inset-x-0 top-0 flex border-b bg-white hover:bg-[#f7faff]', tone, on && 'bg-wash hover:bg-wash', onRowClick && 'cursor-pointer')}>
            {selected && <div role="cell" className="flex w-11 shrink-0 items-center justify-center" onClickCapture={(e) => { if (e.shiftKey) { e.preventDefault(); e.stopPropagation(); getSelection()?.removeAllRanges(); toggle(i, !on, true); } }}><Checkbox label="เลือกแถวนี้" checked={!!on} onChange={(v) => toggle(i, v, false)} /></div>}
            {columns.map((c) => <div key={c.key} role="cell" data-col={c.key} style={cell(c)} className={cn('flex min-w-0 items-center px-2.5 text-sm', c.pin && 'sticky right-0 z-10 border-l bg-inherit', c.className)}>{c.render(r, i)}</div>)}
          </div>; })}
      </div>
    </div>
    {!rows.length && <div className="sticky left-0">{empty}</div>}
  </div>;
}
