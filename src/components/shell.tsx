'use client';
import { CalendarDays, ChartNoAxesCombined, ChevronsLeft, ChevronsRight, History, ImageUp, KeyRound, LogOut, Megaphone, Menu as MenuIcon, PackageSearch, Settings, Users } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import * as React from 'react';
import { Toaster } from 'sonner';
import { bkkDate, fmtDate, fmtWeekday } from '@/lib/format';
import { rpc, signedUrl, supabase, thaiError, upload } from '@/lib/supabase-client';
import { cn } from '@/lib/utils';
import { act, AppProvider, Avatar, useApp, useNow, type AppData } from './app-context';
import { Notifications } from './notifications';
import { AskProvider, Button, Dialog, Field, IconButton, Input, Menu, Tip, TipProvider } from './ui';

const NAV = [
  { href: '/', label: 'ภาพรวม', icon: ChartNoAxesCombined }, { href: '/today', label: 'บรอดแคสต์วันนี้', icon: Megaphone },
  { href: '/catalog', label: 'จัดการสินค้าและเพจ', icon: PackageSearch, role: 'manager' }, { href: '/calendar', label: 'ปฏิทินบรอดแคสต์', icon: CalendarDays },
  { href: '/history', label: 'ประวัติการบรอด', icon: History }, { href: '/staff', label: 'จัดการพนักงาน', icon: Users, role: 'manager' }, { href: '/settings', label: 'ตั้งค่าระบบ', icon: Settings, role: 'owner' },
] as const;
export const ROLE_TH = { owner: 'เจ้าของระบบ', manager: 'หัวหน้าแอดมิน', staff: 'พนักงาน' };
const signOut = async () => { await supabase.auth.signOut({ scope: 'local' }); location.assign('/login'); };

export function Blocked({ title, body }: { title: string; body: string }) {
  return <main className="flex min-h-dvh items-center justify-center p-6"><div className="max-w-md rounded-xl border bg-white p-7 text-center"><h1 className="text-lg font-bold">{title}</h1><p className="mb-5 mt-1.5 text-sm text-dim">{body}</p><Button icon={LogOut} onClick={signOut}>ออกจากระบบ</Button></div></main>;
}

export function Shell({ initial, children }: { initial: AppData; children: React.ReactNode }) {
  return <TipProvider><AppProvider initial={initial}><AskProvider><Frame>{children}</Frame></AskProvider></AppProvider><Toaster position="bottom-right" richColors closeButton toastOptions={{ style: { fontFamily: 'var(--font-sans)' } }} /></TipProvider>;
}

