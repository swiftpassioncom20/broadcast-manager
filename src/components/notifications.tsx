'use client';
import { AlarmClock, Bell, BellRing, CalendarX2, CircleAlert, Hourglass, ListTodo, UserRoundCheck, UserRoundCog, type LucideIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import * as React from 'react';
import { toast } from 'sonner';
import { ago } from '@/lib/format';
import { rpc, supabase } from '@/lib/supabase-client';
import type { Notice } from '@/lib/types';
import { cn } from '@/lib/utils';
import { useApp } from './app-context';
import { Button, Popover } from './ui';

const ICON: Record<string, LucideIcon> = { assigned: UserRoundCheck, reassigned: UserRoundCog, schedule_due: AlarmClock, unfinished: ListTodo, problem: CircleAlert, stuck: Hourglass, overdue: CalendarX2 };
export function Notifications() {
  const { me } = useApp(), router = useRouter();
  const [list, setList] = React.useState<Notice[]>([]), [open, setOpen] = React.useState(false), unread = list.filter((n) => !n.read_at).length;
  const load = React.useCallback(async () => { const { data } = await supabase.from('notifications').select('*').order('created_at', { ascending: false }).limit(50); if (data) setList(data as Notice[]); }, []);
  React.useEffect(() => {
    load(); const tick = () => { if (!document.hidden) rpc('refresh_notifications').then(load).catch(() => {}); }; tick(); const t = setInterval(tick, 60000);
    const ch = supabase.channel('notices').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${me.id}` }, ({ new: n }) => { setList((l) => (l.some((x) => x.id === n.id) ? l : [n as Notice, ...l])); toast.info(n.title, { description: n.body, action: n.link ? { label: 'เปิดดู', onClick: () => router.push(n.link) } : undefined }); }).subscribe();
    return () => { clearInterval(t); supabase.removeChannel(ch); };
  }, [load, me.id, router]);
  const read = (ids: string[] | null) => { setList((l) => l.map((n) => (!ids || ids.includes(n.id) ? { ...n, read_at: n.read_at ?? new Date().toISOString() } : n))); rpc('mark_notifications_read', { p_ids: ids }).catch(() => {}); };
  return <Popover open={open} onOpenChange={setOpen} align="end" className="w-96 p-0" trigger={<button title="การแจ้งเตือน" aria-label={`การแจ้งเตือน ${unread} รายการยังไม่อ่าน`} className="relative rounded-md p-2 hover:bg-wash"><Bell className="size-5" />{unread > 0 && <span className="tnum absolute right-0 top-0 min-w-[18px] rounded-full bg-red-600 px-1 text-center text-[11px] font-bold leading-[18px] text-white">{unread > 99 ? '99+' : unread}</span>}</button>}>
    <div className="flex items-center justify-between border-b px-4 py-2.5"><b>การแจ้งเตือน</b><Button size="sm" variant="ghost" disabled={!unread} onClick={() => read(null)}>อ่านทั้งหมดแล้ว</Button></div>
    <div className="thin-scroll max-h-[60dvh] overflow-y-auto">{list.length ? list.map((n) => { const I = ICON[n.type] ?? BellRing; return <button key={n.id} onClick={() => { read([n.id]); setOpen(false); if (n.link) router.push(n.link); }} className={cn('flex w-full gap-3 border-b px-4 py-3 text-left hover:bg-wash', !n.read_at && 'bg-[#f3f7ff]')}>
      <I className={cn('mt-0.5 size-[18px] shrink-0', n.type === 'problem' || n.type === 'stuck' ? 'text-red-600' : 'text-navy')} /><span className="min-w-0 flex-1"><span className={cn('block text-sm', !n.read_at && 'font-bold')}>{n.title}</span>{n.body && <span className="block text-[13px] text-dim">{n.body}</span>}<span className="text-xs text-dim">{ago(n.created_at)}</span></span></button>; })
      : <p className="px-4 py-10 text-center text-sm text-dim">ยังไม่มีการแจ้งเตือน</p>}</div></Popover>;
}
