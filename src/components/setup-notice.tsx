export function SetupNotice() {
  return <main className="flex min-h-dvh items-center justify-center p-6"><div className="max-w-xl rounded-xl border bg-white p-7">
    <h1 className="text-lg font-bold">ยังไม่ได้เชื่อมต่อฐานข้อมูล Supabase</h1>
    <p className="mt-2 text-sm text-dim">ระบบยังไม่มีค่าการเชื่อมต่อ จึงยังใช้งานไม่ได้ ทำตามนี้ให้ครบก่อน</p>
    <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm">
      <li>สร้างโปรเจกต์ใหม่ใน Supabase แล้วรันไฟล์ <code>supabase/setup-all.sql</code> ใน SQL Editor</li>
      <li>คัดลอก <code>.env.example</code> เป็น <code>.env.local</code> (หรือใส่ใน Environment variables ของ Netlify) แล้วเติมค่า 3 ตัว</li>
      <li>รันใหม่หรือ Deploy ใหม่ แล้วสร้างบัญชีเจ้าของระบบตาม README</li></ol></div></main>;
}
