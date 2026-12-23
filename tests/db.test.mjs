import assert from 'node:assert/strict';
import { anon, db, done, login, makeUser, rpc, service, t } from './helpers.mjs';

const fails = (p, re) => assert.rejects(p, (e) => { assert.match(e.message, re); return true; });
const setClock = (sql) => db.query(`create or replace function app.now() returns timestamptz language sql stable as $$ select ${sql} $$`);
await setClock('now()');
await db.query('truncate public.audit_logs, public.notifications, public.broadcast_attachments, public.broadcast_history_products, public.broadcast_history, public.broadcast_tasks, public.broadcast_schedules, public.page_products, public.pages, public.products cascade');

const idO = await makeUser('owner@test.local', 'เจ้าของ', { role: 'owner', can_edit_catalog: true, page_access: 'all' });
const idM = await makeUser('manager@test.local', 'หัวหน้า', { role: 'manager', can_edit_catalog: true, page_access: 'all' });
const idM2 = await makeUser('manager2@test.local', 'หัวหน้าสอง', { role: 'manager', can_edit_catalog: false });
const idA = await makeUser('a@test.local', 'เอ'); const idB = await makeUser('b@test.local', 'บี', { page_access: 'all' });
const idX = await makeUser('x@test.local', 'โดนระงับ', { is_active: false });
const [O, M, M2, A, B, X] = await Promise.all(['owner', 'manager', 'manager2', 'a', 'b', 'x'].map((u) => login(u + '@test.local')));
const row = (o) => ({ sku: '', product_name: '', page_name: '', fb_page_id: '', page_url: '', inbox_url: '', category: '', assignee: '', note: '', ...o });
const board = async (c) => (await rpc(c, 'get_board')).rows;
const one = async (c, id) => (await rpc(c, 'get_board', { p_ids: [id] })).rows[0];

console.log('\nสิทธิ์และความปลอดภัย');
await t('ไม่ล็อกอิน: อ่านตารางและเรียก RPC ไม่ได้', async () => {
  const c = anon();
  for (const tb of ['profiles', 'pages', 'products', 'broadcast_history', 'audit_logs', 'settings']) { const { data, error } = await c.from(tb).select('*'); assert.ok(error || data.length === 0, tb); }
  await fails(rpc(c, 'get_board'), /permission denied/); await fails(rpc(c, 'get_dashboard'), /permission denied/);
});
await t('บัญชีที่ถูกระงับ: ไม่เห็นข้อมูลใด ๆ', async () => {
  assert.equal((await X.from('categories').select('*')).data.length, 0); assert.equal((await board(X)).length, 0);
  await fails(rpc(X, 'get_dashboard'), /ไม่มีสิทธิ์/);
});
await t('คนนอกที่มีบัญชีล็อกอินแต่ไม่มีโปรไฟล์: ไม่เห็นและทำอะไรไม่ได้ (แม้ลืมปิดรับสมัครใน Supabase)', async () => {
  await service.auth.admin.createUser({ email: 'outsider@test.local', password: 'Test-1234!', email_confirm: true }); const c = await login('outsider@test.local');
  for (const tb of ['profiles', 'pages', 'products', 'categories', 'settings', 'broadcast_history', 'broadcast_tasks', 'broadcast_schedules', 'audit_logs', 'notifications']) assert.equal((await c.from(tb).select('*')).data?.length ?? 0, 0, tb);
  assert.equal((await board(c)).length, 0);
  for (const [f, a] of [['search_history', {}], ['get_dashboard'], ['get_catalog'], ['get_picker'], ['save_product', { p: { sku: 'X' } }], ['admin_save_profile', { p: { id: idA, full_name: 'x', role: 'owner' } }]]) await assert.rejects(rpc(c, f, a), undefined, f);
  assert.ok((await c.storage.from('company-assets').upload(`${(await c.auth.getUser()).data.user.id}/x.png`, Buffer.from('x'), { contentType: 'image/png' })).error);
});
await t('เขียนตารางตรง ๆ ไม่ได้แม้เป็นเจ้าของ (ต้องผ่าน RPC)', async () => {
  for (const [tb, v] of [['products', { sku: 'HACK' }], ['settings', { key: 'x', value: 1 }], ['audit_logs', { actor_name: 'x', action: 'x', entity_type: 'x' }]]) assert.ok((await O.from(tb).insert(v)).error, tb);
  assert.ok((await A.from('profiles').update({ role: 'owner' }).eq('id', idA)).error);
  assert.ok((await O.from('broadcast_history').delete().neq('page_name', '')).error);
});
await t('พนักงานเรียกงานของหัวหน้า/เจ้าของไม่ได้', async () => {
  await fails(rpc(A, 'save_product', { p: { sku: 'X' } }), /ไม่มีสิทธิ์/); await fails(rpc(A, 'get_catalog'), /เฉพาะหัวหน้า/);
  await fails(rpc(A, 'admin_save_profile', { p: { id: idA, full_name: 'x', role: 'owner' } }), /เฉพาะเจ้าของ/);
  await fails(rpc(M, 'admin_save_profile', { p: { id: idM, full_name: 'x', role: 'owner' } }), /เฉพาะเจ้าของ/);
  await fails(rpc(M, 'save_setting', { p_key: 'overdue_days', p_value: 9 }), /เฉพาะเจ้าของ/);
  assert.equal((await A.from('audit_logs').select('id')).data.length, 0);
});
await t('Manager ที่ไม่ได้เปิดสิทธิ์จัดการข้อมูล แก้สินค้า/นำเข้าไม่ได้', async () => {
  await fails(rpc(M2, 'save_product', { p: { sku: 'X' } }), /ไม่มีสิทธิ์/); await fails(rpc(M2, 'import_rows', { p_rows: [row({ sku: 'X' })], p_mode: 'skip' }), /ไม่มีสิทธิ์/);
});
await t('ปลดเจ้าของระบบคนสุดท้ายไม่ได้', () => fails(rpc(O, 'admin_save_profile', { p: { id: idO, full_name: 'เจ้าของ', role: 'staff' } }), /อย่างน้อย 1 คน/));

