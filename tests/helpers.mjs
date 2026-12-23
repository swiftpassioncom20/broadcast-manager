import { execSync } from 'node:child_process';
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';
// ชุดทดสอบทำงานกับ Supabase ในเครื่องเท่านั้น (npx supabase start) ห้ามชี้ไปฐานข้อมูลจริง
export const URL_ = process.env.TEST_SUPABASE_URL ?? 'http://127.0.0.1:54321';
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(URL_)) throw new Error('ชุดทดสอบใช้กับ Supabase ในเครื่องเท่านั้น');
// ขอคีย์ของ Supabase ในเครื่องจาก CLI ตอนรัน ไม่เก็บคีย์ไว้ในโค้ด
const cli = () => Object.fromEntries([...execSync('npx supabase status -o env', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).matchAll(/^([A-Z_]+)="?([^"\n]*)"?$/gm)].map((m) => [m[1], m[2]]));
const keys = process.env.TEST_ANON_KEY && process.env.TEST_SERVICE_KEY ? {} : cli();
export const ANON = process.env.TEST_ANON_KEY ?? keys.PUBLISHABLE_KEY ?? keys.ANON_KEY;
export const SERVICE = process.env.TEST_SERVICE_KEY ?? keys.SECRET_KEY ?? keys.SERVICE_ROLE_KEY;
export const PW = 'Test-1234!';
const opt = { auth: { persistSession: false, autoRefreshToken: false } };
export const service = createClient(URL_, SERVICE, opt);
export const anon = () => createClient(URL_, ANON, opt);
export const db = new pg.Pool({ connectionString: 'postgresql://postgres:postgres@127.0.0.1:54322/postgres' });

export async function login(email, password = PW) {
  const c = anon(); const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw error; return c;
}
export async function makeUser(email, full_name, extra = {}) {
  const { data: list } = await service.auth.admin.listUsers({ perPage: 1000 });
  let u = list.users.find((x) => x.email === email);
  if (!u) { const { data, error } = await service.auth.admin.createUser({ email, password: PW, email_confirm: true }); if (error) throw error; u = data.user; }
  const { error } = await service.from('profiles').upsert({ id: u.id, email, full_name, role: 'staff', page_access: 'assigned', is_active: true, ...extra });
  if (error) throw error; return u.id;
}
export async function rpc(c, fn, args) { const { data, error } = await c.rpc(fn, args); if (error) throw new Error(error.message); return data; }
let n = 0, bad = 0;
export async function t(name, fn) {
  try { await fn(); n++; console.log('  ✓', name); } catch (e) { bad++; console.log('  ✗', name, '\n     ', e.stack?.split('\n').slice(0, 4).join('\n      ')); }
}
export async function done() { console.log(`\nผ่าน ${n} / ${n + bad}`); await db.end(); process.exit(bad ? 1 : 0); }
