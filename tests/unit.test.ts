import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cellText, detect, parseDelimited, toRecords } from '../src/lib/import.ts';
import { makeMatcher } from '../src/lib/search.ts';
import { addDays, bkkDate, bkkToUtc, fmtDate, fmtTime } from '../src/lib/format.ts';

test('วางจาก Excel: มีหัวตาราง คอลัมน์สลับที่ เซลล์มีขึ้นบรรทัด', () => {
  const r = parseDelimited('ชื่อเพจ\tSKU\tID PAGE\tFacebook Chat\tหมายเหตุ\r\nเพจ ก\t00123\t100064000000001\thttps://business.facebook.com/latest/inbox/all?asset_id=1\t"บรรทัด 1\nบอก ""ดี"""\r\n\t\t\t\t\r\n');
  assert.equal(r.length, 2);
  const d = detect(r); assert.equal(d.hasHeader, true); assert.deepEqual(d.mapping, ['page_name', 'sku', 'fb_page_id', 'inbox_url', 'note']);
  const rec = toRecords(r.slice(1), d.mapping)[0]; assert.equal(rec.sku, '00123'); assert.equal(rec.fb_page_id, '100064000000001'); assert.equal(rec.note, 'บรรทัด 1 บอก "ดี"');
});
test('วางแบบไม่มีหัวตาราง: เดาคอลัมน์จากเนื้อหา', () => {
  const d = detect(parseDelimited('SP001\tผ้าอ้อม\tเพจแม่และเด็ก\t100064000000001\thttps://facebook.com/a\tSMASH\n0099\tขวดนม\tเพจ ข\t100064000000002\tfacebook.com/b\tDKUB'), ['SMASH', 'DKUB']);
  assert.equal(d.hasHeader, false); assert.deepEqual(d.mapping, ['sku', 'product_name', 'page_name', 'fb_page_id', 'page_url', 'category']);
});
test('CSV มีลูกน้ำในเครื่องหมายคำพูด', () => assert.deepEqual(parseDelimited('sku,ชื่อสินค้า\n001,"เสื้อ, แดง"'), [['sku', 'ชื่อสินค้า'], ['001', 'เสื้อ, แดง']]));
test('เซลล์ Excel: ไม่แปลงเป็นเลขยกกำลัง ไม่ทิ้งเลข 0', () => {
  assert.equal(cellText({ t: 'n', v: 100064000000001, w: '1.00064E+14' }), '100064000000001');
  assert.equal(cellText({ t: 'n', v: 123, w: '00123' }), '00123'); assert.equal(cellText({ t: 's', v: '0007' }), '0007');
  assert.match(cellText({ t: 'n', v: 1234567890123456, w: '1.23457E+15' }), /e\+15/); // เกิน 15 หลัก เลขเพี้ยนแล้ว ต้องถูกฟ้อง
});
test('ค้นหาหลาย SKU / ข้อความมีเว้นวรรค', () => {
  const rows = [['SP001', 'ผ้าอ้อม เด็ก', 'เพจ A'], ['SP724', 'ขวดนม', 'เพจ B'], ['DK001', 'หมวก', 'รักเด็ก']].map(([sku, name, page_name]) => ({ page_name, fb_page_id: null, products: [{ id: sku, sku, name, cat: null }] }));
  const run = (q: string) => rows.filter(makeMatcher(q, rows.map((r) => r.products[0].sku))!).map((r) => r.products[0].sku);
  assert.deepEqual(run('sp001 dk001'), ['SP001', 'DK001']); assert.deepEqual(run('SP724,DK001'), ['SP724', 'DK001']); assert.deepEqual(run('ผ้าอ้อม เด็ก'), ['SP001']); assert.deepEqual(run('เด็ก'), ['SP001', 'DK001']);
  assert.equal(makeMatcher(' , ', []), null);
});
test('วันที่ไทย พ.ศ. และเวลา Asia/Bangkok', () => {
  assert.equal(bkkDate('2026-12-22T17:00:00Z'), '2026-12-23'); assert.equal(bkkDate('2026-12-22T16:59:59Z'), '2026-12-22');
  assert.equal(fmtDate('2026-12-23'), '23 ธ.ค. 2569'); assert.equal(fmtDate('2026-12-23', 'numeric'), '23/12/2569'); assert.equal(fmtDate('2026-12-23', 'long'), '23 ธันวาคม 2569');
  assert.equal(fmtTime('2026-12-22T17:05:00Z'), '00:05'); assert.equal(bkkToUtc('2026-12-23', '00:30'), '2026-12-22T17:30:00.000Z'); assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});