console.log('\nนำเข้าข้อมูล');
const base = [
  row({ sku: '00123', product_name: ' ผ้าอ้อม  เด็ก ', page_name: 'เพจ A', fb_page_id: '100000000000001', page_url: 'https://www.facebook.com/PageA/', category: 'สินค้าปกติ', assignee: 'เอ' }),
  row({ sku: '00123', product_name: 'ผ้าอ้อม เด็ก', page_name: 'เพจ B', fb_page_id: '100000000000002', page_url: 'facebook.com/pageb', category: 'สินค้าปกติ', assignee: 'a@test.local' }),
  row({ sku: 'SP724', product_name: 'ขวดนม', page_name: 'เพจ A', fb_page_id: '100000000000001', category: 'SMASH' }),
  row({ sku: 'DK001', product_name: 'ชุดเด็ก', page_name: 'เพจ C', page_url: 'https://m.facebook.com/PageC?ref=x', category: 'DKUB' }),
  row({ sku: 'DK002', product_name: 'หมวก', page_name: 'เพจ C', page_url: 'http://facebook.com/pagec/' }),
  row({ sku: 'BAD1', page_name: 'เพี้ยน', fb_page_id: '1.00000000000001E+14' }),
  row({ sku: 'BAD2', page_name: 'ลิงก์แปลก', page_url: 'javascript:alert(1)' }),
  row({ page_name: 'มีแต่ชื่อ' }), row({ sku: 'OK9', category: 'ไม่มีจริง', assignee: 'ใครไม่รู้' }),
];
await t('พรีวิวไม่เขียนข้อมูล และนับตรงกับนำเข้าจริง', async () => {
  const d = await rpc(M, 'import_rows', { p_rows: base, p_mode: 'skip', p_dry: true });
  assert.equal((await rpc(M, 'get_catalog')).products.length, 0);
  const r = await rpc(M, 'import_rows', { p_rows: base, p_mode: 'skip', p_dry: false });
  assert.deepEqual(d, r); assert.deepEqual([r.products_added, r.pages_added, r.links_added, r.updated, r.errors], [5, 3, 5, 0, 3]);
  assert.match(r.rows[5].errors[0], /Excel แปลง/); assert.match(r.rows[6].errors[0], /ลิงก์/); assert.equal(r.rows[8].warnings.length, 2);
});
let cat, P, S;
const reload = async () => { cat = await rpc(M, 'get_catalog'); P = Object.fromEntries(cat.pages.map((p) => [p.name, p])); S = Object.fromEntries(cat.products.map((p) => [p.sku, p])); };
await reload();
await t('SKU รักษาเลข 0 ด้านหน้า / Page ID เป็นข้อความ', () => { assert.ok(S['00123']); assert.equal(S['00123'].name, 'ผ้าอ้อม เด็ก'); assert.equal(P['เพจ A'].fb_page_id, '100000000000001'); });
await t('1 SKU หลายเพจ และ 1 เพจหลาย SKU โดยไม่สร้างเพจซ้ำ', () => {
  assert.equal(S['00123'].page_ids.length, 2); assert.equal(P['เพจ A'].product_ids.length, 2); assert.equal(P['เพจ C'].product_ids.length, 2); assert.equal(cat.pages.length, 3);
});
await t('นำเข้าซ้ำแบบข้าม: ไม่มีอะไรเปลี่ยน', async () => { const r = await rpc(M, 'import_rows', { p_rows: base.slice(0, 5), p_mode: 'skip', p_dry: false }); assert.equal(r.skipped, 5); assert.equal(r.duplicates, 5); });
await t('แบบอัปเดต: แก้ของเดิม ช่องว่างไม่ลบค่าเดิม', async () => {
  const r = await rpc(M, 'import_rows', { p_rows: [row({ sku: 'sp724', product_name: 'ขวดนมใหม่', page_name: 'เพจ B', fb_page_id: '100000000000002' })], p_mode: 'update', p_dry: false });
  assert.deepEqual([r.updated, r.links_added, r.products_added], [1, 1, 0]); await reload();
  assert.equal(S.SP724.name, 'ขวดนมใหม่'); assert.equal(P['เพจ B'].page_url, 'https://facebook.com/pageb'); assert.equal(P['เพจ B'].default_assignee_id, idA);
});
await t('แบบเพิ่มเฉพาะความสัมพันธ์: ไม่สร้างสินค้า/เพจใหม่', async () => {
  const r = await rpc(M, 'import_rows', { p_rows: [row({ sku: 'DK001', fb_page_id: '100000000000001' }), row({ sku: 'NEW1', page_name: 'ใหม่', fb_page_id: '999999' })], p_mode: 'link_only', p_dry: false });
  assert.deepEqual([r.links_added, r.products_added, r.pages_added, r.skipped], [1, 0, 0, 1]); await reload();
});
await t('เพจเดิมไม่มี Page ID → นำเข้าพร้อม ID ด้วย URL เดียวกัน = เพจเดิม', async () => {
  const r = await rpc(M, 'import_rows', { p_rows: [row({ page_name: 'เพจ C', fb_page_id: '100000000000003', page_url: 'https://fb.com/pageC' })], p_mode: 'update', p_dry: false });
  assert.equal(r.pages_added, 0); await reload(); assert.equal(P['เพจ C'].fb_page_id, '100000000000003');
});
await t('เพิ่ม/แก้สินค้า เพจ และกันซ้ำแบบไม่สนตัวพิมพ์', async () => {
  await fails(rpc(M, 'save_product', { p: { sku: 'dk001' } }), /อยู่แล้ว/); await fails(rpc(M, 'save_page', { p: { name: 'ซ้ำ', page_url: 'https://web.facebook.com/PAGEA?x=1' } }), /ซ้ำ/);
  await fails(rpc(M, 'save_page', { p: { name: 'z', page_url: 'javascript:alert(1)' } }), /ไม่ถูกต้อง/);
  const id = await rpc(M, 'save_product', { p: { sku: '0007', name: 'ใหม่', page_ids: [P['เพจ C'].id] } }); await reload(); assert.ok(P['เพจ C'].product_ids.includes(id));
});
await t('Inbox สร้างจาก Page ID อัตโนมัติ', async () => assert.equal((await one(M, P['เพจ A'].id)).inbox_url, 'https://business.facebook.com/latest/inbox/all?asset_id=100000000000001'));

