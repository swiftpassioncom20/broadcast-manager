import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
const d = 'supabase/migrations/';
writeFileSync('supabase/setup-all.sql', '-- ไฟล์รวม migration ทั้งหมด สำหรับวางใน Supabase > SQL Editor ครั้งเดียวตอนติดตั้ง\n-- สร้างอัตโนมัติด้วย npm run build:sql ห้ามแก้ไฟล์นี้ตรง ๆ ให้แก้ใน supabase/migrations\nbegin;\n\n' + readdirSync(d).sort().map((f) => `-- ═════ ${f} ═════\n` + readFileSync(d + f, 'utf8')).join('\n') + '\ncommit;\n');
