import { cellText, parseDelimited, tidy } from './import';

/** อ่าน .xlsx/.xls/.csv → ตารางข้อความ (โหลด SheetJS เฉพาะตอนใช้) */
export async function readTable(file: File): Promise<string[][]> {
  if (file.size > 15 * 1024 * 1024) throw new Error('ไฟล์ใหญ่เกิน 15 MB');
  const buf = await file.arrayBuffer();
  if (/\.(csv|tsv|txt)$/i.test(file.name)) {
    let text = new TextDecoder('utf-8').decode(buf);
    if (text.includes('\ufffd')) text = new TextDecoder('windows-874').decode(buf); // CSV ไทยจาก Excel รุ่นเก่า
    return parseDelimited(text);
  }
  if (!/\.(xlsx|xls|xlsm)$/i.test(file.name)) throw new Error('รองรับเฉพาะไฟล์ .xlsx .xls และ .csv');
  const X = await import('xlsx');
  let wb; try { wb = X.read(buf, { cellFormula: false, cellHTML: false }); } catch { throw new Error('เปิดไฟล์นี้ไม่ได้ ไฟล์อาจเสียหรือติดรหัสผ่าน'); }
  for (const n of wb.SheetNames) {
    const ws = wb.Sheets[n]; if (!ws['!ref']) continue;
    const g = X.utils.decode_range(ws['!ref']), rows: string[][] = [];
    for (let r = g.s.r; r <= Math.min(g.e.r, g.s.r + 20000); r++) {
      const row: string[] = [];
      for (let c = g.s.c; c <= Math.min(g.e.c, g.s.c + 60); c++) row.push(cellText(ws[X.utils.encode_cell({ r, c })]));
      rows.push(row);
    }
    const t = tidy(rows); if (t.length) return t;
  }
  return [];
}

/** ส่งออก .xlsx ข้อความทุกช่องเก็บเป็น Text (@) เลข 0 หน้า SKU ไม่หาย */
export async function exportXlsx(name: string, sheet: string, header: string[], rows: (string | number | null | undefined)[][], widths?: number[]) {
  const X = await import('xlsx');
  const ws = X.utils.aoa_to_sheet([header, ...rows.map((r) => r.map((v) => v ?? ''))]);
  for (const k in ws) if (k[0] !== '!' && ws[k].t === 's') ws[k].z = '@';
  ws['!cols'] = header.map((h, i) => ({ wch: widths?.[i] ?? Math.max(12, h.length + 4) }));
  ws['!autofilter'] = { ref: ws['!ref']! };
  const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, sheet.slice(0, 31));
  X.writeFile(wb, name, { compression: true });
}
