-- Broadcast Manager : โครงสร้างตาราง
-- เวลาทุกช่องเก็บเป็น timestamptz (UTC) และแปลงเป็น Asia/Bangkok ตอนคำนวณ/แสดงผล

create schema if not exists app;

create type public.user_role      as enum ('owner', 'manager', 'staff');
create type public.task_status    as enum ('pending', 'in_progress', 'done', 'problem', 'skipped');
create type public.history_status as enum ('in_progress', 'done', 'problem', 'cancelled');

-- ───────────── ฟังก์ชันพื้นฐาน ─────────────
-- แยก app.now() ออกมาเพื่อให้ชุดทดสอบจำลองการข้ามวันได้
create function app.now() returns timestamptz language sql stable as $$ select now() $$;
create function app.today() returns date language sql stable as $$ select (app.now() at time zone 'Asia/Bangkok')::date $$;
create function app.bkk_date(ts timestamptz) returns date language sql immutable as $$ select timezone('Asia/Bangkok', ts)::date $$;

create function app.clean_text(v text) returns text language sql immutable as $$
  select nullif(btrim(regexp_replace(coalesce(v, ''), '[\s\u00a0\u200b\ufeff]+', ' ', 'g')), '')
$$;

create function app.clean_url(v text) returns text language plpgsql immutable as $$
declare u text := nullif(regexp_replace(coalesce(v, ''), '[\s\u00a0\u200b\ufeff]+', '', 'g'), '');
begin
  if u is null then return null; end if;
  if u !~* '^[a-z][a-z0-9+.-]*:' and u ~* '^[a-z0-9-]+(\.[a-z0-9-]+)+(/|\?|$)' then u := 'https://' || u; end if;
  return u;
end $$;

create function app.is_safe_url(u text) returns boolean language sql immutable as $$
  select u ~* '^https?://[a-z0-9-]+(\.[a-z0-9-]+)+(:[0-9]+)?([/?#][^\s<>"'']*)?$'
$$;

-- ปรับรูปแบบ URL เพจให้เทียบซ้ำได้ (www./m./web./fb.com, query, / ท้าย, profile.php?id=)
create function app.norm_fb_url(u text) returns text language plpgsql immutable as $$
declare v text := lower(btrim(coalesce(u, ''))); m text[];
begin
  if v = '' then return null; end if;
  v := regexp_replace(v, '^https?://', '');
  v := regexp_replace(v, '^(www|m|web|mbasic|touch|business|[a-z]{2}-[a-z]{2})\.', '');
  v := regexp_replace(v, '^(fb\.com|fb\.me)(?=/|$)', 'facebook.com');
  m := regexp_match(v, '^facebook\.com/profile\.php\?(?:[^#]*&)?id=([0-9]+)');
  if m is not null then return 'facebook.com/' || m[1]; end if;
  m := regexp_match(v, '^facebook\.com/(?:pages|people|p)/[^/]+/([0-9]+)');
  if m is not null then return 'facebook.com/' || m[1]; end if;
  v := regexp_replace(v, '[?#].*$', '');
  return nullif(regexp_replace(v, '/+$', ''), '');
end $$;

