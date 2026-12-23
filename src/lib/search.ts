import type { BoardRow } from './types';

const norm = (s: string) => s.toLowerCase().normalize('NFC').replace(/\s+/g, ' ').trim();

/**
 * ตัวค้นหาเดียวใช้ได้ทั้ง SKU / ชื่อสินค้า / ชื่อเพจ
 * - มีลูกน้ำ ขึ้นบรรทัดใหม่ แท็บ หรือ ; → หลายคำ เจอคำใดคำหนึ่งก็แสดง
 * - เว้นวรรค → เป็นหลาย SKU ก็ต่อเมื่อทุกคำขึ้นต้นตรงกับ SKU ที่มีจริง ไม่งั้นถือเป็นข้อความเดียว ("ผ้าอ้อม เด็ก")
 */
export function makeMatcher(query: string, allSkus: Iterable<string>) {
  const q = norm(query.replace(/[,;\n\t]+/g, ','));
  if (!q.replace(/,/g, '').trim()) return null;
  let terms = q.split(',').map((x) => x.trim()).filter(Boolean);
  if (terms.length === 1 && terms[0].includes(' ')) {
    const parts = terms[0].split(' '), skus = [...allSkus].map((s) => s.toLowerCase());
    if (parts.every((p) => skus.some((s) => s.startsWith(p)))) terms = parts;
  }
  return (r: Pick<BoardRow, 'page_name' | 'products' | 'fb_page_id'>) => {
    const hay = norm([r.page_name, r.fb_page_id ?? '', ...r.products.flatMap((p) => [p.sku, p.name])].join(' \u0001 '));
    return terms.some((t) => hay.includes(t));
  };
}