console.log('\nรับงาน / ปิดงาน');
const pA = P['เพจ A'].id, pB = P['เพจ B'].id, pC = P['เพจ C'].id;
await t('พนักงานเห็นเฉพาะเพจตัวเอง', async () => { assert.deepEqual((await board(A)).map((r) => r.page_name).sort(), ['เพจ A', 'เพจ B']); assert.equal((await board(B)).length, 3); await fails(rpc(A, 'start_broadcast', { p_page_id: pC }), /ไม่ได้อยู่ในความรับผิดชอบ/); });
await t('เพจมีหลาย SKU ต้องเลือก SKU / ใช้ SKU ที่ไม่ผูกไม่ได้', async () => { await fails(rpc(A, 'start_broadcast', { p_page_id: pA }), /เลือก SKU/); await fails(rpc(A, 'start_broadcast', { p_page_id: pA, p_product_ids: [S.OK9.id] }), /ไม่ได้ผูก/); });
await t('รับงานพร้อมกัน 20 คำขอจาก 4 บัญชี → สำเร็จ 1 เท่านั้น', async () => {
  for (let k = 0; k < 5; k++) {
    const res = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => rpc([A, B, M, O][i % 4], 'start_broadcast', { p_page_id: pA, p_product_ids: [S['00123'].id] })));
    const ok = res.filter((r) => r.status === 'fulfilled'); assert.equal(ok.length, 1);
    assert.match(res.find((r) => r.status === 'rejected').reason.message, /กำลังบรอดเพจนี้อยู่|ไปก่อนแล้ว/);
    await rpc(O, 'finish_broadcast', { p_history_id: ok[0].value.history_id });
  }
  const b = await one(M, pA); assert.equal(b.count_today, 5); assert.equal(b.status, 'done');
  assert.equal((await rpc(M, 'search_history', { f: { page_id: pA } })).total, 5);
});
let h1;
await t('คนอื่นปิดงานแทนไม่ได้ / กดเสร็จซ้ำไม่เบิ้ล', async () => {
  h1 = (await rpc(A, 'start_broadcast', { p_page_id: pB, p_product_ids: [S['00123'].id] })).history_id;
  await fails(rpc(B, 'finish_broadcast', { p_history_id: h1 }), /ปิดแทนไม่ได้/);
  await Promise.all([1, 2, 3].map(() => rpc(A, 'finish_broadcast', { p_history_id: h1 })));
  assert.equal((await one(A, pB)).count_today, 1); assert.equal((await db.query("select count(*)::int n from audit_logs where action='broadcast.done' and entity_id=$1", [h1])).rows[0].n, 1);
});
await t('ผู้รับผิดชอบกับผู้บรอดจริงแยกกัน', async () => { const { history_id } = await rpc(B, 'start_broadcast', { p_page_id: pB, p_product_ids: [S['00123'].id] }); await rpc(B, 'finish_broadcast', { p_history_id: history_id }); const h = (await rpc(M, 'search_history', { f: { id: history_id } })).rows[0]; assert.equal(h.assignee_name, 'เอ'); assert.equal(h.broadcaster_name, 'บี'); assert.equal(h.round_no, 2); });
await t('ยกเลิกรอบที่กดผิด: สถานะกลับตามประวัติจริง', async () => { const { history_id } = await rpc(A, 'start_broadcast', { p_page_id: pB, p_product_ids: [S['00123'].id] }); assert.equal((await one(A, pB)).status, 'in_progress'); await rpc(A, 'cancel_broadcast', { p_history_id: history_id }); const b = await one(A, pB); assert.equal(b.status, 'done'); assert.equal(b.count_today, 2); });
await t('แก้ชื่อสินค้า/SKU แล้วประวัติเก่าไม่เปลี่ยน', async () => { await rpc(M, 'save_product', { p: { id: S['00123'].id, sku: '00123', name: 'ชื่อใหม่เอี่ยม', category_id: S['00123'].category_id } }); assert.equal((await rpc(A, 'search_history', { f: { id: h1 } })).rows[0].products[0].name, 'ผ้าอ้อม เด็ก'); });
await t('พนักงานเห็นเฉพาะประวัติตัวเอง และแก้ของคนอื่นไม่ได้', async () => { const r = await rpc(B, 'search_history', { f: {} }); assert.ok(r.rows.every((x) => x.broadcaster_id === idB)); await fails(rpc(B, 'update_history', { p_id: h1, p: { note: 'x' } }), /ไม่ได้/); await fails(rpc(A, 'update_history', { p_id: h1, p: { status: 'problem' } }), /เฉพาะหัวหน้า/); });
await t('บันทึกรายละเอียดหลังบรอด + Audit เก็บค่าเดิม/ใหม่', async () => { await rpc(A, 'update_history', { p_id: h1, p: { message: 'โปรวันนี้', orders: '3', sales: '1290.50', recipients: '' } }); const h = (await rpc(A, 'search_history', { f: { id: h1 } })).rows[0]; assert.equal(h.message, 'โปรวันนี้'); assert.equal(h.sales, 1290.5); const l = (await db.query("select * from audit_logs where action='history.edit' order by id desc limit 1")).rows[0]; assert.equal(l.new_data.orders, 3); assert.equal(l.old_data.orders, null); assert.equal(l.actor_name, 'เอ'); });
await t('พบปัญหา → แดง + แจ้งหัวหน้า, งดบรอด → ม่วง, คืนสถานะตามจริง', async () => {
  await rpc(B, 'report_problem', { p_page_id: pC, p_reason: 'เพจโดนจำกัด' }); assert.equal((await one(M, pC)).problem_reason, 'เพจโดนจำกัด');
  assert.ok((await M.from('notifications').select('*').eq('type', 'problem')).data.length >= 1);
  await rpc(M, 'set_task_status', { p_page_ids: [pC], p_status: 'skipped' }); assert.equal((await one(M, pC)).status, 'skipped');
  await rpc(M, 'set_task_status', { p_page_ids: [pC, pA], p_status: 'pending' }); assert.equal((await one(M, pC)).status, 'pending'); assert.equal((await one(M, pA)).status, 'done');
});