-- ───────────── ตารางหลัก ─────────────
create table public.profiles (
  id               uuid primary key references auth.users (id) on delete restrict,
  full_name        text not null check (btrim(full_name) <> ''),
  email            text not null,
  avatar_path      text,
  position         text,
  role             public.user_role not null default 'staff',
  is_active        boolean not null default true,
  can_edit_catalog boolean not null default false,              -- Manager: จัดการสินค้า/เพจ/นำเข้าได้หรือไม่
  page_access      text not null default 'assigned' check (page_access in ('assigned', 'all')), -- Staff: เห็นเฉพาะเพจตัวเอง / ทุกเพจ
  ui_prefs         jsonb not null default '{}',                 -- ตัวกรองล่าสุด ความกว้างคอลัมน์ ฯลฯ
  is_demo          boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create unique index profiles_email_key on public.profiles (lower(email));

create table public.categories (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (btrim(name) <> ''),
  color      text not null default '#3B82F6' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  sort_order integer not null default 0,
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index categories_name_key on public.categories (lower(name));

create table public.products (
  id              uuid primary key default gen_random_uuid(),
  sku             text not null check (sku = btrim(sku) and sku <> ''),   -- เก็บเป็นข้อความเสมอ
  name            text not null default '',
  category_id     uuid references public.categories (id) on delete set null,
  is_active       boolean not null default true,
  note            text,
  external_source text,                                                 -- เผื่อเชื่อม Product Center เช่น 'product_center'
  external_id     text,
  synced_at       timestamptz,
  is_demo         boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint products_sku_key unique (sku),
  constraint products_external_key unique (external_source, external_id)
);
create unique index products_sku_ci_key on public.products (upper(sku));  -- sp001 กับ SP001 คือตัวเดียวกัน
create index products_category_idx on public.products (category_id);

create table public.pages (
  id                  uuid primary key default gen_random_uuid(),
  name                text not null check (btrim(name) <> ''),
  fb_page_id          text check (fb_page_id ~ '^[0-9]{5,25}$'),
  page_url            text check (app.is_safe_url(page_url)),
  page_url_norm       text generated always as (app.norm_fb_url(page_url)) stored,
  inbox_url           text check (app.is_safe_url(inbox_url)),          -- null = สร้างจาก Page ID อัตโนมัติ
  category_id         uuid references public.categories (id) on delete set null, -- ใช้เมื่อเพจยังไม่ผูก SKU
  default_assignee_id uuid references public.profiles (id) on delete set null,
  is_active           boolean not null default true,
  note                text,
  last_broadcast_at   timestamptz,
  is_demo             boolean not null default false,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint pages_fb_page_id_key unique (fb_page_id)
);
create unique index pages_url_noid_key on public.pages (page_url_norm) where fb_page_id is null and page_url_norm is not null;
create index pages_url_norm_idx on public.pages (page_url_norm);
create index pages_assignee_idx on public.pages (default_assignee_id);
create index pages_last_idx on public.pages (last_broadcast_at);

create table public.page_products (
  page_id    uuid not null references public.pages (id) on delete cascade,
  product_id uuid not null references public.products (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint page_products_pkey primary key (page_id, product_id)       -- กันความสัมพันธ์ซ้ำ
);
create index page_products_product_idx on public.page_products (product_id);

create table public.broadcast_schedules (
  id             uuid primary key default gen_random_uuid(),
  scheduled_at   timestamptz not null,
  work_date      date generated always as (app.bkk_date(scheduled_at)) stored,
  assignee_id    uuid references public.profiles (id) on delete set null,
  broadcast_type text,
  promotion      text,
  message        text,
  note           text,
  status         text not null default 'planned' check (status in ('planned', 'cancelled')),
  created_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index schedules_date_idx on public.broadcast_schedules (work_date, status);
create index schedules_assignee_idx on public.broadcast_schedules (assignee_id);

create table public.broadcast_schedule_pages (
  schedule_id uuid not null references public.broadcast_schedules (id) on delete cascade,
  page_id     uuid not null references public.pages (id) on delete cascade,
  primary key (schedule_id, page_id)
);
create index schedule_pages_page_idx on public.broadcast_schedule_pages (page_id);

create table public.broadcast_schedule_products (
  schedule_id uuid not null references public.broadcast_schedules (id) on delete cascade,
  product_id  uuid not null references public.products (id) on delete cascade,
  primary key (schedule_id, product_id)
);
create index schedule_products_product_idx on public.broadcast_schedule_products (product_id);

-- 1 เพจ 1 วัน = 1 งาน (สร้างเมื่อมีการทำอะไรกับเพจนั้นในวันนั้นเท่านั้น ไม่มีแถว = ยังไม่ได้บรอด)
create table public.broadcast_tasks (
  id             uuid primary key default gen_random_uuid(),
  page_id        uuid not null references public.pages (id) on delete restrict,
  task_date      date not null,
  assignee_set   boolean not null default false,                         -- true = กำหนดผู้รับผิดชอบเฉพาะวันนี้
  assignee_id    uuid references public.profiles (id) on delete set null,
  status         public.task_status not null default 'pending',
  problem_reason text,
  note           text,
  updated_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint broadcast_tasks_page_date_key unique (page_id, task_date)
);
create index tasks_date_status_idx on public.broadcast_tasks (task_date, status);
create index tasks_assignee_idx on public.broadcast_tasks (assignee_id, task_date);

create table public.broadcast_history (
  id               uuid primary key default gen_random_uuid(),
  task_id          uuid not null references public.broadcast_tasks (id) on delete restrict,
  page_id          uuid not null references public.pages (id) on delete restrict,
  schedule_id      uuid references public.broadcast_schedules (id) on delete set null,
  work_date        date not null,
  round_no         integer not null check (round_no > 0),
  status           public.history_status not null default 'in_progress',
  assignee_id      uuid references public.profiles (id) on delete set null,
  broadcaster_id   uuid not null references public.profiles (id) on delete restrict,
  -- ข้อมูล ณ เวลาที่บรอด (แก้ชื่อทีหลังประวัติไม่เปลี่ยน)
  page_name        text not null,
  assignee_name    text,
  broadcaster_name text not null,
  category_ids     uuid[] not null default '{}',
  category_names   text not null default '',
  started_at       timestamptz not null default now(),
  finished_at      timestamptz,
  broadcast_type   text,
  promotion        text,
  message          text,
  recipients       integer check (recipients >= 0),
  replies          integer check (replies >= 0),
  orders           integer check (orders >= 0),
  sales            numeric(14, 2) check (sales >= 0),
  note             text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint history_round_key unique (page_id, work_date, round_no),
  constraint history_finish_chk check ((status = 'in_progress') = (finished_at is null))
);
-- หัวใจกันรับงานซ้ำ: เพจหนึ่งมีงานที่กำลังบรอดได้ครั้งละ 1 เท่านั้น ไม่ว่าจะวันไหน
create unique index history_one_active_per_page on public.broadcast_history (page_id) where status = 'in_progress';
create index history_date_idx on public.broadcast_history (work_date desc, started_at desc);
create index history_page_idx on public.broadcast_history (page_id, work_date);
create index history_broadcaster_idx on public.broadcast_history (broadcaster_id, work_date desc);
create index history_status_idx on public.broadcast_history (status, work_date);
create index history_schedule_idx on public.broadcast_history (schedule_id, page_id);
create index history_task_idx on public.broadcast_history (task_id);

create table public.broadcast_history_products (
  history_id   uuid not null references public.broadcast_history (id) on delete cascade,
  product_id   uuid references public.products (id) on delete set null,
  sku          text not null,
  product_name text not null,
  primary key (history_id, sku)
);
create index history_products_sku_idx on public.broadcast_history_products (sku);
create index history_products_product_idx on public.broadcast_history_products (product_id);

create table public.broadcast_attachments (
  id           uuid primary key default gen_random_uuid(),
  history_id   uuid references public.broadcast_history (id) on delete cascade,
  schedule_id  uuid references public.broadcast_schedules (id) on delete cascade,
  storage_path text not null,
  file_name    text not null,
  mime_type    text not null check (mime_type like 'image/%'),
  size_bytes   integer not null default 0,
  uploaded_by  uuid references public.profiles (id) on delete set null,
  created_at   timestamptz not null default now(),
  check (num_nonnulls(history_id, schedule_id) = 1)
);
create index attachments_history_idx on public.broadcast_attachments (history_id);
create index attachments_schedule_idx on public.broadcast_attachments (schedule_id);
create index attachments_path_idx on public.broadcast_attachments (storage_path);

create table public.audit_logs (
  id           bigint generated always as identity primary key,
  actor_id     uuid references public.profiles (id) on delete set null,
  actor_name   text not null,
  action       text not null,
  entity_type  text not null,
  entity_id    text,
  entity_label text,
  old_data     jsonb,
  new_data     jsonb,
  reason       text,
  created_at   timestamptz not null default now()
);
create index audit_created_idx on public.audit_logs (created_at desc);
create index audit_action_idx on public.audit_logs (action, created_at desc);
create index audit_actor_idx on public.audit_logs (actor_id, created_at desc);

create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  type       text not null,
  title      text not null,
  body       text,
  link       text,
  dedupe_key text,
  read_at    timestamptz,
  created_at timestamptz not null default now(),
  constraint notifications_dedupe_key unique (user_id, dedupe_key)
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

create table public.settings (
  key        text primary key,
  value      jsonb not null,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

-- ───────────── ค่าเริ่มต้น ─────────────
insert into public.categories (name, color, sort_order) values
  ('สินค้าปกติ', '#2563EB', 1), ('สินค้าโละ', '#D97706', 2), ('SMASH', '#DC2626', 3),
  ('DKUB', '#0891B2', 4), ('อาหารเสริม', '#059669', 5);

insert into public.settings (key, value) values
  ('company', '{"name":"บริษัทของฉัน","logo_path":null}'),
  ('broadcast_types', '["โปรโมชั่นประจำวัน","โปรโมชั่นประจำเดือน","สินค้าเข้าใหม่","ของกลับมาเติม","กระตุ้นยอดขาย","PAYDAY","แคมเปญ 9.9","แคมเปญ 10.10","แคมเปญ 11.11","แคมเปญ 12.12","โปรใกล้หมด","อื่น ๆ"]'),
  ('statuses', '{"pending":{"label":"ยังไม่ได้บรอด","color":"#64748B"},"in_progress":{"label":"กำลังบรอด","color":"#EA580C"},"done":{"label":"บรอดเรียบร้อยแล้ว","color":"#16A34A"},"problem":{"label":"พบปัญหา","color":"#DC2626"},"skipped":{"label":"งดบรอดวันนี้","color":"#9333EA"}}'),
  ('overdue_days', '3'),
  ('stuck_minutes', '60'),
  ('date_format', '"short"'),
  ('notifications', '{"assigned":true,"reassigned":true,"schedule_due":true,"unfinished":true,"problem":true,"stuck":true,"overdue":true}');
