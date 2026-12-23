'use client';
import { CircleAlert, CircleCheck, ClipboardPaste, FileUp, Plus, TriangleAlert } from 'lucide-react';
import * as React from 'react';
import { useApp } from '@/components/app-context';
import { DataTable, type Column } from '@/components/data-table';
import { Button, CheckRow, Dialog, Segmented, Select, Spinner, Tip } from '@/components/ui';
import { readTable } from '@/lib/excel';
import { detect, FIELDS, parseDelimited, tidy, toRecords, type Field, type Mapping } from '@/lib/import';
import { rpc, thaiError } from '@/lib/supabase-client';
import { cn } from '@/lib/utils';

interface RowResult { errors: string[]; warnings: string[]; actions: string[]; dup: boolean }
interface Result { products_added: number; pages_added: number; updated: number; links_added: number; skipped: number; errors: number; duplicates: number; rows: RowResult[] }
type Mode = 'skip' | 'update' | 'link_only';
const MAX = 5000;

export function ImportDialog({ start, onClose, onDone }: { start: 'paste' | 'file'; onClose: () => void; onDone: () => void }) {
  const { categories, staff } = useApp();
  const [raw, setRaw] = React.useState<string[][] | null>(null), [head, setHead] = React.useState(false), [map, setMap] = React.useState<Mapping>([]), [mode, setMode] = React.useState<Mode>('skip');
  const [pv, setPv] = React.useState<Result | null>(null), [checking, setChecking] = React.useState(false), [err, setErr] = React.useState(''), [busy, setBusy] = React.useState(false), [res, setRes] = React.useState<Result | null>(null), [only, setOnly] = React.useState<'all' | 'dup' | 'bad'>('all'), [over, setOver] = React.useState(false);
  const file = React.useRef<HTMLInputElement>(null), seq = React.useRef(0);

  const take = (rows: string[][]) => {
    if (!rows.length) return setErr('ไม่พบข้อมูลในสิ่งที่วางหรือไฟล์นี้');
    if (rows.length > MAX + 1) return setErr(`มี ${rows.length.toLocaleString()} แถว นำเข้าได้ครั้งละไม่เกิน ${MAX.toLocaleString()} แถว แบ่งเป็นหลายรอบ`);
    const d = detect(rows, categories.map((c) => c.name), staff.map((s) => s.full_name)); setErr(''); setHead(d.hasHeader); setMap(d.mapping); setRaw(rows); setRes(null); setPv(null);
  };
  const open = async (f?: File) => { if (!f) return; setErr(''); setChecking(true); try { take(await readTable(f)); } catch (e) { setErr(thaiError(e)); } setChecking(false); };
  const body = React.useMemo(() => (raw ? (head ? raw.slice(1) : raw) : []), [raw, head]);
  const recs = React.useMemo(() => toRecords(body, map), [body, map]);
  const mapped = map.includes('sku') || map.includes('fb_page_id') || map.includes('page_url') || map.includes('inbox_url');

  // ตรวจกับฐานข้อมูลจริงทุกครั้งที่แก้ข้อมูล จับคู่คอลัมน์ หรือเปลี่ยนวิธีจัดการข้อมูลซ้ำ
  React.useEffect(() => {
    if (!raw || res) return; const s = ++seq.current;
    if (!recs.length || !mapped) { setPv(null); setChecking(false); return; }
    setChecking(true);
    const t = setTimeout(async () => { try { const r = await rpc<Result>('import_rows', { p_rows: recs, p_mode: mode, p_dry: true }); if (s === seq.current) { setPv(r); setErr(''); } } catch (e) { if (s === seq.current) { setErr(thaiError(e)); setPv(null); } } if (s === seq.current) setChecking(false); }, 500);
    return () => clearTimeout(t);
  }, [recs, mode, raw, res, mapped]);

  const commit = async () => { if (busy || !pv) return; setBusy(true); try { setRes(await rpc<Result>('import_rows', { p_rows: recs, p_mode: mode, p_dry: false })); setErr(''); onDone(); } catch (e) { setErr(thaiError(e)); } setBusy(false); };
  const edit = (i: number, c: number, v: string) => setRaw((o) => { const n = [...o!], k = i + (head ? 1 : 0); n[k] = n[k].map((x, j) => (j === c ? v : x)); return n; });
  const view = React.useMemo(() => body.map((r, i) => ({ r, i })).filter(({ i }) => only === 'all' || !pv || (only === 'dup' ? pv.rows[i]?.dup : pv.rows[i]?.errors.length > 0 || pv.rows[i]?.warnings.length > 0)), [body, only, pv]);
  const nBad = pv ? pv.rows.filter((r) => r.errors.length || r.warnings.length).length : 0;
  const willDo = pv ? pv.products_added + pv.pages_added + pv.updated + pv.links_added : 0;

  const cols: Column<{ r: string[]; i: number }>[] = raw ? [
    { key: '_n', header: '#', width: 56, render: ({ i }) => <span className="tnum text-dim">{i + 1}</span> },
    { key: '_s', header: 'ผลตรวจ', width: 210, render: ({ i }) => { const x = pv?.rows[i]; if (!x) return <span className="text-dim">…</span>;
      if (x.errors.length) return <Tip label={x.errors.join('\n')}><span className="flex min-w-0 items-center gap-1.5 text-[13px] text-red-700"><CircleAlert className="size-4 shrink-0" /><span className="truncate">{x.errors[0]}</span></span></Tip>;
      const t = x.actions.length ? x.actions.join(' + ') : mode === 'link_only' && !x.dup ? 'ข้าม (ยังไม่มีในระบบ)' : 'ข้าม (มีอยู่แล้ว)';
      return <Tip label={x.warnings.join('\n')}><span className={cn('flex min-w-0 items-center gap-1.5 text-[13px]', x.actions.length ? 'text-green-800' : 'text-dim')}>{x.warnings.length ? <TriangleAlert className="size-4 shrink-0 text-orange-600" /> : x.actions.length ? <CircleCheck className="size-4 shrink-0" /> : null}<span className="truncate">{t}</span></span></Tip>; } },
    ...raw[0].map((_, c) => ({ key: 'c' + c, width: map[c] === 'product_name' || map[c] === 'page_name' || map[c]?.endsWith('_url') ? 220 : 160, min: 90, header: map[c] ? FIELDS.find((f) => f.key === map[c])!.label : `คอลัมน์ ${c + 1} (ไม่นำเข้า)`,
      render: ({ r, i }: { r: string[]; i: number }) => <Cell value={r[c] ?? ''} off={!map[c]} label={`แถว ${i + 1} ${map[c] || 'คอลัมน์ ' + (c + 1)}`} onSave={(v) => edit(i, c, v)} />, className: 'px-1' })),
  ] : [];

  if (res) return <Dialog open onClose={onClose} title={res.errors ? 'นำเข้าแล้ว แต่มีบางแถวที่ไม่ผ่าน' : 'นำเข้าข้อมูลเรียบร้อย'} footer={<>{res.errors > 0 && <Button variant="outline" onClick={() => { const bad = body.filter((_, i) => res.rows[i].errors.length); setRaw(head ? [raw![0], ...bad] : bad); setRes(null); setPv(null); }}>แก้เฉพาะแถวที่ผิดพลาด</Button>}<Button onClick={onClose}>เสร็จสิ้น</Button></>}>
    <dl className="divide-y">{([['สินค้าที่เพิ่มใหม่', res.products_added], ['เพจที่เพิ่มใหม่', res.pages_added], ['ข้อมูลที่อัปเดต', res.updated], ['ความสัมพันธ์ SKU กับเพจที่เพิ่ม', res.links_added], ['ข้อมูลที่ข้าม', res.skipped], ['รายการที่มีข้อผิดพลาด', res.errors]] as const).map(([l, n]) => <div key={l} className="flex justify-between py-2.5"><dt>{l}</dt><dd className={cn('tnum text-lg font-bold', l.includes('ผิดพลาด') && n > 0 && 'text-red-700')}>{n.toLocaleString()}</dd></div>)}</dl></Dialog>;

  return <Dialog open onClose={onClose} size={raw ? 'xl' : 'lg'} title={raw ? 'ตรวจข้อมูลก่อนนำเข้า' : start === 'paste' ? 'วางข้อมูลจาก Excel' : 'อัปโหลดไฟล์ Excel หรือ CSV'} desc={raw ? 'ยังไม่มีอะไรถูกบันทึก จนกว่าจะกดนำเข้า คลิกช่องเพื่อแก้ไขได้เลย' : undefined}
    footer={raw && <><Button variant="outline" className="mr-auto" onClick={() => { setRaw(null); setPv(null); setErr(''); }}>เริ่มใหม่</Button>{err && <span className="text-sm text-red-700">{err}</span>}<Button variant="outline" onClick={onClose}>ยกเลิกการนำเข้า</Button><Button busy={busy} disabled={!pv || checking || !willDo} onClick={commit}>{pv && !willDo ? 'ไม่มีข้อมูลใหม่ให้นำเข้า' : `นำเข้า ${pv ? (recs.length - pv.errors - pv.skipped).toLocaleString() : ''} แถว`}</Button></>}>
    {!raw ? <div className="space-y-3">
      {start === 'paste' ? <textarea autoFocus aria-label="วางข้อมูลจาก Excel ที่นี่" placeholder={'เลือกเซลล์ใน Excel → Ctrl+C → คลิกที่นี่ → Ctrl+V\n\nมีหัวตารางหรือไม่มีก็ได้ คอลัมน์เรียงแบบไหนก็ได้'} onPaste={(e) => { e.preventDefault(); take(parseDelimited(e.clipboardData.getData('text/plain'), '\t')); }} onChange={(e) => e.target.value.includes('\n') && take(parseDelimited(e.target.value))} className="h-64 w-full rounded-lg border-2 border-dashed border-royal/50 bg-canvas p-5 text-center text-sm leading-relaxed outline-none focus:border-navy focus:bg-white" />
        : <button className={cn('flex h-64 w-full flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed border-royal/50 bg-canvas', over && 'border-navy bg-wash')} onClick={() => file.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); open(e.dataTransfer.files[0]); }}>{checking ? <Spinner label="กำลังอ่านไฟล์…" /> : <><FileUp className="size-9 text-royal" strokeWidth={1.5} /><b>ลากไฟล์มาวาง หรือคลิกเพื่อเลือกไฟล์</b><span className="text-sm text-dim">.xlsx .xls .csv ไม่เกิน {MAX.toLocaleString()} แถว อ่านชีตแรกที่มีข้อมูล</span></>}</button>}
      <input ref={file} type="file" hidden accept=".xlsx,.xls,.xlsm,.csv,.tsv" onChange={(e) => { open(e.target.files?.[0]); e.target.value = ''; }} />
      {err && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>}
      <div className="text-sm"><b>คอลัมน์ที่รองรับ</b><p className="text-dim">{FIELDS.map((f) => f.label).join(' · ')}</p><p className="mt-2 text-dim">Page ID ที่ยาวเกิน 15 หลัก ให้ตั้งคอลัมน์ใน Excel เป็น Text ก่อน ไม่งั้น Excel จะเปลี่ยนเลขท้ายเป็น 0</p></div>
      <Button variant="soft" icon={Plus} onClick={() => { setRaw(Array.from({ length: 10 }, () => FIELDS.map(() => ''))); setHead(false); setMap(FIELDS.map((f) => f.key)); }}>พิมพ์เองในตารางเปล่า</Button></div>
    : <div className="flex h-full min-h-[420px] flex-col gap-3">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3"><div><span className="mb-1 block text-[13px] font-bold">ถ้าเจอข้อมูลที่มีอยู่แล้ว</span><Segmented<Mode> label="วิธีจัดการข้อมูลซ้ำ" value={mode} onChange={setMode} options={[{ value: 'skip', label: 'ข้ามข้อมูลซ้ำ' }, { value: 'update', label: 'อัปเดตข้อมูลเดิม' }, { value: 'link_only', label: 'เพิ่มเฉพาะความสัมพันธ์ SKU–เพจ' }]} /></div>
        <p className="max-w-md flex-1 text-[13px] text-dim">{{ skip: 'เพิ่มสินค้า เพจ และความสัมพันธ์ที่ยังไม่มี ไม่แตะรายละเอียดของรายการเดิม', update: 'เขียนทับรายการเดิมด้วยค่าใหม่ ช่องที่เว้นว่างจะไม่ลบค่าเดิม และเพิ่มรายการใหม่ให้ด้วย', link_only: 'ผูก SKU กับเพจที่มีอยู่แล้วทั้งคู่เท่านั้น ไม่สร้างสินค้าหรือเพจใหม่' }[mode]}</p>
        <CheckRow label="แถวแรกเป็นหัวตาราง" checked={head} onChange={setHead} /></div>
      {mode === 'update' && pv && pv.updated > 0 && <p role="alert" className="flex items-center gap-2 rounded-md bg-orange-50 px-3 py-2 text-sm text-orange-900"><TriangleAlert className="size-4 shrink-0" />จะเขียนทับข้อมูลเดิม {pv.updated.toLocaleString()} รายการ ค่าเดิมดูย้อนได้ใน Audit Log</p>}
      <details open className="rounded-lg border px-3 py-2"><summary className="cursor-pointer text-[13px] font-bold">จับคู่คอลัมน์</summary><div className="mt-2 grid grid-cols-2 gap-2 pb-1 sm:grid-cols-4 lg:grid-cols-6">{raw[0].map((_, c) => <label key={c} className="block"><span className="mb-0.5 block truncate text-xs text-dim" title={(head ? raw[0][c] : body[0]?.[c]) || ''}>{(head ? raw[0][c] : body.find((r) => r[c])?.[c]) || `คอลัมน์ ${c + 1}`}</span>
        <Select value={map[c]} className={cn('h-8 text-[13px]', map[c] && 'border-navy/40')} onChange={(e) => { const v = e.target.value as Field | ''; setMap(map.map((m, j) => (j === c ? v : m === v ? '' : m))); }}><option value="">ไม่นำเข้า</option>{FIELDS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</Select></label>)}</div></details>
      <div className="flex flex-wrap items-center gap-3"><Segmented label="แสดงแถว" value={only} onChange={setOnly} options={[{ value: 'all', label: `ทั้งหมด ${body.length.toLocaleString()}` }, { value: 'dup', label: `มีอยู่แล้ว ${pv?.duplicates.toLocaleString() ?? '…'}` }, { value: 'bad', label: `ต้องตรวจ ${pv ? nBad.toLocaleString() : '…'}` }]} />
        {checking ? <span className="text-sm text-dim">กำลังตรวจกับฐานข้อมูล…</span> : pv ? <span className="tnum text-sm">สินค้าใหม่ <b>{pv.products_added.toLocaleString()}</b> · เพจใหม่ <b>{pv.pages_added.toLocaleString()}</b> · อัปเดต <b>{pv.updated.toLocaleString()}</b> · ผูก SKU–เพจ <b>{pv.links_added.toLocaleString()}</b> · ข้าม <b>{pv.skipped.toLocaleString()}</b> · <span className={cn(pv.errors && 'text-red-700')}>ผิดพลาด <b>{pv.errors.toLocaleString()}</b></span></span> : !mapped && <span className="text-sm text-red-700">จับคู่อย่างน้อย SKU, Page ID หรือ URL เพจ 1 คอลัมน์</span>}
        <Button size="sm" variant="ghost" icon={Plus} className="ml-auto" onClick={() => { setRaw([...raw, raw[0].map(() => '')]); setOnly('all'); }}>เพิ่มแถว</Button><Button size="sm" variant="ghost" onClick={() => { const t = tidy(body); if (t.length) setRaw(head ? [raw[0], ...t] : t); }}>ลบแถวว่าง</Button></div>
      <div className="flex min-h-64 flex-1 overflow-hidden rounded-lg border"><DataTable id="import" rows={view} columns={cols} rowKey={(x) => String(x.i)} rowHeight={40} rowClass={({ i }) => (pv?.rows[i]?.errors.length ? 'bg-red-50 hover:bg-red-50' : undefined)} empty={<p className="py-10 text-center text-sm text-dim">ไม่มีแถวในกลุ่มนี้</p>} /></div></div>}</Dialog>;
}
function Cell({ value, onSave, off, label }: { value: string; onSave: (v: string) => void; off: boolean; label: string }) {
  const [v, setV] = React.useState(value); React.useEffect(() => setV(value), [value]);
  return <input aria-label={label} title={value} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onSave(v.trim())} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} className={cn('h-8 w-full truncate rounded border border-transparent bg-transparent px-1.5 text-[13px] outline-none hover:border-line focus:border-royal focus:bg-white', off && 'text-dim line-through')} />;
}
export const ImportButtons = ({ onOpen }: { onOpen: (m: 'paste' | 'file') => void }) => <><Button icon={ClipboardPaste} onClick={() => onOpen('paste')}>วางข้อมูลจาก Excel</Button><Button variant="outline" icon={FileUp} onClick={() => onOpen('file')}>อัปโหลดไฟล์</Button></>;