function Frame({ children }: { children: React.ReactNode }) {
  const { me, settings, pref, setPref } = useApp(), path = usePathname();
  const [mini, setMini] = React.useState(() => pref('sidebar_mini', false)), [drawer, setDrawer] = React.useState(false), [pw, setPw] = React.useState(false), [logo, setLogo] = React.useState<string | null>(null);
  const file = React.useRef<HTMLInputElement>(null), { refresh } = useApp(), today = bkkDate(useNow());
  React.useEffect(() => { if (settings.company.logo_path) signedUrl('company-assets', settings.company.logo_path).then(setLogo); else setLogo(null); }, [settings.company.logo_path]);
  React.useEffect(() => setDrawer(false), [path]);
  const items = NAV.filter((n) => !('role' in n) || me.role === 'owner' || n.role === me.role);
  const nav = (small: boolean) => <>
    <div className={cn('flex h-16 items-center gap-3 px-4', small && 'justify-center px-0')}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={logo ?? '/icon.svg'} alt="" className="size-9 shrink-0 rounded-lg bg-white/10 object-contain" />
      {!small && <div className="min-w-0 leading-tight"><b className="block truncate">Broadcast Manager</b><span className="block truncate text-xs text-blue-200">{settings.company.name}</span></div>}</div>
    <nav aria-label="เมนูหลัก" className="flex-1 space-y-1 overflow-y-auto px-2.5 py-2">{items.map((n) => { const on = n.href === '/' ? path === '/' : path.startsWith(n.href);
      const a = <Link key={n.href} href={n.href} aria-current={on ? 'page' : undefined} aria-label={n.label} className={cn('flex h-11 items-center gap-3 rounded-lg px-3 text-blue-100 focus-visible:outline-white hover:bg-white/10 hover:text-white', small && 'justify-center px-0', on && 'bg-royal/90 font-bold text-white hover:bg-royal/90')}><n.icon className="size-5 shrink-0" />{!small && <span className="truncate">{n.label}</span>}</Link>;
      return small ? <Tip key={n.href} label={n.label} side="right">{a}</Tip> : a; })}</nav></>;
  return <div className="flex h-dvh overflow-hidden">
    <aside className={cn('hidden shrink-0 flex-col bg-navy-deep text-white lg:flex', mini ? 'w-[68px]' : 'w-[236px]')}>{nav(mini)}
      <button onClick={() => { setMini(!mini); setPref('sidebar_mini', !mini); }} aria-label={mini ? 'ขยายเมนู' : 'ย่อเมนู'} className="m-2.5 flex h-10 items-center justify-center gap-2 rounded-lg text-sm text-blue-200 hover:bg-white/10">{mini ? <ChevronsRight className="size-5" /> : <><ChevronsLeft className="size-5" />ย่อเมนู</>}</button></aside>
    {drawer && <div className="fixed inset-0 z-40 lg:hidden"><div className="absolute inset-0 bg-navy-deep/50" onClick={() => setDrawer(false)} /><aside className="absolute inset-y-0 left-0 flex w-64 flex-col bg-navy-deep text-white">{nav(false)}</aside></div>}
    <div className="flex min-w-0 flex-1 flex-col">
      <header className="flex h-14 shrink-0 items-center gap-2 border-b bg-white px-3 sm:px-5">
        <IconButton label="เปิดเมนู" icon={MenuIcon} className="lg:hidden" onClick={() => setDrawer(true)} />
        <h1 className="min-w-0 truncate text-[17px] font-bold">{items.find((n) => (n.href === '/' ? path === '/' : path.startsWith(n.href)))?.label}</h1>
        <div className="ml-auto flex items-center gap-1 sm:gap-2"><span className="hidden text-sm text-dim md:block">{fmtWeekday(today)}ที่ {fmtDate(today, 'long')}</span><Notifications />
          <Menu header={<><b className="block text-sm">{me.full_name}</b><span className="text-xs text-dim">{me.email}</span></>} trigger={<button className="flex items-center gap-2 rounded-lg p-1 pr-2 text-left hover:bg-wash" aria-label="บัญชีของฉัน"><Avatar id={me.id} size={32} /><span className="hidden leading-tight sm:block"><b className="block max-w-36 truncate text-[13px]">{me.full_name}</b><span className="block text-xs text-dim">{ROLE_TH[me.role]}</span></span></button>}
            items={[{ label: 'เปลี่ยนรูปโปรไฟล์', icon: ImageUp, onSelect: () => file.current?.click() }, { label: 'เปลี่ยนรหัสผ่าน', icon: KeyRound, onSelect: () => setPw(true) }]} />
          <IconButton label="ออกจากระบบ" icon={LogOut} onClick={signOut} side="bottom" /></div>
      </header>
      <main className="flex min-h-0 flex-1 flex-col overflow-y-auto">{children}</main>
    </div>
    <input ref={file} type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) await act(async () => { await rpc('update_me', { p_avatar: (await upload('company-assets', me.id, f)).path }); await refresh(); }, 'เปลี่ยนรูปโปรไฟล์แล้ว'); }} />
    {pw && <Password onClose={() => setPw(false)} />}
  </div>;
}

function Password({ onClose }: { onClose: () => void }) {
  const { me } = useApp(), [o, setO] = React.useState(''), [a, setA] = React.useState(''), [b, setB] = React.useState(''), [busy, setBusy] = React.useState(false), [err, setErr] = React.useState('');
  const save = async () => {
    if (a.length < 8) return setErr('รหัสผ่านใหม่ต้องยาวอย่างน้อย 8 ตัว'); if (a !== b) return setErr('รหัสผ่านใหม่สองช่องไม่ตรงกัน');
    setBusy(true); setErr('');
    const { error } = await supabase.auth.signInWithPassword({ email: me.email, password: o });
    if (error) { setErr('รหัสผ่านปัจจุบันไม่ถูกต้อง'); setBusy(false); return; }
    const r = await supabase.auth.updateUser({ password: a }); setBusy(false);
    if (r.error) setErr(/different/i.test(r.error.message) ? 'รหัสผ่านใหม่ต้องไม่ซ้ำของเดิม' : thaiError(r.error)); else { await act(async () => {}, 'เปลี่ยนรหัสผ่านแล้ว'); onClose(); }
  };
  return <Dialog open onClose={onClose} title="เปลี่ยนรหัสผ่าน" size="sm" footer={<Button busy={busy} onClick={save}>เปลี่ยนรหัสผ่าน</Button>}><div className="space-y-3">
    <Field label="รหัสผ่านปัจจุบัน"><Input type="password" autoComplete="current-password" value={o} onChange={(e) => setO(e.target.value)} /></Field>
    <Field label="รหัสผ่านใหม่" hint="อย่างน้อย 8 ตัว"><Input type="password" autoComplete="new-password" value={a} onChange={(e) => setA(e.target.value)} /></Field>
    <Field label="รหัสผ่านใหม่อีกครั้ง"><Input type="password" autoComplete="new-password" value={b} onChange={(e) => setB(e.target.value)} /></Field>{err && <p role="alert" className="text-sm text-red-700">{err}</p>}</div></Dialog>;
}
