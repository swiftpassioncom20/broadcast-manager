'use client';
import { ExternalLink, FileDown, MessageCircleMore, PackageSearch, Pause, PencilLine, Play, Plus, Search, Tag, UserRoundPlus, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import * as React from 'react';
import { toast } from 'sonner';
import { act, Avatar, CatTag, useApp } from '@/components/app-context';
import { AssignDialog } from '@/components/assign-dialog';
import { CategoryEditor } from '@/components/category-editor';
import { DataTable, sortRows, type Column, type Sort } from '@/components/data-table';
import { SkuChip, SkuList } from '@/components/history-dialog';
import { MultiPicker } from '@/components/multi-picker';
import { Button, Dialog, Empty, Field, IconButton, Input, Pill, Segmented, Select, Spinner, Textarea, useAsk } from '@/components/ui';
import { exportXlsx } from '@/lib/excel';
import { bkkDate } from '@/lib/format';
import { rpc, thaiError } from '@/lib/supabase-client';
import type { Catalog, CatPage, CatProduct } from '@/lib/types';
import { cn } from '@/lib/utils';
import { ImportButtons, ImportDialog } from './import-dialog';

const inboxOf = (p: { inbox_url: string | null; fb_page_id: string | null }) => p.inbox_url ?? (p.fb_page_id ? `https://business.facebook.com/latest/inbox/all?asset_id=${p.fb_page_id}` : null);
type Tab = 'pages' | 'products' | 'categories';

export function CatalogPage() {
  const app = useApp(), { categories, isManager, date, staffName, settings, pref, setPref } = app, params = useSearchParams(), router = useRouter(), ask = useAsk();
  const [d, setD] = React.useState<Catalog | null>(null), [err, setErr] = React.useState(''), [tab, setTab] = React.useState<Tab>(() => pref('catalog_tab', 'pages')), [q, setQ] = React.useState(''), [cat, setCat] = React.useState(''), [act_, setAct] = React.useState<'on' | 'off' | 'all'>('all'), [flag, setFlag] = React.useState('');
  const [sort, setSort] = React.useState<Sort | null>({ key: 'sku', dir: 1 }), [sel, setSel] = React.useState<Set<string>>(new Set()), [imp, setImp] = React.useState<'paste' | 'file' | null>(null), [ep, setEp] = React.useState<Partial<CatPage> | null>(null), [es, setEs] = React.useState<Partial<CatProduct> | null>(null), [assign, setAssign] = React.useState(false), [bulkCat, setBulkCat] = React.useState(false);
  const dq = React.useDeferredValue(q);
  const load = React.useCallback(async () => { try { setD(await rpc<Catalog>('get_catalog')); setErr(''); } catch (e) { setErr(thaiError(e)); } }, []);
  React.useEffect(() => { load(); }, [load]);
  React.useEffect(() => { if (!d) return; const i = params.get('import'), p = params.get('page'); if (i) setImp(i === 'file' ? 'file' : 'paste'); if (p) { setTab('pages'); setEp(d.pages.find((x) => x.id === p) ?? null); } if (i || p) router.replace('/catalog'); }, [params, d, router]);
  const prod = React.useMemo(() => new Map(d?.products.map((p) => [p.id, p])), [d]), page = React.useMemo(() => new Map(d?.pages.map((p) => [p.id, p])), [d]);
  const catsOf = React.useCallback((p: CatPage) => { const c = [...new Set(p.product_ids.map((i) => prod.get(i)?.category_id).filter(Boolean) as string[])]; return c.length ? c : p.category_id ? [p.category_id] : []; }, [prod]);
  const counts = React.useMemo(() => { const m = new Map<string, { products: number; pages: number }>(); const g = (i: string) => m.get(i) ?? m.set(i, { products: 0, pages: 0 }).get(i)!; d?.products.forEach((p) => p.is_active && p.category_id && g(p.category_id).products++); d?.pages.forEach((p) => p.is_active && catsOf(p).forEach((c) => g(c).pages++)); return m; }, [d, catsOf]);
  const terms = dq.toLowerCase().split(/[,;\n\t]+/).map((x) => x.trim()).filter(Boolean), hit = (...s: (string | null | undefined)[]) => !terms.length || terms.some((t) => s.some((x) => x?.toLowerCase().includes(t)));
  const okAct = (x: { is_active: boolean }) => act_ === 'all' || x.is_active === (act_ === 'on');
  const skus = (p: CatPage) => p.product_ids.map((i) => prod.get(i)).filter(Boolean).sort((a, b) => a!.sku.localeCompare(b!.sku, 'en', { numeric: true })) as CatProduct[];
  const state = (on: boolean) => <Pill color={on ? '#16A34A' : '#64748B'}>{on ? 'เปิดใช้งาน' : 'พักใช้งาน'}</Pill>;
  const edit = d?.can_edit;

  const pageCols: Column<CatPage>[] = [
    { key: 'sku', header: 'SKU', width: 140, sort: (p) => skus(p)[0]?.sku ?? null, render: (p) => { const s = skus(p); return s.length ? <SkuList items={s} /> : <span className="text-xs text-dim">ยังไม่ผูก SKU</span>; } },
    { key: 'pname', header: 'ชื่อสินค้า', width: 170, sort: (p) => skus(p)[0]?.name ?? null, render: (p) => <span className="line-clamp-2">{skus(p).map((x) => x.name).filter(Boolean).join(', ') || '—'}</span> },
    { key: 'name', header: 'ชื่อเพจ', width: 190, sort: (p) => p.name, render: (p) => <b className="line-clamp-2">{p.name}</b> },
    { key: 'fb', header: 'Facebook Page ID', width: 158, sort: (p) => p.fb_page_id, render: (p) => <span className="tnum truncate text-[13px]">{p.fb_page_id ?? '—'}</span> },
    { key: 'url', header: 'URL หน้าเพจ', width: 170, render: (p) => p.page_url ? <a onClick={(e) => e.stopPropagation()} href={p.page_url} target="_blank" rel="noopener noreferrer" title={p.page_url} className="flex min-w-0 items-center gap-1 text-[13px] text-navy hover:underline"><ExternalLink className="size-3.5 shrink-0" /><span className="truncate">{p.page_url.replace(/^https?:\/\/(www\.)?/, '')}</span></a> : '—' },
    { key: 'inbox', header: 'URL Inbox', width: 110, render: (p) => { const u = inboxOf(p); return u ? <a onClick={(e) => e.stopPropagation()} href={u} target="_blank" rel="noopener noreferrer" title={u} className="flex items-center gap-1 text-[13px] text-navy hover:underline"><MessageCircleMore className="size-3.5" />{p.inbox_url ? 'กำหนดเอง' : 'อัตโนมัติ'}</a> : '—'; } },
    { key: 'cat', header: 'หมวดหมู่', width: 120, sort: (p) => app.cat(catsOf(p)[0] ?? null)?.sort_order ?? null, render: (p) => <span className="min-w-0">{catsOf(p).slice(0, 2).map((c) => <span key={c} className="block"><CatTag id={c} /></span>)}</span> },
    { key: 'who', header: 'ผู้รับผิดชอบประจำ', width: 160, sort: (p) => staffName(p.default_assignee_id), render: (p) => p.default_assignee_id ? <span className="flex min-w-0 items-center gap-1.5 text-[13px]"><Avatar id={p.default_assignee_id} size={22} /><span className="truncate">{staffName(p.default_assignee_id)}</span></span> : <span className="text-[13px] text-dim">ยังไม่มอบหมาย</span> },
    { key: 'on', header: 'สถานะ', width: 120, sort: (p) => (p.is_active ? 0 : 1), render: (p) => state(p.is_active) },
    { key: 'last', header: 'บรอดล่าสุด', width: 120, sort: (p) => p.last_broadcast_at, render: (p) => <span className="tnum text-[13px]">{p.last_broadcast_at ? date(p.last_broadcast_at) : 'ยังไม่เคย'}</span> },
    { key: 'days', header: 'ไม่ได้บรอด', width: 104, sort: (p) => p.days_since, render: (p) => <span className={cn('tnum text-[13px]', (p.days_since ?? 0) >= settings.overdue_days && 'font-bold text-red-700')}>{p.days_since == null ? '—' : p.days_since === 0 ? 'วันนี้' : `${p.days_since} วัน`}</span> },
    { key: 'note', header: 'หมายเหตุ', width: 150, render: (p) => <span className="line-clamp-2 text-[13px] text-dim">{p.note}</span> },
    ...(edit ? [{ key: 'act', header: '', width: 60, pin: 'right' as const, render: (p: CatPage) => <IconButton label="แก้ไขเพจ" icon={PencilLine} onClick={() => setEp(p)} /> }] : [])];
  const prodCols: Column<CatProduct>[] = [
    { key: 'sku', header: 'SKU', width: 140, sort: (p) => p.sku, render: (p) => <SkuChip sku={p.sku} /> }, { key: 'name', header: 'ชื่อสินค้า', width: 280, sort: (p) => p.name, render: (p) => <span className="line-clamp-2">{p.name || <span className="text-dim">ยังไม่ใส่ชื่อ</span>}</span> },
    { key: 'cat', header: 'หมวดหมู่', width: 150, sort: (p) => app.cat(p.category_id)?.sort_order ?? null, render: (p) => p.category_id ? <CatTag id={p.category_id} /> : <span className="text-dim">—</span> },
    { key: 'n', header: 'จำนวนเพจ', width: 110, sort: (p) => p.page_ids.length, render: (p) => <span className="tnum">{p.page_ids.length.toLocaleString()} เพจ</span> }, { key: 'pages', header: 'เพจที่ขาย', width: 300, render: (p) => <span className="line-clamp-2 text-[13px] text-dim">{p.page_ids.slice(0, 6).map((i) => page.get(i)?.name).join(', ')}{p.page_ids.length > 6 && ' …'}</span> },
    { key: 'on', header: 'สถานะ', width: 120, sort: (p) => (p.is_active ? 0 : 1), render: (p) => state(p.is_active) }, { key: 'note', header: 'หมายเหตุ', width: 160, render: (p) => <span className="line-clamp-2 text-[13px] text-dim">{p.note}</span> },
    ...(edit ? [{ key: 'act', header: '', width: 60, pin: 'right' as const, render: (p: CatProduct) => <IconButton label="แก้ไขสินค้า" icon={PencilLine} onClick={() => setEs(p)} /> }] : [])];

  if (!isManager) return <Empty icon={PackageSearch} title="หน้านี้สำหรับหัวหน้าและเจ้าของระบบ" />;
  if (!d) return err ? <Empty icon={PackageSearch} title="โหลดข้อมูลไม่สำเร็จ">{err}<div className="mt-3"><Button onClick={load}>ลองใหม่</Button></div></Empty> : <Spinner />;
  const pages = sortRows(d.pages.filter((p) => okAct(p) && (!cat || catsOf(p).includes(cat)) && (!flag || (flag === 'nosku' ? !p.product_ids.length : flag === 'nolink' ? !p.page_url || !inboxOf(p) : !p.default_assignee_id)) && hit(p.name, p.fb_page_id, p.page_url, ...p.product_ids.flatMap((i) => [prod.get(i)?.sku, prod.get(i)?.name]))), pageCols, sort);
  const products = sortRows(d.products.filter((p) => okAct(p) && (!cat || p.category_id === cat) && (!flag || !p.page_ids.length) && hit(p.sku, p.name)), prodCols, sort);
  const list = tab === 'pages' ? pages : products, ids = [...sel];
  const change = (t: Tab) => { setTab(t); setPref('catalog_tab', t); setSel(new Set()); setSort({ key: 'sku', dir: 1 }); setFlag(''); };
  const bulk = (patch: object, ok: string) => act(async () => { const n = await rpc<number>('bulk_update', { p_entity: tab, p_ids: ids, patch }); toast.success(`${ok} ${n.toLocaleString()} รายการ`); setSel(new Set()); await load(); });
  const pause = (on: boolean) => on ? bulk({ is_active: true }, 'เปิดใช้งานแล้ว') : ask({ title: `พักใช้งาน ${ids.length.toLocaleString()} รายการ`, body: <p>{tab === 'pages' ? 'เพจที่พักจะไม่ขึ้นในหน้าบรอดแคสต์วันนี้' : 'สินค้าที่พักจะไม่ขึ้นให้เลือกตอนบรอด'} ข้อมูลและประวัติเดิมยังอยู่ครบ เปิดกลับได้ตลอด</p>, action: 'พักใช้งาน', run: () => bulk({ is_active: false }, 'พักใช้งานแล้ว') });
  const exp = () => act(async () => {
    const day = bkkDate();
    if (tab === 'products') await exportXlsx(`สินค้า_${day}.xlsx`, 'สินค้า', ['SKU', 'ชื่อสินค้า', 'หมวดหมู่สินค้า', 'จำนวนเพจ', 'สถานะ', 'หมายเหตุ'], products.map((p) => [p.sku, p.name, app.cat(p.category_id)?.name, p.page_ids.length, p.is_active ? 'เปิดใช้งาน' : 'พักใช้งาน', p.note]), [14, 36, 16, 10, 12, 24]);
    else await exportXlsx(`เพจ_${day}.xlsx`, 'เพจ', ['SKU', 'ชื่อสินค้า', 'ชื่อเพจ', 'Facebook Page ID', 'URL หน้าเพจ', 'URL Inbox', 'หมวดหมู่สินค้า', 'ผู้รับผิดชอบ', 'หมายเหตุ', 'สถานะ', 'บรอดล่าสุด'], pages.flatMap((p) => (skus(p).length ? skus(p) : [null]).map((s) => [s?.sku, s?.name, p.name, p.fb_page_id, p.page_url, inboxOf(p), app.cat(s?.category_id ?? p.category_id)?.name, staffName(p.default_assignee_id), p.note, p.is_active ? 'เปิดใช้งาน' : 'พักใช้งาน', p.last_broadcast_at ? date(p.last_broadcast_at) : ''])), [14, 30, 30, 20, 34, 40, 16, 18, 24, 12, 14]);
  }, 'ส่งออก Excel แล้ว');

  return <div className="flex min-h-0 flex-1 flex-col">
    <div className="shrink-0 space-y-2.5 border-b bg-white px-3 py-3 sm:px-5">
      <div className="flex flex-wrap items-center gap-2"><Segmented<Tab> label="ประเภทข้อมูล" value={tab} onChange={change} options={[{ value: 'pages', label: `เพจ ${d.pages.length.toLocaleString()}` }, { value: 'products', label: `สินค้า ${d.products.length.toLocaleString()} SKU` }, { value: 'categories', label: 'หมวดหมู่' }]} />
        <span className="ml-auto flex flex-wrap gap-2">{tab !== 'categories' && <Button variant="outline" icon={FileDown} disabled={!list.length} onClick={exp}>ส่งออก Excel</Button>}{edit && tab !== 'categories' && <><Button variant="outline" icon={Plus} onClick={() => (tab === 'pages' ? setEp({ is_active: true, product_ids: [] }) : setEs({ is_active: true, page_ids: [] }))}>{tab === 'pages' ? 'เพิ่มเพจ' : 'เพิ่มสินค้า'}</Button><ImportButtons onOpen={setImp} /></>}</span></div>
      {tab !== 'categories' && <div className="flex flex-wrap items-center gap-2"><div className="relative min-w-60 flex-1 sm:max-w-md"><Search className="absolute left-3 top-2.5 size-4 text-dim" /><Input type="search" aria-label="ค้นหา" value={q} onChange={(e) => { setQ(e.target.value); setSel(new Set()); }} placeholder={tab === 'pages' ? 'ค้นหา SKU สินค้า ชื่อเพจ หรือ Page ID คั่นหลายคำด้วย ,' : 'ค้นหา SKU หรือชื่อสินค้า คั่นหลายคำด้วย ,'} className="pl-9" /></div>
        <Select aria-label="หมวดหมู่" value={cat} onChange={(e) => { setCat(e.target.value); setSel(new Set()); }} wrap="w-56"><option value="">ทุกหมวดหมู่</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name} ({counts.get(c.id)?.products ?? 0} สินค้า · {counts.get(c.id)?.pages ?? 0} เพจ)</option>)}</Select>
        <Select aria-label="สถานะการใช้งาน" value={act_} onChange={(e) => { setAct(e.target.value as 'all'); setSel(new Set()); }} wrap="w-36"><option value="all">ทุกสถานะ</option><option value="on">เปิดใช้งาน</option><option value="off">พักใช้งาน</option></Select>
        <Select aria-label="ข้อมูลที่ยังขาด" value={flag} onChange={(e) => { setFlag(e.target.value); setSel(new Set()); }} wrap="w-48"><option value="">ข้อมูลครบหรือไม่ครบ</option>{tab === 'pages' ? <><option value="nosku">ยังไม่ผูก SKU</option><option value="nolink">ขาดลิงก์เพจ/Inbox</option><option value="nowho">ยังไม่มีผู้รับผิดชอบ</option></> : <option value="nopage">ยังไม่ผูกเพจ</option>}</Select>
        <span className="tnum ml-auto text-[13px] text-dim" aria-live="polite">แสดง <b className="text-ink">{list.length.toLocaleString()}</b> รายการ</span></div>}</div>
    {sel.size > 0 && <div className="flex shrink-0 flex-wrap items-center gap-2 bg-navy px-5 py-2 text-white"><b className="tnum mr-2 text-sm">เลือกแล้ว {sel.size.toLocaleString()} รายการ</b>{tab === 'pages' && <Button size="sm" variant="outline" icon={UserRoundPlus} onClick={() => setAssign(true)}>มอบหมาย</Button>}{edit && <><Button size="sm" variant="outline" icon={Tag} onClick={() => setBulkCat(true)}>เปลี่ยนหมวดหมู่</Button><Button size="sm" variant="outline" icon={Pause} onClick={() => pause(false)}>พักใช้งาน</Button><Button size="sm" variant="outline" icon={Play} onClick={() => pause(true)}>เปิดใช้งาน</Button></>}<Button size="sm" variant="ghost" icon={X} className="ml-auto text-white hover:bg-white/15" onClick={() => setSel(new Set())}>ยกเลิกการเลือก</Button></div>}
    {tab === 'categories' ? <div className="p-5"><CategoryEditor counts={counts} /></div>
      : tab === 'pages' ? <DataTable key="p" id="pages" rows={pages} columns={pageCols} rowKey={(p) => p.id} sort={sort} onSort={setSort} selected={sel} onSelect={setSel} rowClass={(p) => (p.is_active ? undefined : 'text-dim bg-canvas')} empty={<Nothing any={d.pages.length > 0} edit={!!edit} onImport={() => setImp('paste')} />} />
        : <DataTable key="s" id="products" rows={products} columns={prodCols} rowKey={(p) => p.id} sort={sort} onSort={setSort} selected={sel} onSelect={setSel} rowClass={(p) => (p.is_active ? undefined : 'text-dim bg-canvas')} empty={<Nothing any={d.products.length > 0} edit={!!edit} onImport={() => setImp('paste')} />} />}
    {imp && <ImportDialog start={imp} onClose={() => setImp(null)} onDone={load} />}
    {ep && <PageForm key={ep.id ?? 'new'} p={ep} d={d} onClose={() => setEp(null)} onSaved={load} />}{es && <ProductForm key={es.id ?? 'new'} p={es} d={d} onClose={() => setEs(null)} onSaved={load} />}
    {assign && <AssignDialog scope="default" selected={ids} pages={d.pages.map((p) => ({ id: p.id, name: p.name, skus: skus(p), cats: catsOf(p) }))} onClose={() => setAssign(false)} onDone={() => { setSel(new Set()); load(); }} />}
    {bulkCat && <BulkCat n={ids.length} pages={tab === 'pages'} onClose={() => setBulkCat(false)} onSave={(c) => bulk({ category_id: c }, 'เปลี่ยนหมวดหมู่แล้ว')} />}
  </div>;
}
const Nothing = ({ any, edit, onImport }: { any: boolean; edit: boolean; onImport: () => void }) => any ? <Empty icon={Search} title="ไม่พบรายการที่ตรงกับตัวกรอง" /> : <Empty icon={PackageSearch} title="ยังไม่มีข้อมูล">คัดลอกตารางจาก Excel มาวางได้เลย ไม่ต้องจัดคอลัมน์ใหม่{edit && <div className="mt-3"><Button onClick={onImport}>วางข้อมูลจาก Excel</Button></div>}</Empty>;
function BulkCat({ n, pages, onClose, onSave }: { n: number; pages: boolean; onClose: () => void; onSave: (c: string | null) => Promise<boolean> }) {
  const { categories } = useApp(), [c, setC] = React.useState(''), [b, setB] = React.useState(false);
  return <Dialog open size="sm" onClose={onClose} title={`เปลี่ยนหมวดหมู่ ${n.toLocaleString()} รายการ`} footer={<Button busy={b} disabled={!c} onClick={async () => { setB(true); if (await onSave(c === 'none' ? null : c)) onClose(); setB(false); }}>เปลี่ยนหมวดหมู่</Button>}><Field label="หมวดหมู่ใหม่" hint={pages ? 'เพจที่ผูก SKU แล้วจะแสดงหมวดหมู่ตามสินค้า ค่านี้ใช้กับเพจที่ยังไม่ผูก SKU' : undefined}><Select value={c} onChange={(e) => setC(e.target.value)}><option value="">เลือกหมวดหมู่</option>{categories.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="none">ไม่มีหมวดหมู่</option></Select></Field></Dialog>;
}
const v = (e: { target: { value: string } }) => e.target.value;
function useSave(onSaved: () => void, onClose: () => void) { const [busy, setBusy] = React.useState(false); return [busy, async (fn: () => Promise<unknown>, ok: string) => { setBusy(true); const r = await act(fn, ok); setBusy(false); if (r) { onSaved(); onClose(); } }] as const; }
function PageForm({ p, d, onClose, onSaved }: { p: Partial<CatPage>; d: Catalog; onClose: () => void; onSaved: () => void }) {
  const { categories, staff } = useApp(), [f, setF] = React.useState({ name: '', fb_page_id: '', page_url: '', inbox_url: '', category_id: '', default_assignee_id: '', note: '', is_active: true, product_ids: [] as string[], ...Object.fromEntries(Object.entries(p).filter(([, x]) => x != null)) }), [busy, save] = useSave(onSaved, onClose);
  const auto = /^\d{5,25}$/.test(f.fb_page_id.trim()) ? `https://business.facebook.com/latest/inbox/all?asset_id=${f.fb_page_id.trim()}` : '', set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: v(e) });
  return <Dialog open size="lg" onClose={onClose} title={p.id ? 'แก้ไขเพจ' : 'เพิ่มเพจ'} footer={<Button busy={busy} disabled={!f.name.trim()} onClick={() => save(() => rpc('save_page', { p: { id: p.id, name: f.name, fb_page_id: f.fb_page_id, page_url: f.page_url, inbox_url: f.inbox_url, note: f.note, is_active: f.is_active, product_ids: f.product_ids, category_id: f.category_id || null, default_assignee_id: f.default_assignee_id || null } }), 'บันทึกเพจแล้ว')}>บันทึกเพจ</Button>}>
    <div className="grid gap-4 sm:grid-cols-2"><Field label="ชื่อเพจ" required><Input autoFocus value={f.name} maxLength={200} onChange={set('name')} /></Field><Field label="Facebook Page ID" hint="ตัวเลขล้วน ใช้ตรวจเพจซ้ำและสร้างลิงก์ Inbox"><Input value={f.fb_page_id} inputMode="numeric" onChange={set('fb_page_id')} /></Field>
      <Field label="URL หน้าเพจ" className="sm:col-span-2"><Input type="url" value={f.page_url} placeholder="https://www.facebook.com/..." onChange={set('page_url')} /></Field>
      <Field label="URL Inbox" className="sm:col-span-2" hint={f.inbox_url ? 'ใช้ลิงก์ที่กรอกเอง ลบให้ว่างเพื่อกลับไปใช้ลิงก์อัตโนมัติ' : auto ? `เว้นว่างไว้ได้ ระบบใช้ ${auto}` : 'ใส่ Page ID แล้วระบบสร้างลิงก์ให้ หรือกรอกเอง'}><Input type="url" value={f.inbox_url} placeholder={auto || 'https://business.facebook.com/...'} onChange={set('inbox_url')} /></Field>
      <div className="sm:col-span-2"><span className="mb-1 block text-[13px] font-bold">SKU ที่ขายในเพจนี้</span><MultiPicker options={d.products.map((x) => ({ id: x.id, label: x.sku, sub: x.name, mono: true }))} value={f.product_ids} onChange={(x) => setF({ ...f, product_ids: x })} placeholder="ค้นหาหรือวางหลาย SKU" height={180} /></div>
      <Field label="ผู้รับผิดชอบเริ่มต้น"><Select value={f.default_assignee_id} onChange={set('default_assignee_id')}><option value="">ยังไม่มอบหมาย</option>{staff.filter((s) => s.is_active || s.id === f.default_assignee_id).map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</Select></Field>
      <Field label="หมวดหมู่ (เมื่อยังไม่ผูก SKU)"><Select value={f.category_id} onChange={set('category_id')}><option value="">ไม่ระบุ</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
      <Field label="สถานะ"><Select value={f.is_active ? '1' : '0'} onChange={(e) => setF({ ...f, is_active: v(e) === '1' })}><option value="1">เปิดใช้งาน</option><option value="0">พักใช้งาน (ไม่ขึ้นหน้าบรอดวันนี้)</option></Select></Field><Field label="หมายเหตุ"><Input value={f.note} maxLength={500} onChange={set('note')} /></Field></div></Dialog>;
}
function ProductForm({ p, d, onClose, onSaved }: { p: Partial<CatProduct>; d: Catalog; onClose: () => void; onSaved: () => void }) {
  const { categories } = useApp(), [f, setF] = React.useState({ sku: '', name: '', category_id: '', note: '', is_active: true, page_ids: [] as string[], ...Object.fromEntries(Object.entries(p).filter(([, x]) => x != null)) }), [busy, save] = useSave(onSaved, onClose);
  return <Dialog open onClose={onClose} title={p.id ? `แก้ไขสินค้า ${p.sku}` : 'เพิ่มสินค้า'} footer={<Button busy={busy} disabled={!f.sku.trim()} onClick={() => save(() => rpc('save_product', { p: { ...f, id: p.id, category_id: f.category_id || null } }), 'บันทึกสินค้าแล้ว')}>บันทึกสินค้า</Button>}>
    <div className="space-y-4"><div className="grid gap-4 sm:grid-cols-[1fr_2fr]"><Field label="SKU" required hint="เก็บเป็นข้อความ เลข 0 หน้าไม่หาย"><Input autoFocus value={f.sku} maxLength={60} onChange={(e) => setF({ ...f, sku: v(e) })} /></Field><Field label="ชื่อสินค้า" hint={p.id ? 'ประวัติเก่ายังแสดงชื่อเดิม ณ วันที่บรอด' : undefined}><Input value={f.name} maxLength={300} onChange={(e) => setF({ ...f, name: v(e) })} /></Field></div>
      <div className="grid gap-4 sm:grid-cols-2"><Field label="หมวดหมู่"><Select value={f.category_id} onChange={(e) => setF({ ...f, category_id: v(e) })}><option value="">ไม่ระบุ</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field><Field label="สถานะ"><Select value={f.is_active ? '1' : '0'} onChange={(e) => setF({ ...f, is_active: v(e) === '1' })}><option value="1">เปิดใช้งาน</option><option value="0">พักใช้งาน</option></Select></Field></div>
      <div><span className="mb-1 block text-[13px] font-bold">เพจที่ขายสินค้านี้</span><MultiPicker options={d.pages.map((x) => ({ id: x.id, label: x.name, sub: x.is_active ? x.fb_page_id ?? '' : 'พักใช้งาน' }))} value={f.page_ids} onChange={(x) => setF({ ...f, page_ids: x })} placeholder="ค้นหาชื่อเพจ" height={180} /></div><Field label="หมายเหตุ"><Textarea rows={2} className="min-h-14" value={f.note} onChange={(e) => setF({ ...f, note: v(e) })} /></Field></div></Dialog>;
}
