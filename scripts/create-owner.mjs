// สร้างเจ้าของระบบคนแรก: npm run create-owner -- อีเมล "ชื่อ"   (ระบบจะถามรหัสผ่าน)
import { createInterface } from 'node:readline/promises';
import { must, sb } from './_env.mjs';
const [email, name] = process.argv.slice(2);
if (!email || !name) { console.error('วิธีใช้: npm run create-owner -- you@company.com "ชื่อของคุณ"'); process.exit(1); }
if ((await must(sb.from('profiles').select('id').eq('role', 'owner'))).length) { console.error('มีเจ้าของระบบอยู่แล้ว ให้เพิ่มคนใหม่จากหน้าจัดการพนักงาน'); process.exit(1); }
let pw = process.env.OWNER_PASSWORD;
if (!pw) { const rl = createInterface({ input: process.stdin, output: process.stdout }); pw = await rl.question('ตั้งรหัสผ่าน (อย่างน้อย 8 ตัว): '); rl.close(); }
if (pw.length < 8) { console.error('รหัสผ่านสั้นเกินไป'); process.exit(1); }
const { user } = await must(sb.auth.admin.createUser({ email, password: pw, email_confirm: true }));
await must(sb.from('profiles').insert({ id: user.id, email: email.toLowerCase(), full_name: name, role: 'owner', can_edit_catalog: true, page_access: 'all' }));
console.log(`สร้างเจ้าของระบบ ${name} แล้ว ล็อกอินด้วย ${email} ได้เลย`);
