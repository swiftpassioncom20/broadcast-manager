export const FIELDS = [
  { key: 'sku', label: 'SKU' }, { key: 'product_name', label: 'ชื่อสินค้า' }, { key: 'page_name', label: 'ชื่อเพจ' }, { key: 'fb_page_id', label: 'Facebook Page ID' },
  { key: 'page_url', label: 'URL หน้าเพจ' }, { key: 'inbox_url', label: 'URL Inbox' }, { key: 'category', label: 'หมวดหมู่สินค้า' }, { key: 'assignee', label: 'ผู้รับผิดชอบ' }, { key: 'note', label: 'หมายเหตุ' },
] as const;
export type Field = (typeof FIELDS)[number]['key'];
export type Mapping = (Field | '')[];

const ALIAS: Record<Field, string[]> = {
  sku: ['sku', 'รหัสสินค้า', 'รหัส', 'รหัสsku', 'productcode', 'code'],
  product_name: ['ชื่อสินค้า', 'สินค้า', 'productname', 'product', 'รายการสินค้า'],
  page_name: ['ชื่อเพจ', 'เพจ', 'ชื่อpage', 'pagename', 'page', 'ชื่อเพจfacebook', 'facebookpage'],
  fb_page_id: ['facebookpageid', 'pageid', 'idpage', 'idเพจ', 'ไอดีเพจ', 'fbpageid', 'assetid', 'id'],
  page_url: ['urlหน้าเพจ', 'ลิงก์เพจ', 'ลิงค์เพจ', 'ลิงก์หน้าเพจ', 'pageurl', 'urlเพจ', 'linkpage', 'pagelink', 'url', 'link', 'facebook', 'linkเพจ'],
  inbox_url: ['urlinbox', 'inbox', 'inboxurl', 'ลิงก์inbox', 'ลิงค์inbox', 'facebookchat', 'chat', 'ลิงก์แชท', 'ลิงค์แชท', 'แชท', 'linkinbox'],
  category: ['หมวดหมู่สินค้า', 'หมวดหมู่', 'หมวด', 'category', 'ประเภท', 'กลุ่มสินค้า'],
  assignee: ['ผู้รับผิดชอบ', 'พนักงาน', 'แอดมิน', 'admin', 'assignee', 'ผู้ดูแล', 'owner'],
  note: ['หมายเหตุ', 'note', 'notes', 'remark', 'โน้ต'],
};
const key = (s: string) => s.toLowerCase().replace(/[\s_\-./()\u200b\ufeff]+/g, '');
const LOOKUP = new Map(Object.entries(ALIAS).flatMap(([f, a]) => a.map((x) => [key(x), f as Field])));

/** แยกตารางจากข้อความที่คัดลอกจาก Excel / CSV รองรับเซลล์ที่มีเครื่องหมายคำพูด ขึ้นบรรทัดใหม่ในเซลล์ และแท็บ */
export function parseDelimited(text: string, delim?: string): string[][] {
  text = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const first = text.slice(0, text.indexOf('\n') === -1 ? undefined : text.indexOf('\n'));
  const d = delim ?? (first.includes('\t') || text.includes('\t') ? '\t' : ([',', ';'].map((c) => [c, first.split(c).length] as const).sort((a, b) => b[1] - a[1])[0][1] > 1 ? (first.split(';').length > first.split(',').length ? ';' : ',') : '\t'));
  const rows: string[][] = []; let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"' && cell === '') q = true;
    else if (c === d) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return tidy(rows);
}

export function tidy(rows: string[][]): string[][] {
  const out = rows.map((r) => r.map((c) => (c ?? '').replace(/[\s\u00a0\u200b\ufeff]+/g, ' ').trim())).filter((r) => r.some((c) => c !== ''));
  const w = Math.max(0, ...out.map((r) => r.length));
  return out.map((r) => [...r, ...Array(w - r.length).fill('')]);
}

/** ค่าในเซลล์ Excel → ข้อความ โดยไม่ให้ SKU / Page ID เพี้ยน */
export function cellText(c: { t?: string; v?: unknown; w?: string } | undefined): string {
  if (!c || c.v == null) return '';
  if (c.t === 'n' && typeof c.v === 'number') {
    if (c.w && /^\d+$/.test(c.w)) return Math.abs(c.v) >= 1e15 ? c.v.toExponential() : c.w; // ตัวเลขที่จัดรูปแบบ 00000 → เก็บเลข 0 ไว้
    // Excel เก็บเลขได้แม่นยำ 15 หลัก เกินนั้นเลขท้ายหายไปแล้ว ส่งเป็นเลขยกกำลังเพื่อให้ระบบฟ้อง error แทนการบันทึกเลขผิด
    if (Number.isInteger(c.v)) return Math.abs(c.v) >= 1e15 ? c.v.toExponential() : String(c.v);
  }
  return String(c.w ?? c.v);
}

export function detect(rows: string[][], categories: string[] = [], staff: string[] = []): { hasHeader: boolean; mapping: Mapping } {
  const w = rows[0]?.length ?? 0;
  const head: Mapping = (rows[0] ?? []).map((c) => LOOKUP.get(key(c)) ?? '');
  const hits = head.filter(Boolean).length;
  const uniq = (m: Mapping) => m.map((f, i) => (f && m.indexOf(f) === i ? f : ''));
  if (hits >= 2 || (hits === 1 && w === 1)) return { hasHeader: true, mapping: uniq(head) };
  const cats = categories.map(key), people = staff.map(key), used = new Set<Field>(), m: Mapping = Array(w).fill('');
  const share = (i: number, t: (s: string) => boolean) => { const v = rows.slice(0, 50).map((r) => r[i]).filter(Boolean); return v.length > 0 && v.filter(t).length / v.length > 0.6; };
  const claim = (f: Field, t: (s: string) => boolean) => { for (let i = 0; i < w; i++) if (!m[i] && !used.has(f) && share(i, t)) { m[i] = f; used.add(f); } };
  claim('inbox_url', (s) => /inbox|asset_id=/i.test(s) && /facebook\.com/i.test(s));
  claim('page_url', (s) => /^(https?:\/\/)?([\w-]+\.)?(facebook|fb)\.com/i.test(s));
  claim('fb_page_id', (s) => /^\d{12,20}$/.test(s) || /^\d(\.\d+)?E\+1\d$/i.test(s));
  claim('category', (s) => cats.includes(key(s)));
  claim('assignee', (s) => people.includes(key(s)));
  claim('sku', (s) => /^[A-Za-z0-9][A-Za-z0-9_\-./]{0,29}$/.test(s));
  const rest: Field[] = (['product_name', 'page_name', 'note'] as Field[]).filter((f) => !used.has(f));
  for (let i = 0; i < w; i++) if (!m[i] && rows.some((r) => r[i])) m[i] = rest.shift() ?? '';
  return { hasHeader: false, mapping: m };
}

export const toRecords = (rows: string[][], mapping: Mapping) =>
  rows.map((r) => Object.fromEntries(FIELDS.map((f) => [f.key, mapping.includes(f.key) ? r[mapping.indexOf(f.key)] ?? '' : ''])) as Record<Field, string>);
