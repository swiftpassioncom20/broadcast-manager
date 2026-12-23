'use client';
import { Eye, EyeOff } from 'lucide-react';
import * as React from 'react';
import { Button, Field, Input } from '@/components/ui';
import { supabase, thaiError } from '@/lib/supabase-client';

export function LoginForm() {
  const [email, setEmail] = React.useState(''), [pw, setPw] = React.useState(''), [show, setShow] = React.useState(false), [busy, setBusy] = React.useState(false), [err, setErr] = React.useState('');
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (busy) return; setBusy(true); setErr('');
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: pw });
      if (error) { setErr(/invalid login/i.test(error.message) ? 'อีเมลหรือรหัสผ่านไม่ถูกต้อง' : /banned/i.test(error.message) ? 'บัญชีนี้ถูกระงับ ติดต่อเจ้าของระบบ' : /rate/i.test(error.message) ? 'ลองหลายครั้งเกินไป รอสักครู่แล้วลองใหม่' : thaiError(error)); setBusy(false); return; }
      const n = new URLSearchParams(location.search).get('next'); location.assign(n && /^\/(?![/\\])/.test(n) ? n : '/today');
    } catch (x) { setErr(thaiError(x)); setBusy(false); }
  };
  return <main className="grid min-h-dvh lg:grid-cols-[1fr_minmax(420px,38%)]">
    <section className="hidden flex-col justify-between bg-navy-deep p-12 text-white lg:flex">
      <div className="flex items-center gap-3">{/* eslint-disable-next-line @next/next/no-img-element */}<img src="/icon.svg" alt="" className="size-10" /><span className="text-lg font-bold">Broadcast Manager</span></div>
      <div><h1 className="max-w-lg text-[34px] font-bold leading-snug">วันนี้เพจไหนบรอดแล้ว<br />เพจไหนยังไม่บรอด<br />เห็นครบในหน้าเดียว</h1>
        <div aria-hidden className="mt-9 flex h-3 max-w-lg gap-0.5 overflow-hidden rounded-full"><span className="w-[58%] bg-[#4ade80]" /><span className="w-[9%] bg-[#fb923c]" /><span className="w-[4%] bg-[#f87171]" /><span className="flex-1 bg-white/20" /></div></div>
      <p className="text-sm text-blue-200">ระบบภายในบริษัท ใช้ได้เฉพาะบัญชีที่เจ้าของระบบสร้างให้</p>
    </section>
    <section className="flex items-center justify-center bg-white p-6"><form onSubmit={submit} className="w-full max-w-sm space-y-4">
      {/* eslint-disable-next-line @next/next/no-img-element */}<img src="/icon.svg" alt="" className="size-11 lg:hidden" />
      <h2 className="text-2xl font-bold">เข้าสู่ระบบ</h2>
      <Field label="อีเมล"><Input type="email" name="email" autoComplete="username" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} className="h-11" /></Field>
      <Field label="รหัสผ่าน"><span className="relative block"><Input type={show ? 'text' : 'password'} name="password" autoComplete="current-password" required value={pw} onChange={(e) => setPw(e.target.value)} className="h-11 pr-11" />
        <button type="button" aria-label={show ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'} onClick={() => setShow(!show)} className="absolute right-1.5 top-1.5 rounded p-1.5 text-dim hover:bg-wash">{show ? <EyeOff className="size-5" /> : <Eye className="size-5" />}</button></span></Field>
      {err && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">{err}</p>}
      <Button type="submit" busy={busy} className="h-11 w-full">เข้าสู่ระบบ</Button>
      <p className="text-[13px] text-dim">ลืมรหัสผ่าน ให้เจ้าของระบบตั้งใหม่ให้ที่หน้าจัดการพนักงาน</p></form></section></main>;
}
