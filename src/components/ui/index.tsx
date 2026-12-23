'use client';
// ชุดคอมโพเนนต์แนว shadcn/ui (Radix + Tailwind + cva)
import { cva, type VariantProps } from 'class-variance-authority';
import { Check, ChevronDown, Loader2, Minus, X, type LucideIcon } from 'lucide-react';
import { Checkbox as RC, Dialog as RD, DropdownMenu as RM, Popover as RP, Tooltip as RT } from 'radix-ui';
import * as React from 'react';
import { cn } from '@/lib/utils';

const button = cva('inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-bold transition-colors select-none disabled:opacity-50 disabled:cursor-not-allowed [&_svg]:shrink-0', {
  variants: {
    variant: {
      primary: 'bg-navy text-white hover:bg-navy-dark', outline: 'border border-line bg-white text-ink hover:bg-wash hover:border-royal/50', soft: 'bg-wash text-navy hover:bg-royal/20',
      ghost: 'text-ink hover:bg-wash', danger: 'bg-red-600 text-white hover:bg-red-700', success: 'bg-green-700 text-white hover:bg-green-800',
    },
    size: { sm: 'h-8 px-2.5 text-[13px]', md: 'h-9 px-3.5 text-sm', icon: 'size-8' },
  },
  defaultVariants: { variant: 'primary', size: 'md' },
});
export type ButtonProps = React.ComponentProps<'button'> & VariantProps<typeof button> & { busy?: boolean; icon?: LucideIcon };
export function Button({ className, variant, size, busy, icon: Icon, children, disabled, type = 'button', ...p }: ButtonProps) {
  return <button type={type} className={cn(button({ variant, size }), className)} disabled={disabled || busy} aria-busy={busy} {...p}>
    {busy ? <Loader2 className="size-4 animate-spin" /> : Icon ? <Icon className="size-4" /> : null}{children}</button>;
}

export function Tip({ label, children, side = 'top' }: { label: React.ReactNode; children: React.ReactNode; side?: 'top' | 'right' | 'bottom' | 'left' }) {
  if (!label) return children;
  return <RT.Root><RT.Trigger asChild>{children}</RT.Trigger><RT.Portal>
    <RT.Content side={side} sideOffset={6} collisionPadding={8} className="z-[80] max-w-72 rounded-md bg-navy-deep px-2.5 py-1.5 text-xs text-white shadow-lg whitespace-pre-line">{label}</RT.Content></RT.Portal></RT.Root>;
}
export const TipProvider = ({ children }: { children: React.ReactNode }) => <RT.Provider delayDuration={250}>{children}</RT.Provider>;
export function IconButton({ label, side, ...p }: ButtonProps & { label: string; side?: 'top' | 'right' | 'bottom' | 'left' }) {
  return <Tip label={label} side={side}><Button size="icon" variant="ghost" aria-label={label} {...p} /></Tip>;
}

const field = 'w-full rounded-md border border-line bg-white px-3 text-sm text-ink outline-none transition-colors focus:border-royal focus:ring-2 focus:ring-royal/25 disabled:bg-canvas disabled:text-dim';
export const Input = ({ className, ...p }: React.ComponentProps<'input'>) => <input className={cn(field, 'h-9', className)} {...p} />;
export const Textarea = ({ className, ...p }: React.ComponentProps<'textarea'>) => <textarea className={cn(field, 'py-2 min-h-20', className)} {...p} />;
export const Select = ({ className, children, wrap, ...p }: React.ComponentProps<'select'> & { wrap?: string }) => <span className={cn('relative block', wrap)}>
  <select className={cn(field, 'h-9 appearance-none pr-8 truncate', className)} {...p}>{children}</select><ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-dim" /></span>;