console.log('\nมอบหมาย / ปลดล็อก');
await t('มอบหมายหลายเพจ + แจ้งเตือนเหลือข้อความเดียว', async () => { await fails(rpc(A, 'assign_pages', { p_page_ids: [pC], p_assignee: idA }), /เฉพาะหัวหน้า/); assert.equal(await rpc(M, 'assign_pages', { p_page_ids: [pA, pB, pC], p_assignee: idB, p_scope: 'today' }), 3); const n = (await B.from('notifications').select('*').eq('type', 'assigned')).data; assert.equal(n.length, 1); assert.match(n[0].title, /3 เพจ/); assert.equal((await board(A)).length, 0); await reload(); assert.equal(P['เพจ A'].default_assignee_id, idA); });
await t('เปลี่ยนคนระหว่างบรอด/ปลดล็อก ต้องมีเหตุผล', async () => {
  await rpc(B, 'start_broadcast', { p_page_id: pC, p_product_ids: [S.DK001.id] });
  await fails(rpc(M, 'assign_pages', { p_page_ids: [pC], p_assignee: idA }), /เหตุผล/); await fails(rpc(M, 'unlock_broadcast', { p_page_id: pC, p_reason: ' ' }), /เหตุผล/); await fails(rpc(A, 'unlock_broadcast', { p_page_id: pC, p_reason: 'x' }), /เฉพาะหัวหน้า/);
  await rpc(M, 'unlock_broadcast', { p_page_id: pC, p_reason: 'พนักงานลางาน' }); assert.equal((await one(M, pC)).status, 'pending');
  assert.equal((await db.query("select reason from audit_logs where action='broadcast.unlock'")).rows[0].reason, 'พนักงานลางาน');
});
await t('มอบหมายแบบประจำ + ยกเลิกการมอบหมาย', async () => { await rpc(M, 'assign_pages', { p_page_ids: [pC], p_assignee: idA, p_scope: 'default' }); await reload(); assert.equal(P['เพจ C'].default_assignee_id, idA); await rpc(M, 'assign_pages', { p_page_ids: [pC], p_assignee: null, p_scope: 'default' }); assert.equal((await one(M, pC)).assignee_id, null); });
await t('พักใช้งานเพจ: หายจากหน้าวันนี้ แต่ประวัติอยู่ครบ', async () => { await rpc(M, 'bulk_update', { p_entity: 'pages', p_ids: [pB], patch: { is_active: false } }); assert.equal(await one(M, pB), undefined); assert.ok((await rpc(M, 'search_history', { f: { page_id: pB } })).total > 0); await rpc(M, 'bulk_update', { p_entity: 'pages', p_ids: [pB], patch: { is_active: true } }); });

