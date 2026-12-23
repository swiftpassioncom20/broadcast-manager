// ข้อมูลตัวอย่างสำหรับทดลอง แยกจากข้อมูลจริงด้วย is_demo = true, SKU ขึ้นต้น DEMO-, ชื่อเพจขึ้นต้น [ตัวอย่าง]
//   npm run seed:demo          ใส่ข้อมูลตัวอย่าง + บัญชีทดลอง 4 บัญชี
//   npm run seed:demo:remove   ลบออกทั้งหมด ไม่แตะข้อมูลจริง
import { randomBytes } from 'node:crypto';
import { host, must, sb } from './_env.mjs';
const USERS = [['manager', 'หัวหน้าฝน', 'หัวหน้าแอดมิน', 'manager'], ['nam', 'น้ำ', 'แอดมิน', 'staff'], ['bow', 'โบว์', 'แอดมิน', 'staff'], ['tum', 'ตั้ม', 'แอดมิน', 'staff']];
const mail = (u) => `demo-${u}@example.com`;
const chunk = async (table, rows, n = 500) => { for (let i = 0; i < rows.length; i += n) await must(sb.from(table).insert(rows.slice(i, i + n))); };

if (process.argv.includes('--remove')) {
  const pages = (await must(sb.from('pages').select('id').eq('is_demo', true).limit(1000))).map((x) => x.id), users = (await must(sb.from('profiles').select('id').eq('is_demo', true))).map((x) => x.id);
  for (let i = 0; i < pages.length; i += 100) { const c = pages.slice(i, i + 100); await must(sb.from('broadcast_history').delete().in('page_id', c)); await must(sb.from('broadcast_tasks').delete().in('page_id', c)); }
  await must(sb.from('broadcast_schedules').delete().like('note', '[ตัวอย่าง]%'));
  await must(sb.from('pages').delete().eq('is_demo', true)); await must(sb.from('products').delete().eq('is_demo', true));
  for (const id of users) { const { error } = await sb.from('profiles').delete().eq('id', id); if (error) console.warn('บัญชีทดลองนี้เคยบรอดเพจจริง จึงเก็บประวัติไว้และระงับบัญชีแทน'), await must(sb.from('profiles').update({ is_active: false }).eq('id', id)); else await sb.auth.admin.deleteUser(id); }
  console.log(`ลบข้อมูลตัวอย่างออกจาก ${host} แล้ว`); process.exit(0);
}
if ((await must(sb.from('pages').select('id').eq('is_demo', true).limit(1))).length) { console.error('มีข้อมูลตัวอย่างอยู่แล้ว ลบก่อนด้วย npm run seed:demo:remove'); process.exit(1); }

