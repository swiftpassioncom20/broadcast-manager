'use client';
import { createBrowserClient } from '@supabase/ssr';

export const supabase = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://localhost', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? 'missing');

const EN: [RegExp, string][] = [
  [/fetch|network|load failed/i, 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ เช็กอินเทอร์เน็ตแล้วลองใหม่'],
  [/JWT|session|not authenticated/i, 'หมดเวลาเข้าสู่ระบบ ล็อกอินใหม่อีกครั้ง'],
  [/permission denied|row-level security/i, 'บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้'],
  [/statement timeout|canceling/i, 'รายการเยอะเกินไป ระบบหมดเวลา ลองแบ่งทำทีละชุด'],
  [/invalid input syntax|out of range|violates/i, 'ข้อมูลที่กรอกไม่ถูกต้อง ตรวจตัวเลขและลิงก์อีกครั้ง'],
  [/maximum allowed size|too large/i, 'ไฟล์ใหญ่เกินกำหนด'], [/mime type/i, 'รองรับเฉพาะไฟล์รูป PNG, JPG, WebP'],
];
export const thaiError = (e: unknown): string => {
  const m = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  if (/[ก-๙]/.test(m)) return m;
  return EN.find(([r]) => r.test(m))?.[1] ?? `เกิดข้อผิดพลาด: ${m}`;
};
export async function rpc<T = void>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(thaiError(error));
  return data as T;
}

const cache = new Map<string, { url: string; exp: number }>();
export async function signedUrl(bucket: 'broadcast-images' | 'company-assets', path: string): Promise<string | null> {
  const k = bucket + path, hit = cache.get(k);
  if (hit && hit.exp > Date.now()) return hit.url;
  const { data } = await supabase.storage.from(bucket).createSignedUrl(path, 3600);
  if (!data) return null;
  cache.set(k, { url: data.signedUrl, exp: Date.now() + 50 * 60e3 });
  return data.signedUrl;
}
const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
export async function upload(bucket: 'broadcast-images' | 'company-assets', userId: string, file: File) {
  if (!EXT[file.type]) throw new Error('รองรับเฉพาะไฟล์รูป PNG, JPG, WebP');
  const max = bucket === 'company-assets' ? 2 : 5;
  if (file.size > max * 1024 * 1024) throw new Error(`รูปต้องไม่เกิน ${max} MB`);
  const path = `${userId}/${crypto.randomUUID()}.${EXT[file.type]}`;
  const { error } = await supabase.storage.from(bucket).upload(path, file, { contentType: file.type });
  if (error) throw new Error(thaiError(error));
  return { path, name: file.name, mime: file.type, size: file.size };
}