export function Field({ label, hint, required, children, className }: { label: string; hint?: React.ReactNode; required?: boolean; children: React.ReactNode; className?: string }) {
  return <label className={cn('block cursor-default', className)}><span className="mb-1 block text-[13px] font-bold">{label}{required && <span className="text-red-600"> *</span>}</span>{children}
    {hint && <span className="mt-1 block text-xs text-dim">{hint}</span>}</label>;
}
export function Checkbox({ checked, onChange, label, className, big, disabled }: { checked: boolean | 'indeterminate'; onChange: (v: boolean) => void; label: string; className?: string; big?: boolean; disabled?: boolean }) {
  return <RC.Root checked={checked} disabled={disabled} onCheckedChange={(v) => onChange(v === true)} aria-label={label}
    className={cn('flex shrink-0 items-center justify-center rounded border border-slate-400 bg-white text-white hover:border-navy data-[state=checked]:border-navy data-[state=checked]:bg-navy data-[state=indeterminate]:border-navy data-[state=indeterminate]:bg-navy disabled:opacity-50', big ? 'size-5' : 'size-[18px]', className)}>
    <RC.Indicator>{checked === 'indeterminate' ? <Minus className="size-3.5" strokeWidth={3} /> : <Check className="size-3.5" strokeWidth={3} />}</RC.Indicator></RC.Root>;
}
export const CheckRow = ({ children, ...p }: Omit<React.ComponentProps<typeof Checkbox>, 'label'> & { label: string; children?: React.ReactNode }) =>
  <div className="flex items-start gap-2.5"><Checkbox {...p} className="mt-0.5" /><button type="button" tabIndex={-1} disabled={p.disabled} className="text-left text-sm" onClick={() => p.onChange(p.checked !== true)}>{p.label}{children && <span className="block text-xs text-dim">{children}</span>}</button></div>;

export function Dialog({ open, onClose, title, desc, children, footer, size = 'md' }: { open: boolean; onClose: () => void; title: React.ReactNode; desc?: React.ReactNode; children?: React.ReactNode; footer?: React.ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  return <RD.Root open={open} onOpenChange={(o) => !o && onClose()}><RD.Portal>
    <RD.Overlay className="fixed inset-0 z-50 bg-navy-deep/45" />
    <RD.Content aria-describedby={undefined} onInteractOutside={(e) => e.preventDefault()}
      className={cn('fixed left-1/2 top-1/2 z-50 flex max-h-[94dvh] w-[calc(100vw-20px)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl bg-white shadow-2xl outline-none', { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'h-[94dvh] max-w-[1320px]' }[size])}>
      <div className="flex items-start gap-3 border-b px-5 py-3.5"><div className="min-w-0 flex-1"><RD.Title className="text-base font-bold break-words">{title}</RD.Title>{desc && <div className="text-[13px] text-dim">{desc}</div>}</div>
        <RD.Close asChild><button aria-label="ปิดหน้าต่าง" className="-mr-1.5 rounded-md p-1.5 text-dim hover:bg-wash"><X className="size-5" /></button></RD.Close></div>
      {children && <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>}
      {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t px-5 py-3">{footer}</div>}
    </RD.Content></RD.Portal></RD.Root>;
}
export function Popover({ trigger, children, open, onOpenChange, className, align = 'start' }: { trigger: React.ReactNode; children: React.ReactNode; open?: boolean; onOpenChange?: (o: boolean) => void; className?: string; align?: 'start' | 'center' | 'end' }) {
  return <RP.Root open={open} onOpenChange={onOpenChange}><RP.Trigger asChild>{trigger}</RP.Trigger><RP.Portal>
    <RP.Content align={align} sideOffset={6} collisionPadding={8} className={cn('z-[70] w-72 max-w-[calc(100vw-16px)] rounded-lg border bg-white p-3 shadow-xl outline-none', className)}>{children}</RP.Content></RP.Portal></RP.Root>;
}
export type MenuItem = { label: string; icon?: LucideIcon; onSelect: () => void; danger?: boolean; hidden?: boolean; disabled?: boolean } | 'sep' | false | null | undefined;
export function Menu({ trigger, items, header }: { trigger: React.ReactNode; items: MenuItem[]; header?: React.ReactNode }) {
  return <RM.Root modal={false}><RM.Trigger asChild>{trigger}</RM.Trigger><RM.Portal><RM.Content align="end" sideOffset={6} collisionPadding={8} className="z-[70] min-w-52 rounded-lg border bg-white p-1.5 shadow-xl">
    {header && <div className="mb-1 border-b px-2.5 pb-2 pt-1">{header}</div>}
    {items.map((it, i) => it === 'sep' ? <RM.Separator key={i} className="my-1 h-px bg-line" /> : !it || it.hidden ? null
      : <RM.Item key={i} disabled={it.disabled} onSelect={it.onSelect} className={cn('flex cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-sm outline-none data-[highlighted]:bg-wash data-[disabled]:opacity-45', it.danger && 'text-red-700')}>{it.icon && <it.icon className="size-4 shrink-0" />}{it.label}</RM.Item>)}
  </RM.Content></RM.Portal></RM.Root>;
}
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: React.ReactNode }[]; label: string }) {
  return <div role="group" aria-label={label} className="inline-flex max-w-full overflow-x-auto rounded-lg border bg-white p-0.5">{options.map((o) =>
    <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)} className={cn('whitespace-nowrap rounded-md px-3 py-1.5 text-[13px] font-bold text-dim', value === o.value ? 'bg-navy text-white' : 'hover:bg-wash hover:text-ink')}>{o.label}</button>)}</div>;
}
export const Spinner = ({ label = 'กำลังโหลด…' }: { label?: string }) => <div role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-dim"><Loader2 className="size-5 animate-spin text-royal" />{label}</div>;
export const Empty = ({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children?: React.ReactNode }) =>
  <div className="flex flex-col items-center gap-2 px-6 py-14 text-center"><Icon className="size-9 text-royal/60" strokeWidth={1.5} /><p className="font-bold">{title}</p>{children && <div className="max-w-md text-sm text-dim">{children}</div>}</div>;