const pw = process.env.DEMO_PASSWORD ?? 'Demo-' + randomBytes(6).toString('base64url'), ids = {};
for (const [u, name, position, role] of USERS) { const { user } = await must(sb.auth.admin.createUser({ email: mail(u), password: pw, email_confirm: true })); ids[u] = user.id; await must(sb.from('profiles').insert({ id: user.id, email: mail(u), full_name: name, position, role, can_edit_catalog: role === 'manager', page_access: role === 'manager' ? 'all' : 'assigned', is_demo: true })); }
const cats = await must(sb.from('categories').select('id,name').order('sort_order')), cat = (n) => cats.find((c) => c.name === n)?.id ?? cats[0].id;
const NAMES = [['ผ้าอ้อมเด็กแบบกางเกง', 'สินค้าปกติ'], ['ขวดนมกันสำลัก', 'สินค้าปกติ'], ['รถเข็นเด็กพับได้', 'สินค้าปกติ'], ['เบาะรองคลาน', 'สินค้าโละ'], ['กล่องเก็บของล้อเลื่อน', 'สินค้าโละ'], ['ชุดเครื่องครัวเคลือบ', 'SMASH'], ['ไม้ถูพื้นรีดน้ำ', 'SMASH'], ['ตัวต่อเสริมพัฒนาการ', 'DKUB'], ['รองเท้าหัดเดิน', 'DKUB'], ['คอลลาเจนผง', 'อาหารเสริม'], ['วิตามินรวมผู้ใหญ่', 'อาหารเสริม'], ['โปรตีนพืช', 'อาหารเสริม']];
const products = await must(sb.from('products').insert(Array.from({ length: 48 }, (_, i) => ({ sku: 'DEMO-' + String(i + 1).padStart(3, '0'), name: NAMES[i % 12][0] + (i >= 12 ? ` รุ่น ${Math.floor(i / 12) + 1}` : ''), category_id: cat(NAMES[i % 12][1]), is_demo: true }))).select());
const SHOP = ['คุณแม่มือใหม่', 'บ้านของใช้', 'ของดีราคาโรงงาน', 'เด็กน้อยช้อป', 'สุขภาพดีทุกวัน', 'ครัวคุณแม่', 'โปรเด็ดทุกวัน', 'ของเล่นเสริมทักษะ'], staff = ['nam', 'bow', 'tum'].map((u) => ids[u]);
const pages = []; const seed = Array.from({ length: 160 }, (_, i) => ({ name: `[ตัวอย่าง] ${SHOP[i % 8]} ${Math.floor(i / 8) + 1}`, fb_page_id: String(999000000000 + i), page_url: `https://www.facebook.com/${999000000000 + i}`, default_assignee_id: i % 11 === 10 ? null : staff[i % 3], is_active: i % 40 !== 39, is_demo: true }));
pages.push(...await must(sb.from('pages').insert(seed).select()));
const link = pages.flatMap((p, i) => [...new Set([i % 48, ...(i % 4 === 0 ? [(i * 7 + 5) % 48] : []), ...(i % 9 === 0 ? [(i * 5 + 11) % 48, (i * 3 + 20) % 48] : [])])].map((k) => ({ page_id: p.id, product_id: products[k].id }))); await chunk('page_products', link);

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date()), day = (n) => new Date(Date.parse(today) - n * 864e5).toISOString().slice(0, 10), rnd = (i, n) => ((i * 9301 + 49297) % 233280) / 233280 * n | 0;
const tasks = [], hist = [], hp = []; const TYPES = ['โปรโมชั่นประจำวัน', 'กระตุ้นยอดขาย', 'ของกลับมาเติม', 'PAYDAY'], name = Object.fromEntries(USERS.map(([u, n]) => [ids[u], n])), now = Date.now();
for (let d = 29; d >= 0; d--) pages.forEach((p, i) => {
  if (!p.is_active) return; const r = rnd(i * 31 + d * 17, 100), t0 = Date.parse(`${day(d)}T08:30:00+07:00`) + rnd(i + d, 480) * 60000; if (r > (d ? 44 : 38) || (d < 6 && i % 13 === 0)) return; if (d === 0 && t0 > now - 9e5) return;
  const st = d === 0 && r < 2 ? 'problem' : 'done', tid = crypto.randomUUID(), hid = crypto.randomUUID(), by = p.default_assignee_id ?? staff[i % 3], ps = link.filter((l) => l.page_id === p.id).slice(0, 1).map((l) => products.find((x) => x.id === l.product_id));
  tasks.push({ id: tid, page_id: p.id, task_date: day(d), status: st, problem_reason: st === 'problem' ? 'เพจถูกจำกัดการส่งข้อความ' : null });
  hist.push({ id: hid, task_id: tid, page_id: p.id, work_date: day(d), round_no: 1, status: st, assignee_id: p.default_assignee_id, broadcaster_id: by, page_name: p.name, assignee_name: name[p.default_assignee_id] ?? null, broadcaster_name: name[by], category_ids: ps.map((x) => x.category_id), category_names: cats.find((c) => c.id === ps[0].category_id)?.name ?? '', started_at: new Date(t0).toISOString(), finished_at: new Date(t0 + (3 + r % 9) * 60000).toISOString(), broadcast_type: TYPES[i % 4], message: r % 3 ? null : `โปรพิเศษวันนี้ ${ps[0].name} ลดเหลือราคาโรงงาน ทักแชทสั่งได้เลย` });
  ps.forEach((x) => hp.push({ history_id: hid, product_id: x.id, sku: x.sku, product_name: x.name }));
});
await chunk('broadcast_tasks', tasks); await chunk('broadcast_history', hist); await chunk('broadcast_history_products', hp);
const last = new Map(); hist.forEach((h) => { if (h.status === 'done') last.set(h.page_id, h.finished_at); }); await Promise.all([...last].map(([id, t]) => must(sb.from('pages').update({ last_broadcast_at: t }).eq('id', id))));
for (const [n, h, promo, type, u, a, b] of [[0, 14, 'ซื้อ 2 แถม 1', 'โปรโมชั่นประจำวัน', 'nam', 0, 9], [0, 19, 'PAYDAY ลดทั้งร้าน', 'PAYDAY', 'bow', 10, 24], [-1, 10, 'ของเข้าใหม่', 'สินค้าเข้าใหม่', 'tum', 25, 33], [-3, 11, 'ส่งท้ายปี', 'กระตุ้นยอดขาย', null, 40, 60], [2, 10, 'ล้างสต๊อก', 'โปรใกล้หมด', 'nam', 0, 6]]) {
  const [s] = await must(sb.from('broadcast_schedules').insert({ scheduled_at: `${day(n)}T${h}:00:00+07:00`, assignee_id: u && ids[u], broadcast_type: type, promotion: promo, message: `${promo} วันนี้เท่านั้น ทักแชทรับโปรได้เลย`, note: '[ตัวอย่าง] แผนทดลอง', created_by: ids.manager }).select()); const pg = pages.slice(a, b).filter((p) => p.is_active);
  await must(sb.from('broadcast_schedule_pages').insert(pg.map((p) => ({ schedule_id: s.id, page_id: p.id })))); await must(sb.from('broadcast_schedule_products').insert([...new Set(pg.slice(0, 4).map((p) => link.find((l) => l.page_id === p.id).product_id))].map((x) => ({ schedule_id: s.id, product_id: x }))));
}
console.log(`ใส่ข้อมูลตัวอย่างใน ${host} แล้ว: 48 SKU, 160 เพจ, ประวัติ ${hist.length} ครั้ง\n\nบัญชีทดลอง (รหัสผ่านเดียวกันทุกบัญชี: ${pw})`); USERS.forEach(([u, n, p]) => console.log(`  ${mail(u)}  ${n} (${p})`)); console.log('\nเลิกใช้แล้วลบด้วย: npm run seed:demo:remove');
