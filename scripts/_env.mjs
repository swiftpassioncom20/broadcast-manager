import { createClient } from '@supabase/supabase-js';
import { existsSync } from 'node:fs';
if (existsSync('.env.local')) process.loadEnvFile('.env.local');
const url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error('ยังไม่มีค่า NEXT_PUBLIC_SUPABASE_URL หรือ SUPABASE_SERVICE_ROLE_KEY ใน .env.local'); process.exit(1); }
export const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
export const host = new URL(url).host;
export const must = async (q) => { const { data, error } = await q; if (error) { console.error('ไม่สำเร็จ:', error.message); process.exit(1); } return data; };