export const Card = ({ className, ...p }: React.ComponentProps<'section'>) => <section className={cn('rounded-xl border bg-white', className)} {...p} />;
export const Pill = ({ color, children, className }: { color: string; children: React.ReactNode; className?: string }) =>
  <span className={cn('inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold', className)} style={{ background: color + '1c', color: `color-mix(in srgb, ${color} 78%, #0f172a)` }}>
    <span className="size-1.5 shrink-0 rounded-full" style={{ background: color }} /><span className="truncate">{children}</span></span>;

/** กล่องยืนยัน / ขอเหตุผล */
type Ask = { title: string; body?: React.ReactNode; action: string; danger?: boolean; reason?: string; quick?: string[]; run: (reason: string) => Promise<unknown> };
const AskCtx = React.createContext<(a: Ask) => void>(() => {});
export const useAsk = () => React.useContext(AskCtx);
export function AskProvider({ children }: { children: React.ReactNode }) {
  const [a, set] = React.useState<Ask | null>(null), [r, setR] = React.useState(''), [busy, setBusy] = React.useState(false);
  const ask = React.useCallback((x: Ask) => { setR(''); set(x); }, []);
  const go = async () => { if (!a || busy || (a.reason && !r.trim())) return; setBusy(true); try { if ((await a.run(r.trim())) !== false) set(null); } finally { setBusy(false); } };
  return <AskCtx.Provider value={ask}>{children}{a && <Dialog open onClose={() => !busy && set(null)} title={a.title} size="sm" footer={<><Button variant="outline" onClick={() => set(null)} disabled={busy}>ปิด</Button>
    <Button variant={a.danger ? 'danger' : 'primary'} busy={busy} disabled={!!a.reason && !r.trim()} onClick={go}>{a.action}</Button></>}>
    <div className="space-y-3 text-sm">{a.body}{a.reason && <Field label={a.reason} required><Textarea autoFocus value={r} maxLength={300} onChange={(e) => setR(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); go(); } }} /></Field>}
      {a.quick && <div className="flex flex-wrap gap-1.5">{a.quick.map((q) => <Button key={q} size="sm" variant="soft" onClick={() => setR(q)}>{q}</Button>)}</div>}</div></Dialog>}</AskCtx.Provider>;
}