console.log('\nแผนบรอด และข้ามวัน (เวลาไทย)');
const today = (await rpc(M, 'get_board')).date; const plus = (n) => new Date(Date.parse(today) + n * 864e5).toISOString().slice(0, 10);
await t('แผนพรุ่งนี้ยังไม่ขึ้นวันนี้ และขึ้นเองเมื่อถึงวัน', async () => {
  const id = await rpc(M, 'save_schedule', { p: { scheduled_at: `${plus(1)}T10:00:00+07:00`, page_ids: [pA, pC], product_ids: [S.DK001.id], assignee_id: idA, broadcast_type: 'PAYDAY', message: 'ข้อความแผน' } });
  assert.equal((await one(M, pA)).plans.length, 0);
  const s2 = (await rpc(B, 'start_broadcast', { p_page_id: pC, p_product_ids: [S.DK001.id] })).history_id; // งานค้างข้ามวัน
  await setClock(`timestamptz '${today} 23:59:59+07'`); assert.equal((await rpc(M, 'get_board')).date, today); assert.equal((await one(M, pA)).status, 'done');
  await setClock(`timestamptz '${plus(1)} 00:00:01+07'`); assert.equal((await rpc(M, 'get_board')).date, plus(1));
  const a = await one(M, pA); assert.equal(a.status, 'pending'); assert.equal(a.count_today, 0); assert.equal(a.days_since, 1); assert.equal(a.plans.length, 1); assert.equal(a.assignee_id, idA); // แผนกำหนดคน
  const c = await one(M, pC); assert.equal(c.status, 'in_progress'); assert.equal(c.active.work_date, today);
  await fails(rpc(A, 'start_broadcast', { p_page_id: pC, p_product_ids: [S.DK001.id] }), /กำลังบรอดเพจนี้อยู่/);
  assert.equal((await rpc(B, 'finish_broadcast', { p_history_id: s2 })).work_date, today);                       // ปิดงานเดิมเข้าวันเดิม
  assert.equal((await one(M, pC)).status, 'pending'); assert.equal((await db.query('select count(*)::int n from broadcast_tasks where page_id=$1 and task_date=$2', [pC, plus(1)])).rows[0].n, 0);
  const h = (await rpc(A, 'start_broadcast', { p_page_id: pA, p_product_ids: [S.DK001.id], p_schedule_id: id })).history_id; await rpc(A, 'finish_broadcast', { p_history_id: h });
  assert.equal((await rpc(A, 'search_history', { f: { id: h } })).rows[0].message, 'ข้อความแผน');
  const cal = (await rpc(M, 'get_calendar', { p_from: plus(1), p_to: plus(1) }))[0]; assert.deepEqual(cal.pages.map((p) => p.status), ['done', 'pending']);
  await setClock(`timestamptz '${plus(1)} 10:05:00+07'`); await rpc(A, 'refresh_notifications'); await rpc(A, 'refresh_notifications'); assert.equal((await A.from('notifications').select('*').eq('type', 'schedule_due')).data.length, 1);
  await rpc(M, 'move_schedule', { p_id: id, p_date: plus(3) }); assert.equal((await rpc(M, 'get_calendar', { p_from: plus(3), p_to: plus(3) }))[0].scheduled_at.slice(11, 16), '03:00');
  await rpc(M, 'cancel_schedule', { p_id: id }); await fails(rpc(A, 'save_schedule', { p: {} }), /เฉพาะหัวหน้า/);
});
await t('แจ้งเตือนงานค้างนาน และเพจไม่ได้บรอดเกินกำหนด', async () => { const h = (await rpc(B, 'start_broadcast', { p_page_id: pB, p_product_ids: [S['00123'].id] })).history_id; await setClock(`timestamptz '${plus(6)} 09:00:00+07'`); await rpc(M, 'refresh_notifications'); const ty = (await M.from('notifications').select('type')).data.map((x) => x.type); assert.ok(ty.includes('stuck')); assert.ok(ty.includes('overdue')); await rpc(B, 'finish_broadcast', { p_history_id: h }); });
await setClock('now()');
await t('Dashboard นับ SKU กับเพจแยกกันถูกต้อง', async () => { const d = await rpc(M, 'get_dashboard'); assert.equal(d.pages, 3); assert.equal(d.skus, 6); assert.equal(d.series.length, 30); assert.equal(d.pending + d.in_progress + d.done + d.problem + d.skipped, d.pages); });

