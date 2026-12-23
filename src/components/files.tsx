'use client';
import { Download, ImagePlus, Loader2, X } from 'lucide-react';
import * as React from 'react';
import { signedUrl, upload } from '@/lib/supabase-client';
import type { FileRef } from '@/lib/types';
import { act, useApp } from './app-context';
import { IconButton } from './ui';

function Thumb({ f, onRemove }: { f: FileRef; onRemove?: () => void }) {
  const [url, setUrl] = React.useState<string | null>(null);
  React.useEffect(() => { let on = true; signedUrl('broadcast-images', f.path).then((u) => on && setUrl(u)); return () => { on = false; }; }, [f.path]);
  const save = () => act(async () => { if (!url) throw new Error('เปิดรูปนี้ไม่ได้'); const r = await fetch(url); if (!r.ok) throw new Error('ดาวน์โหลดรูปไม่สำเร็จ'); const a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); });
  return <div className="relative size-28 overflow-hidden rounded-lg border bg-canvas">{url ? <a href={url} target="_blank" rel="noopener noreferrer" title="เปิดรูปเต็ม">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={url} alt={f.name} className="size-full object-cover" /></a> : <Loader2 className="m-auto mt-11 size-5 animate-spin text-dim" />}
    <div className="absolute bottom-1 right-1 flex gap-1"><IconButton label="ดาวน์โหลดรูป" icon={Download} variant="outline" className="size-7" onClick={save} />{onRemove && <IconButton label="เอารูปออก" icon={X} variant="outline" className="size-7" onClick={onRemove} />}</div></div>;
}
export function Images({ files, onChange }: { files: FileRef[]; onChange?: (f: FileRef[]) => void }) {
  const { me } = useApp(), [busy, setBusy] = React.useState(false), inp = React.useRef<HTMLInputElement>(null);
  const add = async (list: File[]) => { if (!onChange || !list.length) return; setBusy(true); const got: FileRef[] = []; for (const f of list.slice(0, 10 - files.length)) await act(async () => { got.push(await upload('broadcast-images', me.id, f)); }); setBusy(false); if (got.length) onChange([...files, ...got]); };
  if (!onChange && !files.length) return <span className="text-sm text-dim">ไม่มีรูป</span>;
  return <div className="flex flex-wrap gap-2" onPaste={(e) => { const f = [...e.clipboardData.files].filter((x) => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); add(f); } }}>{files.map((f) => <Thumb key={f.path} f={f} onRemove={onChange && (() => onChange(files.filter((x) => x.path !== f.path)))} />)}
    {onChange && files.length < 10 && <button type="button" disabled={busy} onClick={() => inp.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add([...e.dataTransfer.files]); }} className="flex size-28 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-royal/60 text-xs text-navy hover:bg-wash">{busy ? <Loader2 className="size-5 animate-spin" /> : <ImagePlus className="size-5" />}{busy ? 'กำลังอัปโหลด' : 'เพิ่มรูป (ไม่เกิน 5 MB)'}</button>}
    <input ref={inp} type="file" hidden multiple accept="image/png,image/jpeg,image/webp,image/gif" onChange={(e) => { add([...(e.target.files ?? [])]); e.target.value = ''; }} /></div>;
}