console.log('\nไฟล์แนบ และ Real-time');
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
await t('รูปแนบ: เจ้าของงาน+หัวหน้าเปิดได้ คนอื่นเปิดไม่ได้', async () => {
  const path = `${idA}/${Date.now()}.png`; const up = await A.storage.from('broadcast-images').upload(path, png, { contentType: 'image/png' }); assert.equal(up.error, null);
  await rpc(A, 'update_history', { p_id: h1, p: { files: [{ path, name: 'โปร.png', mime: 'image/png', size: png.length }] } });
  for (const c of [A, M]) assert.ok((await c.storage.from('broadcast-images').createSignedUrl(path, 60)).data?.signedUrl);
  assert.ok((await B.storage.from('broadcast-images').createSignedUrl(path, 60)).error); assert.ok((await A.storage.from('broadcast-images').upload(`${idB}/x.png`, png, { contentType: 'image/png' })).error);
  await fails(rpc(B, 'update_history', { p_id: (await rpc(B, 'search_history', { f: {} })).rows[0].id, p: { files: [{ path, name: 'x', mime: 'image/png' }] } }), /ไม่มีสิทธิ์ใช้ไฟล์/);
});
await t('Real-time: อีกบัญชีเห็นการเปลี่ยนสถานะ', async () => {
  const got = new Promise((ok, no) => { setTimeout(() => no(new Error('ไม่ได้รับ event ใน 20 วิ')), 20000);
    const s = Date.now(); let started = false; M.channel('t').on('postgres_changes', { event: '*', schema: 'public', table: 'broadcast_tasks' }, (e) => { if (e.new.page_id === pB) ok(Date.now() - s); })
      .subscribe(async (st) => { if (st === 'SUBSCRIBED' && !started) { started = true; await new Promise((r) => setTimeout(r, 3000)); await rpc(B, 'start_broadcast', { p_page_id: pB, p_product_ids: [S['00123'].id] }); } }); });
  await got; await M.removeAllChannels();
});

console.log('\nข้อมูลจำนวนมาก');
await t('นำเข้า 3,000 แถว + โหลดกระดาน', async () => {
  const rows = Array.from({ length: 3000 }, (_, i) => row({ sku: 'L' + String(i % 1500).padStart(5, '0'), product_name: 'สินค้า ' + (i % 1500), page_name: 'เพจใหญ่ ' + i, fb_page_id: String(200000000000000 + i), page_url: 'https://facebook.com/big' + i, category: 'SMASH' }));
  let s = Date.now(); const d = await rpc(M, 'import_rows', { p_rows: rows, p_mode: 'skip', p_dry: true }); const t1 = Date.now() - s;
  s = Date.now(); const r = await rpc(M, 'import_rows', { p_rows: rows, p_mode: 'skip', p_dry: false }); const t2 = Date.now() - s;
  assert.equal(r.pages_added, 3000); assert.equal(r.products_added, 1500); assert.equal(d.links_added, 3000);
  s = Date.now(); const b = await board(M); const t3 = Date.now() - s; assert.equal(b.length, 3003);
  s = Date.now(); await rpc(M, 'get_dashboard'); const t4 = Date.now() - s; s = Date.now(); await rpc(M, 'assign_pages', { p_page_ids: b.map((x) => x.page_id), p_assignee: idB, p_scope: 'default', p_reason: 'ทดสอบ' }); const t5 = Date.now() - s;
  s = Date.now(); await board(A); const t6 = Date.now() - s; s = Date.now(); assert.equal((await rpc(M, 'get_catalog')).pages.length, 3003); const t7 = Date.now() - s;
  console.log(`      พรีวิว ${t1}ms · นำเข้า ${t2}ms · กระดาน ${t3}ms · dashboard ${t4}ms · มอบหมาย 3,003 เพจ ${t5}ms · กระดานพนักงาน ${t6}ms · แคตตาล็อก ${t7}ms`);
});
await done();
