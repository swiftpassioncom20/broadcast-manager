-- ไฟล์รวม migration ทั้งหมด สำหรับวางใน Supabase > SQL Editor ครั้งเดียวตอนติดตั้ง
-- สร้างอัตโนมัติด้วย npm run build:sql ห้ามแก้ไฟล์นี้ตรง ๆ ให้แก้ใน supabase/migrations
begin;

-- ═════ 20261223000100_schema.sql ═════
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

-- ═════ 20261223000200_security.sql ═════
-- Broadcast Manager : สิทธิ์ (RLS) / Audit / Storage
-- หลักการ: ผู้ใช้ "อ่าน" ผ่าน RLS และ "เขียน" ได้ผ่านฟังก์ชัน RPC ที่ตรวจสิทธิ์เท่านั้น

create function app.my_role() returns public.user_role
language sql stable security definer set search_path = public, app, pg_temp as
$$ select role from public.profiles where id = auth.uid() and is_active $$;

create function app.is_member()  returns boolean language sql stable as $$ select app.my_role() is not null $$;
create function app.is_manager() returns boolean language sql stable as $$ select coalesce(app.my_role() in ('owner', 'manager'), false) $$;
create function app.is_owner()   returns boolean language sql stable as $$ select coalesce(app.my_role() = 'owner', false) $$;

create function app.can_edit_catalog() returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((select role = 'owner' or (role = 'manager' and can_edit_catalog)
                   from public.profiles where id = auth.uid() and is_active), false)
$$;

create function app.sees_all_pages() returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select coalesce((select role <> 'staff' or page_access = 'all'
                   from public.profiles where id = auth.uid() and is_active), false)
$$;

create function app.can_see_page(p_page uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.sees_all_pages() or (app.is_member() and (
    exists (select 1 from public.pages where id = p_page and default_assignee_id = auth.uid())
    or exists (select 1 from public.broadcast_tasks where page_id = p_page and task_date = app.today() and assignee_id = auth.uid())
    or exists (select 1 from public.broadcast_history where page_id = p_page and status = 'in_progress' and broadcaster_id = auth.uid())
    or exists (select 1 from public.broadcast_schedule_pages sp join public.broadcast_schedules s on s.id = sp.schedule_id
               where sp.page_id = p_page and s.status = 'planned' and s.work_date >= app.today() and s.assignee_id = auth.uid())))
$$;

create function app.can_see_schedule(p_schedule uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.sees_all_pages()
    or (app.is_member() and (exists (select 1 from public.broadcast_schedules where id = p_schedule and assignee_id = auth.uid())
    or exists (select 1 from public.broadcast_schedule_pages sp where sp.schedule_id = p_schedule and app.can_see_page(sp.page_id))))
$$;

create function app.can_see_history(p_history uuid) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select app.is_manager() or (app.is_member() and exists
    (select 1 from public.broadcast_history where id = p_history and broadcaster_id = auth.uid()))
$$;

create function app.can_see_file(p_path text) returns boolean
language sql stable security definer set search_path = public, app, pg_temp as $$
  select exists (select 1 from public.broadcast_attachments a where a.storage_path = p_path
    and (case when a.history_id is not null then app.can_see_history(a.history_id) else app.can_see_schedule(a.schedule_id) end))
$$;

-- ───────────── Audit ─────────────
create function app.log(p_action text, p_entity text, p_id text, p_label text,
                        p_old jsonb default null, p_new jsonb default null, p_reason text default null) returns void
language sql security definer set search_path = public, app, pg_temp as $$
  insert into public.audit_logs (actor_id, actor_name, action, entity_type, entity_id, entity_label, old_data, new_data, reason, created_at)
  select p.id, coalesce(p.full_name, 'ระบบ'), p_action, p_entity, p_id, p_label, p_old, p_new, p_reason, app.now()
  from (select 1) x left join public.profiles p on p.id = auth.uid()
$$;

create function app.audit_row() returns trigger
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) else '{}' end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) else '{}' end;
  r jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  skip text[] := array['updated_at','created_at','last_broadcast_at','page_url_norm','ui_prefs','is_demo','synced_at','updated_by'];
  d_old jsonb; d_new jsonb; act text; ent text := tg_argv[0];
begin
  if tg_op = 'INSERT' and current_setting('app.bulk', true) = '1' then return new; end if; -- นำเข้า Excel ลงสรุปบรรทัดเดียว
  select jsonb_object_agg(k, o -> k), jsonb_object_agg(k, n -> k) into d_old, d_new
  from (select jsonb_object_keys(o || n) k) s
  where not k = any (skip) and (o -> k) is distinct from (n -> k) and coalesce(o -> k, 'null') is distinct from coalesce(n -> k, 'null');
  if d_new is null and d_old is null then return coalesce(new, old); end if;
  act := ent || case tg_op when 'INSERT' then '.create' when 'DELETE' then '.delete' else '.update' end;
  if tg_op = 'UPDATE' then
    if ent = 'profile' and d_new ?| array['role','is_active','can_edit_catalog','page_access'] then act := 'profile.permission';
    elsif ent in ('page', 'product') and d_new ? 'is_active' then act := ent || case when (n ->> 'is_active')::boolean then '.resume' else '.pause' end;
    end if;
  end if;
  perform app.log(act, ent, coalesce(r ->> 'id', r ->> 'key'), coalesce(r ->> 'sku', r ->> 'full_name', r ->> 'name', r ->> 'key'),
    case when tg_op <> 'INSERT' then d_old end, case when tg_op <> 'DELETE' then d_new end);
  return coalesce(new, old);
end $$;

create trigger audit after insert or update or delete on public.products   for each row execute function app.audit_row('product');
create trigger audit after insert or update or delete on public.pages      for each row execute function app.audit_row('page');
create trigger audit after insert or update or delete on public.categories for each row execute function app.audit_row('category');
create trigger audit after insert or update or delete on public.profiles   for each row execute function app.audit_row('profile');
create trigger audit after insert or update or delete on public.settings   for each row execute function app.audit_row('settings');

create function app.touch() returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
do $$ declare t text; begin
  foreach t in array array['profiles','categories','products','pages','broadcast_schedules','broadcast_tasks','broadcast_history','settings'] loop
    execute format('create trigger touch before update on public.%I for each row execute function app.touch()', t);
  end loop;
end $$;

-- ───────────── RLS ─────────────
do $$ declare t text; begin
  foreach t in array array['profiles','categories','products','pages','page_products','broadcast_schedules','broadcast_schedule_pages',
    'broadcast_schedule_products','broadcast_tasks','broadcast_history','broadcast_history_products','broadcast_attachments',
    'audit_logs','notifications','settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;

-- พนักงานที่ถูกระงับ/ไม่มีโปรไฟล์ = มองไม่เห็นอะไรเลย (ยกเว้นแถวของตัวเอง เพื่อให้หน้าเว็บบอกเหตุผลได้)
create policy read_profiles   on public.profiles   for select to authenticated using (id = auth.uid() or (select app.is_member()));
create policy read_categories on public.categories for select to authenticated using ((select app.is_member()));
create policy read_settings   on public.settings   for select to authenticated using ((select app.is_member()));
create policy read_pages      on public.pages      for select to authenticated using ((select app.sees_all_pages()) or app.can_see_page(id));
create policy read_links      on public.page_products for select to authenticated using ((select app.sees_all_pages()) or app.can_see_page(page_id));
create policy read_products   on public.products   for select to authenticated using ((select app.sees_all_pages())
  or exists (select 1 from public.page_products pp where pp.product_id = products.id));
create policy read_tasks      on public.broadcast_tasks for select to authenticated using ((select app.sees_all_pages()) or app.can_see_page(page_id));
create policy read_history    on public.broadcast_history for select to authenticated using ((select app.is_manager()) or (broadcaster_id = auth.uid() and (select app.is_member())));
create policy read_history_products on public.broadcast_history_products for select to authenticated using ((select app.is_manager()) or app.can_see_history(history_id));
create policy read_schedules  on public.broadcast_schedules for select to authenticated using ((select app.sees_all_pages()) or app.can_see_schedule(id));
create policy read_schedule_pages on public.broadcast_schedule_pages for select to authenticated using ((select app.sees_all_pages()) or app.can_see_schedule(schedule_id));
create policy read_schedule_products on public.broadcast_schedule_products for select to authenticated using ((select app.sees_all_pages()) or app.can_see_schedule(schedule_id));
create policy read_attachments on public.broadcast_attachments for select to authenticated using (
  case when history_id is not null then app.can_see_history(history_id) else app.can_see_schedule(schedule_id) end);
create policy read_audit      on public.audit_logs for select to authenticated using ((select app.is_manager()));
create policy read_notifications on public.notifications for select to authenticated using (user_id = auth.uid() and (select app.is_member()));

-- ───────────── Storage (Private ทั้งหมด เปิดด้วย Signed URL) ─────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('broadcast-images', 'broadcast-images', false, 5242880, array['image/png','image/jpeg','image/webp','image/gif']),
  ('company-assets',   'company-assets',   false, 2097152, array['image/png','image/jpeg','image/webp'])
on conflict (id) do nothing;

-- ไฟล์อยู่ใต้โฟลเดอร์ <user id>/... ของผู้อัปโหลดเสมอ
create policy bm_upload on storage.objects for insert to authenticated with check (
  bucket_id in ('broadcast-images', 'company-assets') and (select app.is_member()) and (storage.foldername(name))[1] = auth.uid()::text);
create policy bm_read_assets on storage.objects for select to authenticated using (bucket_id = 'company-assets' and (select app.is_member()));
create policy bm_read_images on storage.objects for select to authenticated using (
  bucket_id = 'broadcast-images' and (select app.is_member())
  and ((storage.foldername(name))[1] = auth.uid()::text or app.can_see_file(name)));

-- ───────────── Realtime ─────────────
alter publication supabase_realtime add table public.broadcast_tasks, public.broadcast_history, public.notifications,
  public.pages, public.page_products, public.products, public.broadcast_schedules, public.settings, public.categories;

-- ═════ 20261223000300_functions.sql ═════
-- Broadcast Manager : ฟังก์ชันทำงาน (RPC) ทุกตัวตรวจสิทธิ์ฝั่งฐานข้อมูลเอง

create function app.need(ok boolean, msg text) returns void language plpgsql immutable as $$
begin if ok is not true then raise exception '%', msg using errcode = 'P0001'; end if; end $$;

create function app.setting(k text) returns jsonb language sql stable security definer set search_path = public, app, pg_temp as
$$ select value from public.settings where key = k $$;

create function app.name_of(p uuid) returns text language sql stable security definer set search_path = public, app, pg_temp as
$$ select full_name from public.profiles where id = p $$;

create function app.notify(p_user uuid, p_kind text, p_title text, p_body text, p_link text, p_dedupe text default null) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_user is null or coalesce((app.setting('notifications') ->> p_kind)::boolean, true) = false then return; end if;
  insert into public.notifications (user_id, type, title, body, link, dedupe_key, created_at)
  select id, p_kind, p_title, p_body, p_link, p_dedupe, app.now() from public.profiles where id = p_user and is_active
  on conflict (user_id, dedupe_key) do nothing;
end $$;

create function app.effective_assignee(p_page uuid, p_date date) returns uuid
language sql stable security definer set search_path = public, app, pg_temp as $$
  select case when t.assignee_set then t.assignee_id else coalesce(
    (select s.assignee_id from public.broadcast_schedule_pages sp join public.broadcast_schedules s on s.id = sp.schedule_id
     where sp.page_id = p.id and s.work_date = p_date and s.status = 'planned' and s.assignee_id is not null
     order by s.scheduled_at limit 1), p.default_assignee_id) end
  from public.pages p left join public.broadcast_tasks t on t.page_id = p.id and t.task_date = p_date where p.id = p_page
$$;

create function app.ensure_task(p_page uuid, p_date date) returns public.broadcast_tasks
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare t public.broadcast_tasks;
begin
  insert into public.broadcast_tasks (page_id, task_date, updated_by) values (p_page, p_date, auth.uid()) on conflict (page_id, task_date) do nothing;
  select * into t from public.broadcast_tasks where page_id = p_page and task_date = p_date for update;
  return t;
end $$;

-- คำนวณสถานะงาน + เวลาบรอดล่าสุดจากประวัติจริง
create function app.recompute(p_task uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_page uuid; v_status public.history_status; v_note text;
begin
  select page_id into v_page from public.broadcast_tasks where id = p_task;
  select status, note into v_status, v_note from public.broadcast_history where task_id = p_task and status <> 'cancelled'
    order by (status = 'in_progress') desc, round_no desc limit 1;
  update public.broadcast_tasks set status = coalesce(v_status::text, 'pending')::public.task_status,
    problem_reason = case when v_status = 'problem' then coalesce(problem_reason, v_note) end, updated_by = auth.uid() where id = p_task;
  update public.pages set last_broadcast_at = (select max(finished_at) from public.broadcast_history where page_id = v_page and status = 'done')
    where id = v_page;
end $$;

-- ───────────── กระดานวันนี้ ─────────────
create function app.board(p_ids uuid[] default null)
returns table (page_id uuid, page_name text, fb_page_id text, page_url text, inbox_url text, products jsonb, category_ids uuid[],
  assignee_id uuid, status public.task_status, count_today integer, last_broadcast_at timestamptz, days_since integer,
  note text, problem_reason text, active jsonb, plans jsonb, created_at timestamptz)
language sql stable security definer set search_path = public, app, pg_temp as $$
  with d as (select app.today() d, app.sees_all_pages() see_all, auth.uid() me),
  pr as (select pp.page_id, jsonb_agg(jsonb_build_object('id', x.id, 'sku', x.sku, 'name', x.name, 'cat', x.category_id) order by x.sku) js,
                array_agg(distinct x.category_id) filter (where x.category_id is not null) cats
         from public.page_products pp join public.products x on x.id = pp.product_id and x.is_active
         where p_ids is null or pp.page_id = any (p_ids) group by pp.page_id),
  h as (select hh.page_id, count(*)::int n from public.broadcast_history hh, d
        where hh.work_date = d.d and hh.status = 'done' and (p_ids is null or hh.page_id = any (p_ids)) group by hh.page_id),
  ac as (select a.page_id, a.broadcaster_id, jsonb_build_object('id', a.id, 'by', a.broadcaster_id, 'name', a.broadcaster_name,
           'started_at', a.started_at, 'work_date', a.work_date, 'schedule_id', a.schedule_id,
           'skus', (select coalesce(jsonb_agg(hp.sku order by hp.sku), '[]') from public.broadcast_history_products hp where hp.history_id = a.id)) js
         from public.broadcast_history a where a.status = 'in_progress' and (p_ids is null or a.page_id = any (p_ids))),
  pl as (select sp.page_id, (array_agg(s.assignee_id order by s.scheduled_at) filter (where s.assignee_id is not null))[1] assignee_id,
           jsonb_agg(jsonb_build_object('id', s.id, 'at', s.scheduled_at, 'type', s.broadcast_type, 'promotion', s.promotion, 'message', s.message,
             'product_ids', (select coalesce(jsonb_agg(z.product_id), '[]') from public.broadcast_schedule_products z where z.schedule_id = s.id),
             'done', exists (select 1 from public.broadcast_history q where q.schedule_id = s.id and q.page_id = sp.page_id and q.status = 'done'))
             order by s.scheduled_at) js
         from public.broadcast_schedules s join d on s.work_date = d.d join public.broadcast_schedule_pages sp on sp.schedule_id = s.id
         where s.status = 'planned' and (p_ids is null or sp.page_id = any (p_ids)) group by sp.page_id),
  b as (select p.*, case when t.assignee_set then t.assignee_id else coalesce(pl.assignee_id, p.default_assignee_id) end eff,
          t.status t_status, t.note t_note, t.problem_reason, pr.js products, pr.cats, h.n, ac.js active, ac.broadcaster_id, pl.js plans
        from public.pages p cross join d
        left join public.broadcast_tasks t on t.page_id = p.id and t.task_date = d.d
        left join pr on pr.page_id = p.id left join h on h.page_id = p.id left join ac on ac.page_id = p.id left join pl on pl.page_id = p.id
        where (p.is_active or ac.page_id is not null) and (p_ids is null or p.id = any (p_ids)))
  select b.id, b.name, b.fb_page_id, b.page_url,
    coalesce(b.inbox_url, 'https://business.facebook.com/latest/inbox/all?asset_id=' || b.fb_page_id),
    coalesce(b.products, '[]'), coalesce(b.cats, case when b.products is null and b.category_id is not null then array[b.category_id] end, '{}'),
    b.eff, case when b.active is not null then 'in_progress'::public.task_status else coalesce(b.t_status, 'pending') end,
    coalesce(b.n, 0), b.last_broadcast_at, d.d - app.bkk_date(b.last_broadcast_at), coalesce(b.t_note, b.note), b.problem_reason,
    b.active, coalesce(b.plans, '[]'), b.created_at
  from b cross join d
  where app.is_member() and (d.see_all or b.eff = d.me or b.broadcaster_id = d.me)
$$;

create function public.get_board(p_ids uuid[] default null) returns jsonb
language sql stable security definer set search_path = public, app, pg_temp as $$
  select jsonb_build_object('date', app.today(), 'now', app.now(),
    'rows', coalesce((select jsonb_agg(to_jsonb(b) order by b.page_name) from app.board(p_ids) b), '[]'))
$$;

-- ───────────── รับงาน / ปิดงาน (Atomic) ─────────────
create function public.start_broadcast(p_page_id uuid, p_product_ids uuid[] default '{}', p_schedule_id uuid default null) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare pg public.pages; act public.broadcast_history; t public.broadcast_tasks; s public.broadcast_schedules; hid uuid; n int; ass uuid;
begin
  perform app.need(app.is_member(), 'บัญชีนี้ไม่มีสิทธิ์ใช้งาน');
  perform app.need(app.can_see_page(p_page_id), 'เพจนี้ไม่ได้อยู่ในความรับผิดชอบของคุณ');
  select * into pg from public.pages where id = p_page_id for update;             -- ล็อกแถว: คนกดพร้อมกันจะเข้าคิวตรงนี้
  perform app.need(pg.id is not null, 'ไม่พบเพจนี้ในระบบ');
  select * into act from public.broadcast_history where page_id = p_page_id and status = 'in_progress';
  if act.id is not null then
    raise exception '% กำลังบรอดเพจนี้อยู่ (เริ่ม % น.) รับงานซ้ำไม่ได้', act.broadcaster_name, to_char(act.started_at at time zone 'Asia/Bangkok', 'HH24:MI');
  end if;
  perform app.need(pg.is_active, 'เพจนี้ถูกพักใช้งานอยู่');
  p_product_ids := coalesce(p_product_ids, '{}');
  select count(*) into n from public.page_products pp join public.products x on x.id = pp.product_id and x.is_active where pp.page_id = p_page_id;
  perform app.need(n = 0 or cardinality(p_product_ids) > 0, 'เลือก SKU ที่จะบรอดก่อน');
  perform app.need(not exists (select 1 from unnest(p_product_ids) u where not exists
    (select 1 from public.page_products where page_id = p_page_id and product_id = u)), 'มี SKU ที่ไม่ได้ผูกกับเพจนี้');
  if p_schedule_id is not null then
    select x.* into s from public.broadcast_schedules x join public.broadcast_schedule_pages sp on sp.schedule_id = x.id and sp.page_id = p_page_id
      where x.id = p_schedule_id and x.status = 'planned';
    perform app.need(s.id is not null, 'ไม่พบแผนบรอดนี้ หรือแผนถูกยกเลิกแล้ว');
  end if;
  t := app.ensure_task(p_page_id, app.today());
  ass := app.effective_assignee(p_page_id, t.task_date);
  select coalesce(max(round_no), 0) + 1 into n from public.broadcast_history where page_id = p_page_id and work_date = t.task_date;
  insert into public.broadcast_history (task_id, page_id, schedule_id, work_date, round_no, assignee_id, broadcaster_id, page_name, assignee_name,
    broadcaster_name, started_at, broadcast_type, promotion, message, category_ids, category_names)
  select t.id, p_page_id, s.id, t.task_date, n, ass, auth.uid(), pg.name, app.name_of(ass), app.name_of(auth.uid()), app.now(),
    s.broadcast_type, s.promotion, s.message, coalesce(array_agg(c.id), '{}'), coalesce(string_agg(c.name, ', ' order by c.sort_order), '')
  from public.categories c where c.id in (select category_id from public.products where id = any (p_product_ids))
    or (cardinality(p_product_ids) = 0 and c.id = pg.category_id)
  returning id into hid;
  insert into public.broadcast_history_products (history_id, product_id, sku, product_name)
    select hid, id, sku, name from public.products where id = any (p_product_ids);
  insert into public.broadcast_attachments (history_id, storage_path, file_name, mime_type, size_bytes, uploaded_by)
    select hid, storage_path, file_name, mime_type, size_bytes, uploaded_by from public.broadcast_attachments where schedule_id = s.id;
  update public.broadcast_tasks set status = 'in_progress', problem_reason = null, updated_by = auth.uid() where id = t.id;
  perform app.log('broadcast.start', 'broadcast', hid::text, pg.name, null,
    jsonb_build_object('round', n, 'sku', (select jsonb_agg(sku order by sku) from public.broadcast_history_products where history_id = hid)));
  return jsonb_build_object('history_id', hid, 'round_no', n);
exception when unique_violation then
  raise exception 'มีคนกดรับเพจนี้ไปก่อนแล้ว';
end $$;

create function app.close_history(p_id uuid, p_status public.history_status, p_note text, p_log text default null) returns public.broadcast_history
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare h public.broadcast_history;
begin
  -- ล็อกเพจก่อนประวัติเสมอ (ลำดับเดียวกับ start) กัน deadlock
  perform 1 from public.pages where id = (select page_id from public.broadcast_history where id = p_id) for update;
  select * into h from public.broadcast_history where id = p_id for update;
  perform app.need(h.id is not null, 'ไม่พบรายการบรอดนี้');
  perform app.need(app.is_member() and (h.broadcaster_id = auth.uid() or app.is_manager()), 'งานนี้เป็นของ ' || h.broadcaster_name || ' คุณปิดแทนไม่ได้');
  if h.status <> 'in_progress' then return h; end if;                              -- กดซ้ำไม่เกิดอะไรขึ้น
  update public.broadcast_history set status = p_status, finished_at = app.now(), note = coalesce(p_note, note) where id = p_id returning * into h;
  if p_status = 'problem' then update public.broadcast_tasks set problem_reason = p_note where id = h.task_id; end if;
  perform app.recompute(h.task_id);
  if p_log is not null then                                                        -- อยู่หลังล็อกแถว จึงลงครั้งเดียวแม้กดรัว
    perform app.log(p_log, 'broadcast', h.id::text, h.page_name, '{"status":"in_progress"}',
      jsonb_build_object('status', p_status, 'round', h.round_no, 'work_date', h.work_date));
  end if;
  return h;
end $$;

create function public.finish_broadcast(p_history_id uuid) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare h public.broadcast_history;
begin
  h := app.close_history(p_history_id, 'done', null, 'broadcast.done');
  perform app.need(h.status = 'done', 'งานนี้ถูกปิดไปแล้วด้วยสถานะอื่น');
  return jsonb_build_object('history_id', h.id, 'work_date', h.work_date);
end $$;

create function public.cancel_broadcast(p_history_id uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare h public.broadcast_history;
begin
  h := app.close_history(p_history_id, 'cancelled', null, 'broadcast.cancel');
  perform app.need(h.status = 'cancelled', 'งานนี้ถูกปิดไปแล้ว ยกเลิกไม่ได้');
end $$;

create function public.report_problem(p_page_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare h public.broadcast_history; t public.broadcast_tasks; r record; v_name text; v_old public.task_status;
begin
  p_reason := app.clean_text(p_reason);
  perform app.need(app.is_member() and app.can_see_page(p_page_id), 'คุณไม่มีสิทธิ์กับเพจนี้');
  perform app.need(p_reason is not null, 'ระบุปัญหาที่พบก่อน');
  select name into v_name from public.pages where id = p_page_id for update;
  select * into h from public.broadcast_history where page_id = p_page_id and status = 'in_progress';
  if h.id is not null then
    v_old := 'in_progress';
    perform app.close_history(h.id, 'problem', p_reason);
  else
    t := app.ensure_task(p_page_id, app.today()); v_old := t.status;
    update public.broadcast_tasks set status = 'problem', problem_reason = p_reason, updated_by = auth.uid() where id = t.id;
  end if;
  perform app.log('broadcast.problem', 'page', p_page_id::text, v_name, jsonb_build_object('status', v_old), '{"status":"problem"}', p_reason);
  for r in select id from public.profiles where role in ('owner', 'manager') and id <> auth.uid()
           union select app.effective_assignee(p_page_id, app.today()) loop
    if r.id is distinct from auth.uid() then
      perform app.notify(r.id, 'problem', 'พบปัญหาในเพจ ' || v_name, p_reason, '/today?page=' || p_page_id);
    end if;
  end loop;
end $$;

-- งดบรอด / คืนสถานะ (ไม่แตะประวัติ)
create function public.set_task_status(p_page_ids uuid[], p_status public.task_status) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare p record; t public.broadcast_tasks; n int := 0; v_new public.task_status;
begin
  perform app.need(p_status in ('skipped', 'pending'), 'เปลี่ยนสถานะนี้โดยตรงไม่ได้');
  for p in select id, name from public.pages where id = any (p_page_ids) order by id for update loop
    perform app.need(app.is_member() and app.can_see_page(p.id), 'คุณไม่มีสิทธิ์กับเพจ ' || p.name);
    t := app.ensure_task(p.id, app.today());
    continue when t.status = 'in_progress' or exists (select 1 from public.broadcast_history where page_id = p.id and status = 'in_progress');
    if p_status = 'pending' then perform app.recompute(t.id);                       -- คืนสถานะตามประวัติจริงของวันนี้
    else update public.broadcast_tasks set status = p_status, problem_reason = null, updated_by = auth.uid() where id = t.id; end if;
    select status into v_new from public.broadcast_tasks where id = t.id;
    if v_new <> t.status then
      n := n + 1;
      perform app.log('status.change', 'page', p.id::text, p.name, jsonb_build_object('status', t.status), jsonb_build_object('status', v_new));
    end if;
  end loop;
  return n;
end $$;

create function public.set_task_note(p_page_id uuid, p_note text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare t public.broadcast_tasks;
begin
  perform app.need(app.is_member() and app.can_see_page(p_page_id), 'คุณไม่มีสิทธิ์กับเพจนี้');
  t := app.ensure_task(p_page_id, app.today());
  update public.broadcast_tasks set note = left(btrim(coalesce(p_note, '')), 500), updated_by = auth.uid() where id = t.id;
end $$;

create function public.unlock_broadcast(p_page_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare h public.broadcast_history;
begin
  perform app.need(app.is_manager(), 'เฉพาะหัวหน้าหรือเจ้าของระบบที่ปลดล็อกงานได้');
  p_reason := app.clean_text(p_reason);
  perform app.need(p_reason is not null, 'ระบุเหตุผลที่ปลดล็อก');
  select * into h from public.broadcast_history where page_id = p_page_id and status = 'in_progress';
  perform app.need(h.id is not null, 'เพจนี้ไม่มีงานที่ค้างอยู่');
  perform app.close_history(h.id, 'cancelled', 'ปลดล็อกโดยหัวหน้า: ' || p_reason);
  perform app.log('broadcast.unlock', 'broadcast', h.id::text, h.page_name,
    jsonb_build_object('status', 'in_progress', 'broadcaster', h.broadcaster_name), '{"status":"cancelled"}', p_reason);
  if h.broadcaster_id <> auth.uid() then
    perform app.notify(h.broadcaster_id, 'reassigned', 'งานบรอดถูกปลดล็อก: ' || h.page_name, p_reason, '/today?page=' || p_page_id);
  end if;
end $$;

-- p_scope: 'today' เฉพาะวันนี้ | 'default' ผู้รับผิดชอบประจำ (มีผลวันนี้ด้วย)
create function public.assign_pages(p_page_ids uuid[], p_assignee uuid, p_scope text default 'today', p_reason text default null) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare p record; t public.broadcast_tasks; v_old uuid; n int := 0; v_first text; v_names text; k record; losers jsonb := '{}';
begin
  perform app.need(app.is_manager(), 'เฉพาะหัวหน้าหรือเจ้าของระบบที่มอบหมายงานได้');
  perform app.need(p_scope in ('today', 'default'), 'รูปแบบการมอบหมายไม่ถูกต้อง');
  perform app.need(p_assignee is null or exists (select 1 from public.profiles where id = p_assignee and is_active), 'พนักงานคนนี้ถูกระงับบัญชีอยู่');
  p_reason := app.clean_text(p_reason);
  select string_agg(page_name, ', ') into v_names from (select page_name from public.broadcast_history
    where status = 'in_progress' and page_id = any (p_page_ids) and broadcaster_id is distinct from p_assignee limit 3) z;
  perform app.need(v_names is null or p_reason is not null, 'มีเพจที่กำลังบรอดอยู่ (' || v_names || ') ต้องระบุเหตุผลก่อนเปลี่ยนผู้รับผิดชอบ');
  for p in select id, name, default_assignee_id from public.pages where id = any (p_page_ids) order by id for update loop
    v_old := app.effective_assignee(p.id, app.today());
    if p_scope = 'default' then
      update public.pages set default_assignee_id = p_assignee where id = p.id and default_assignee_id is distinct from p_assignee;
    end if;
    continue when v_old is not distinct from p_assignee;
    t := app.ensure_task(p.id, app.today());
    update public.broadcast_tasks set assignee_set = true, assignee_id = p_assignee, updated_by = auth.uid() where id = t.id;
    perform app.log('assign', 'page', p.id::text, p.name, jsonb_build_object('assignee', app.name_of(v_old)),
      jsonb_build_object('assignee', app.name_of(p_assignee), 'scope', p_scope), p_reason);
    n := n + 1; v_first := coalesce(v_first, p.name);
    if v_old is not null then losers := losers || jsonb_build_object(v_old::text, coalesce((losers ->> v_old::text)::int, 0) + 1); end if;
  end loop;
  if n > 0 and p_assignee is distinct from auth.uid() then
    perform app.notify(p_assignee, 'assigned', 'ได้รับมอบหมายงานใหม่ ' || n || ' เพจ', v_first || case when n > 1 then ' และอีก ' || (n - 1) || ' เพจ' else '' end, '/today?mine=1');
  end if;
  for k in select key, value from jsonb_each_text(losers) loop
    if k.key::uuid <> auth.uid() then
      perform app.notify(k.key::uuid, 'reassigned', 'เปลี่ยนผู้รับผิดชอบ ' || k.value || ' เพจ',
        case when p_assignee is null then 'ยกเลิกการมอบหมาย' else 'โอนให้ ' || app.name_of(p_assignee) end || coalesce(' — ' || p_reason, ''), '/today');
    end if;
  end loop;
  return n;
end $$;

-- ───────────── ประวัติ ─────────────
create function app.save_files(p_history uuid, p_schedule uuid, p_files jsonb) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  if p_files is null then return; end if;
  -- แนบได้เฉพาะไฟล์ที่ตัวเองอัปโหลด หรือไฟล์ที่ตัวเองมองเห็นอยู่แล้ว (นำรูปเดิมมาใช้ซ้ำ)
  perform app.need(not exists (select 1 from jsonb_array_elements(p_files) f
    where split_part(f ->> 'path', '/', 1) <> auth.uid()::text and not app.can_see_file(f ->> 'path')), 'คุณไม่มีสิทธิ์ใช้ไฟล์แนบนี้');
  delete from public.broadcast_attachments a where (a.history_id = p_history or a.schedule_id = p_schedule)
    and not exists (select 1 from jsonb_array_elements(p_files) f where f ->> 'path' = a.storage_path);
  insert into public.broadcast_attachments (history_id, schedule_id, storage_path, file_name, mime_type, size_bytes, uploaded_by)
  select p_history, p_schedule, f ->> 'path', f ->> 'name', f ->> 'mime', coalesce((f ->> 'size')::int, 0), auth.uid()
  from jsonb_array_elements(p_files) f
  where not exists (select 1 from public.broadcast_attachments a where a.storage_path = f ->> 'path' and (a.history_id = p_history or a.schedule_id = p_schedule));
end $$;

create function public.update_history(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare h public.broadcast_history; n public.broadcast_history; o jsonb; d jsonb; v_status public.history_status; f0 int; f1 int;
begin
  perform app.need(app.can_see_history(p_id), 'คุณแก้ไขประวัติรายการนี้ไม่ได้');
  perform 1 from public.pages where id = (select page_id from public.broadcast_history where id = p_id) for update;
  select * into h from public.broadcast_history where id = p_id for update;
  v_status := coalesce((p ->> 'status')::public.history_status, h.status);
  if v_status <> h.status then
    perform app.need(app.is_manager(), 'เฉพาะหัวหน้าหรือเจ้าของระบบที่แก้สถานะย้อนหลังได้');
    perform app.need(h.status <> 'in_progress' and v_status <> 'in_progress', 'งานที่กำลังบรอดให้ปิดงานจากหน้าบรอดแคสต์วันนี้');
  end if;
  select count(*) into f0 from public.broadcast_attachments where history_id = p_id;
  update public.broadcast_history set status = v_status,
    broadcast_type = case when p ? 'broadcast_type' then app.clean_text(p ->> 'broadcast_type') else broadcast_type end,
    promotion  = case when p ? 'promotion'  then app.clean_text(p ->> 'promotion') else promotion end,
    message    = case when p ? 'message'    then nullif(btrim(p ->> 'message'), '') else message end,
    note       = case when p ? 'note'       then nullif(btrim(p ->> 'note'), '') else note end,
    recipients = case when p ? 'recipients' then nullif(p ->> 'recipients', '')::int else recipients end,
    replies    = case when p ? 'replies'    then nullif(p ->> 'replies', '')::int else replies end,
    orders     = case when p ? 'orders'     then nullif(p ->> 'orders', '')::int else orders end,
    sales      = case when p ? 'sales'      then nullif(p ->> 'sales', '')::numeric else sales end
  where id = p_id returning * into n;
  perform app.save_files(p_id, null, p -> 'files');
  select count(*) into f1 from public.broadcast_attachments where history_id = p_id;
  if v_status <> h.status then perform app.recompute(h.task_id); end if;
  select jsonb_object_agg(k, to_jsonb(h) -> k), jsonb_object_agg(k, to_jsonb(n) -> k) into o, d
    from jsonb_object_keys(to_jsonb(n)) k where k <> 'updated_at' and to_jsonb(h) -> k is distinct from to_jsonb(n) -> k;
  if f0 <> f1 then o := coalesce(o, '{}') || jsonb_build_object('files', f0); d := coalesce(d, '{}') || jsonb_build_object('files', f1); end if;
  if d is not null then perform app.log('history.edit', 'broadcast', p_id::text, h.page_name, o, d); end if;
end $$;

create function public.search_history(f jsonb default '{}', p_limit integer default 50, p_offset integer default 0) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare me uuid := auth.uid(); mgr boolean := app.is_manager(); r jsonb;
  v_from date := (f ->> 'from')::date; v_to date := (f ->> 'to')::date; v_staff uuid := (f ->> 'staff')::uuid; v_cat uuid := (f ->> 'category')::uuid;
  v_status public.history_status := (f ->> 'status')::public.history_status; v_page uuid := (f ->> 'page_id')::uuid; v_id uuid := (f ->> 'id')::uuid;
  v_type text := f ->> 'type'; v_name text := '%' || replace(replace(f ->> 'page', '%', '\%'), '_', '\_') || '%';
  v_prod text := '%' || replace(replace(f ->> 'product', '%', '\%'), '_', '\_') || '%';
  v_skus text[] := (select array_agg(upper(x)) from regexp_split_to_table(btrim(coalesce(f ->> 'sku', '')), '[\s,;]+') x where x <> '');
begin
  perform app.need(app.is_member(), 'บัญชีนี้ไม่มีสิทธิ์ใช้งาน');
  with m as materialized (
    select h.id, h.work_date, h.started_at, h.status, h.orders, h.sales from public.broadcast_history h
    where (mgr or h.broadcaster_id = me) and (v_from is null or h.work_date >= v_from) and (v_to is null or h.work_date <= v_to)
      and (v_id is null or h.id = v_id) and (v_page is null or h.page_id = v_page)
      and (v_staff is null or h.broadcaster_id = v_staff or h.assignee_id = v_staff)
      and (v_cat is null or v_cat = any (h.category_ids)) and (v_status is null or h.status = v_status) and (v_type is null or h.broadcast_type = v_type)
      and (v_name is null or h.page_name ilike v_name)
      and ((v_skus is null and v_prod is null) or exists (select 1 from public.broadcast_history_products hp where hp.history_id = h.id
        and (v_skus is null or exists (select 1 from unnest(v_skus) q where upper(hp.sku) like q || '%')) and (v_prod is null or hp.product_name ilike v_prod)))),
  pg as (select id from m order by work_date desc, started_at desc, id limit least(p_limit, 1000) offset p_offset)
  select jsonb_build_object('total', (select count(*) from m), 'done', (select count(*) from m where status = 'done'),
    'problem', (select count(*) from m where status = 'problem'), 'in_progress', (select count(*) from m where status = 'in_progress'),
    'cancelled', (select count(*) from m where status = 'cancelled'), 'orders', (select sum(orders) from m), 'sales', (select sum(sales) from m),
    'rows', coalesce((select jsonb_agg(to_jsonb(h) || jsonb_build_object(
        'products', (select coalesce(jsonb_agg(jsonb_build_object('sku', sku, 'name', product_name) order by sku), '[]') from public.broadcast_history_products where history_id = h.id),
        'files', (select coalesce(jsonb_agg(jsonb_build_object('path', storage_path, 'name', file_name, 'mime', mime_type, 'size', size_bytes) order by created_at), '[]')
                  from public.broadcast_attachments where history_id = h.id)) order by h.work_date desc, h.started_at desc, h.id)
      from public.broadcast_history h where h.id in (select id from pg)), '[]')) into r;
  return r;
end $$;

-- ───────────── สินค้าและเพจ ─────────────
create function public.get_catalog() returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.need(app.is_manager(), 'เฉพาะหัวหน้าหรือเจ้าของระบบที่เปิดหน้านี้ได้');
  return jsonb_build_object('can_edit', app.can_edit_catalog(),
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'sku', x.sku, 'name', x.name, 'category_id', x.category_id, 'is_active', x.is_active,
        'note', x.note, 'page_ids', coalesce(l.ids, '[]')) order by x.sku)
      from public.products x left join (select product_id, jsonb_agg(page_id) ids from public.page_products group by product_id) l on l.product_id = x.id), '[]'),
    'pages', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'fb_page_id', p.fb_page_id, 'page_url', p.page_url, 'inbox_url', p.inbox_url,
        'category_id', p.category_id, 'default_assignee_id', p.default_assignee_id, 'is_active', p.is_active, 'note', p.note,
        'last_broadcast_at', p.last_broadcast_at, 'days_since', app.today() - app.bkk_date(p.last_broadcast_at), 'product_ids', coalesce(l.ids, '[]')) order by p.name)
      from public.pages p left join (select page_id, jsonb_agg(product_id) ids from public.page_products group by page_id) l on l.page_id = p.id), '[]'));
end $$;

create function app.set_links(p_page uuid, p_product uuid, p_ids uuid[]) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare o jsonb; n jsonb; lbl text;
begin
  if p_page is not null then
    select coalesce(jsonb_agg(x.sku order by x.sku), '[]') into o from public.page_products pp join public.products x on x.id = pp.product_id where pp.page_id = p_page;
    delete from public.page_products where page_id = p_page and not product_id = any (p_ids);
    insert into public.page_products (page_id, product_id) select p_page, u from unnest(p_ids) u on conflict do nothing;
    select coalesce(jsonb_agg(x.sku order by x.sku), '[]') into n from public.page_products pp join public.products x on x.id = pp.product_id where pp.page_id = p_page;
    select name into lbl from public.pages where id = p_page;
  else
    select coalesce(jsonb_agg(x.name order by x.name), '[]') into o from public.page_products pp join public.pages x on x.id = pp.page_id where pp.product_id = p_product;
    delete from public.page_products where product_id = p_product and not page_id = any (p_ids);
    insert into public.page_products (page_id, product_id) select u, p_product from unnest(p_ids) u on conflict do nothing;
    select coalesce(jsonb_agg(x.name order by x.name), '[]') into n from public.page_products pp join public.pages x on x.id = pp.page_id where pp.product_id = p_product;
    select sku into lbl from public.products where id = p_product;
  end if;
  if o <> n then perform app.log('link.update', case when p_page is null then 'product' else 'page' end, coalesce(p_page, p_product)::text, lbl,
    jsonb_build_object('links', o), jsonb_build_object('links', n)); end if;
end $$;

create function app.uuids(j jsonb) returns uuid[] language sql immutable as $$ select coalesce(array_agg(x::uuid), '{}') from jsonb_array_elements_text(coalesce(j, '[]')) x $$;

create function public.save_product(p jsonb) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_id uuid := (p ->> 'id')::uuid; v_sku text := app.clean_text(p ->> 'sku');
begin
  perform app.need(app.can_edit_catalog(), 'คุณไม่มีสิทธิ์แก้ไขสินค้า');
  perform app.need(v_sku is not null, 'ใส่ SKU ก่อน');
  perform app.need(not exists (select 1 from public.products where upper(sku) = upper(v_sku) and id is distinct from v_id), 'มี SKU ' || v_sku || ' อยู่แล้ว');
  if v_id is null then
    insert into public.products (sku, name, category_id, is_active, note)
    values (v_sku, coalesce(app.clean_text(p ->> 'name'), ''), (p ->> 'category_id')::uuid, coalesce((p ->> 'is_active')::boolean, true), app.clean_text(p ->> 'note')) returning id into v_id;
  else
    update public.products set sku = v_sku, name = coalesce(app.clean_text(p ->> 'name'), ''), category_id = (p ->> 'category_id')::uuid,
      is_active = coalesce((p ->> 'is_active')::boolean, true), note = app.clean_text(p ->> 'note') where id = v_id;
    perform app.need(found, 'ไม่พบสินค้านี้');
  end if;
  if p ? 'page_ids' then perform app.set_links(null, v_id, app.uuids(p -> 'page_ids')); end if;
  return v_id;
end $$;

create function public.save_page(p jsonb) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_id uuid := (p ->> 'id')::uuid; v_name text := app.clean_text(p ->> 'name'); v_fb text := nullif(regexp_replace(coalesce(p ->> 'fb_page_id', ''), '\s', '', 'g'), '');
  v_url text := app.clean_url(p ->> 'page_url'); v_inbox text := app.clean_url(p ->> 'inbox_url'); v_dup text;
begin
  perform app.need(app.can_edit_catalog(), 'คุณไม่มีสิทธิ์แก้ไขเพจ');
  perform app.need(v_name is not null, 'ใส่ชื่อเพจก่อน');
  perform app.need(v_fb is null or v_fb ~ '^[0-9]{5,25}$', 'Facebook Page ID ต้องเป็นตัวเลข 5–25 หลัก');
  perform app.need(v_url is null or app.is_safe_url(v_url), 'ลิงก์หน้าเพจไม่ถูกต้อง ต้องขึ้นต้นด้วย http:// หรือ https://');
  perform app.need(v_inbox is null or app.is_safe_url(v_inbox), 'ลิงก์ Inbox ไม่ถูกต้อง ต้องขึ้นต้นด้วย http:// หรือ https://');
  select name into v_dup from public.pages where id is distinct from v_id and (fb_page_id = v_fb or page_url_norm = app.norm_fb_url(v_url)) limit 1;
  perform app.need(v_dup is null, 'Page ID หรือลิงก์นี้ซ้ำกับเพจ "' || v_dup || '" ที่มีอยู่แล้ว');
  if v_inbox = 'https://business.facebook.com/latest/inbox/all?asset_id=' || v_fb then v_inbox := null; end if;
  if v_id is null then
    insert into public.pages (name, fb_page_id, page_url, inbox_url, category_id, default_assignee_id, is_active, note)
    values (v_name, v_fb, v_url, v_inbox, (p ->> 'category_id')::uuid, (p ->> 'default_assignee_id')::uuid, coalesce((p ->> 'is_active')::boolean, true), app.clean_text(p ->> 'note'))
    returning id into v_id;
  else
    update public.pages set name = v_name, fb_page_id = v_fb, page_url = v_url, inbox_url = v_inbox, category_id = (p ->> 'category_id')::uuid,
      default_assignee_id = (p ->> 'default_assignee_id')::uuid, is_active = coalesce((p ->> 'is_active')::boolean, true), note = app.clean_text(p ->> 'note') where id = v_id;
    perform app.need(found, 'ไม่พบเพจนี้');
  end if;
  if p ? 'product_ids' then perform app.set_links(v_id, null, app.uuids(p -> 'product_ids')); end if;
  return v_id;
end $$;

-- แก้หลายรายการพร้อมกัน: patch รับ is_active, category_id
create function public.bulk_update(p_entity text, p_ids uuid[], patch jsonb) returns integer
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare n int;
begin
  perform app.need(app.can_edit_catalog(), 'คุณไม่มีสิทธิ์แก้ไขข้อมูลนี้');
  if p_entity = 'products' then
    update public.products set is_active = coalesce((patch ->> 'is_active')::boolean, is_active),
      category_id = case when patch ? 'category_id' then (patch ->> 'category_id')::uuid else category_id end where id = any (p_ids);
  elsif p_entity = 'pages' then
    update public.pages set is_active = coalesce((patch ->> 'is_active')::boolean, is_active),
      category_id = case when patch ? 'category_id' then (patch ->> 'category_id')::uuid else category_id end where id = any (p_ids);
  else raise exception 'ไม่รู้จักประเภทข้อมูล'; end if;
  get diagnostics n = row_count;
  return n;
end $$;

-- ───────────── นำเข้าข้อมูล ─────────────
-- p_dry = true จะรันจริงทั้งหมดแล้วย้อนกลับ ผลพรีวิวจึงตรงกับผลนำเข้าจริง
create function public.import_rows(p_rows jsonb, p_mode text, p_dry boolean default true) returns jsonb
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare
  r jsonb; v_sku text; v_pname text; v_page text; v_fb text; v_url text; v_inbox text; v_cat text; v_ass text; v_note text; v_norm text;
  x public.products; g public.pages; g2 public.pages; cat uuid; ass uuid; ok boolean; errs text[]; warns text[]; acts text[]; nw public.pages; nx public.products;
  dup boolean; new_x boolean; new_g boolean;
  c_prod int := 0; c_page int := 0; c_upd int := 0; c_link int := 0; c_skip int := 0; c_err int := 0; c_dup int := 0; res jsonb[] := '{}';
begin
  perform app.need(app.can_edit_catalog(), 'คุณไม่มีสิทธิ์นำเข้าข้อมูล');
  perform app.need(p_mode in ('skip', 'update', 'link_only'), 'เลือกวิธีจัดการข้อมูลซ้ำก่อน');
  perform app.need(jsonb_typeof(p_rows) = 'array' and jsonb_array_length(p_rows) between 1 and 5000, 'นำเข้าได้ครั้งละ 1–5,000 แถว');
  perform set_config('app.bulk', '1', true);
  begin
    for r in select value from jsonb_array_elements(p_rows) loop
      errs := '{}'; warns := '{}'; acts := '{}'; x := null; g := null; cat := null; ass := null; dup := false; new_x := false; new_g := false;
      v_sku := app.clean_text(r ->> 'sku'); v_pname := app.clean_text(r ->> 'product_name'); v_page := app.clean_text(r ->> 'page_name');
      v_fb := nullif(regexp_replace(coalesce(r ->> 'fb_page_id', ''), '[\s\u00a0\u200b'']', '', 'g'), '');
      v_url := app.clean_url(r ->> 'page_url'); v_inbox := app.clean_url(r ->> 'inbox_url');
      v_cat := app.clean_text(r ->> 'category'); v_ass := app.clean_text(r ->> 'assignee'); v_note := app.clean_text(r ->> 'note');
      -- ตรวจความถูกต้อง
      if v_fb is not null and v_fb !~ '^[0-9]{5,25}$' then
        errs := errs || case when v_fb ~* '^[0-9.]+e\+?[0-9]+$' then 'Page ID ถูก Excel แปลงเป็น ' || v_fb || ' เลขเพี้ยนแล้ว ให้ตั้งคอลัมน์เป็น Text แล้วคัดลอกใหม่'
          else 'Page ID ต้องเป็นตัวเลข 5–25 หลัก' end; end if;
      if v_sku ~* '^[0-9]+\.[0-9]+e\+[0-9]+$' then errs := errs || 'SKU ถูก Excel แปลงเป็นเลขยกกำลัง ให้ตั้งคอลัมน์เป็น Text'::text; end if;
      if v_url is not null and not app.is_safe_url(v_url) then errs := errs || 'ลิงก์หน้าเพจไม่ถูกต้อง'::text; end if;
      if v_inbox is not null and not app.is_safe_url(v_inbox) then errs := errs || 'ลิงก์ Inbox ไม่ถูกต้อง'::text; end if;
      if v_fb is null and v_inbox is not null then v_fb := (regexp_match(v_inbox, '[?&]asset_id=([0-9]{5,25})'))[1]; end if;
      if v_inbox = 'https://business.facebook.com/latest/inbox/all?asset_id=' || v_fb then v_inbox := null; end if;
      v_norm := app.norm_fb_url(v_url);
      if v_sku is null and v_page is null and v_fb is null and v_url is null then errs := errs || 'ไม่มีทั้ง SKU และข้อมูลเพจ'::text;
      elsif v_page is not null and v_fb is null and v_url is null then errs := errs || 'มีชื่อเพจแต่ไม่มี Page ID หรือ URL เช็กซ้ำไม่ได้'::text; end if;
      if v_cat is not null then
        select id into cat from public.categories where lower(name) = lower(v_cat);
        if cat is null then warns := warns || ('ไม่มีหมวดหมู่ "' || v_cat || '" ในระบบ (จะเว้นว่างไว้)'); end if;
      end if;
      if v_ass is not null then
        select min(id::text)::uuid into ass from public.profiles where is_active and (lower(full_name) = lower(v_ass) or lower(email) = lower(v_ass)) having count(*) = 1;
        if ass is null then warns := warns || ('ไม่พบพนักงาน "' || v_ass || '" (จะเว้นว่างไว้)'); end if;
      end if;
      -- หาของเดิม: สินค้าใช้ SKU / เพจใช้ Page ID ก่อน แล้วค่อย URL
      if v_sku is not null then select * into x from public.products where upper(sku) = upper(v_sku); end if;
      if v_fb is not null then select * into g from public.pages where fb_page_id = v_fb; end if;
      if v_norm is not null then
        select * into g2 from public.pages where page_url_norm = v_norm and id is distinct from g.id order by fb_page_id nulls first limit 1;
        if g2.id is not null then
          if g.id is null and (v_fb is null or g2.fb_page_id is null) then g := g2;
          else errs := errs || ('URL นี้ซ้ำกับเพจ "' || g2.name || '" แต่ Page ID ไม่ตรงกัน'); end if;
        end if;
      end if;
      if (v_fb is not null or v_url is not null) and g.id is null and v_page is null and p_mode <> 'link_only' then errs := errs || 'เพจใหม่ต้องมีชื่อเพจ'::text; end if;

      if cardinality(errs) = 0 then
        -- สินค้า
        if v_sku is not null then
          if x.id is null then
            if p_mode <> 'link_only' then
              insert into public.products (sku, name, category_id) values (v_sku, coalesce(v_pname, ''), cat) returning * into x;
              c_prod := c_prod + 1; new_x := true; acts := acts || 'เพิ่มสินค้า'::text;
            end if;
          else
            dup := true;
            if p_mode = 'update' then
              update public.products set name = coalesce(v_pname, name), category_id = coalesce(cat, category_id) where id = x.id
                and (name, category_id) is distinct from (coalesce(v_pname, name), coalesce(cat, category_id)) returning * into nx;
              if found then c_upd := c_upd + 1; acts := acts || 'อัปเดตสินค้า'::text; end if;
            end if;
          end if;
        end if;
        -- เพจ
        if v_fb is not null or v_url is not null then
          if g.id is null then
            if p_mode <> 'link_only' then
              insert into public.pages (name, fb_page_id, page_url, inbox_url, category_id, default_assignee_id, note)
              values (v_page, v_fb, v_url, v_inbox, cat, ass, v_note) returning * into g;
              c_page := c_page + 1; new_g := true; acts := acts || 'เพิ่มเพจ'::text;
            end if;
          else
            dup := true;
            if p_mode = 'update' then
              update public.pages set name = coalesce(v_page, name), fb_page_id = coalesce(v_fb, fb_page_id), page_url = coalesce(v_url, page_url),
                inbox_url = coalesce(v_inbox, inbox_url), category_id = coalesce(cat, category_id), default_assignee_id = coalesce(ass, default_assignee_id), note = coalesce(v_note, note)
              where id = g.id and (name, fb_page_id, page_url, inbox_url, category_id, default_assignee_id, note) is distinct from
                (coalesce(v_page, name), coalesce(v_fb, fb_page_id), coalesce(v_url, page_url), coalesce(v_inbox, inbox_url), coalesce(cat, category_id), coalesce(ass, default_assignee_id), coalesce(v_note, note))
              returning * into nw;
              if found then c_upd := c_upd + 1; acts := acts || 'อัปเดตเพจ'::text; end if;
            end if;
          end if;
        end if;
        -- ความสัมพันธ์ SKU ↔ เพจ
        if x.id is not null and g.id is not null then
          insert into public.page_products (page_id, product_id) values (g.id, x.id) on conflict do nothing;
          if found then c_link := c_link + 1; acts := acts || 'ผูก SKU กับเพจ'::text; end if;
        end if;
        if cardinality(acts) = 0 then c_skip := c_skip + 1; end if;
        if dup then c_dup := c_dup + 1; end if;
      else c_err := c_err + 1; end if;
      res := array_append(res, jsonb_build_object('errors', errs, 'warnings', warns, 'actions', acts, 'dup', dup));
    end loop;
    if p_dry then raise exception 'dry' using errcode = 'P0DRY'; end if;
  exception when sqlstate 'P0DRY' then null;
  end;
  perform set_config('app.bulk', '', true);
  if not p_dry then
    perform app.log('import', 'import', null, jsonb_array_length(p_rows) || ' แถว', null, jsonb_build_object('mode', p_mode, 'products_added', c_prod,
      'pages_added', c_page, 'updated', c_upd, 'links_added', c_link, 'skipped', c_skip, 'errors', c_err));
  end if;
  return jsonb_build_object('products_added', c_prod, 'pages_added', c_page, 'updated', c_upd, 'links_added', c_link, 'skipped', c_skip,
    'errors', c_err, 'duplicates', c_dup, 'rows', to_jsonb(res));
end $$;

-- ───────────── หมวดหมู่ / ตั้งค่า ─────────────
create function public.save_category(p jsonb) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_id uuid := (p ->> 'id')::uuid; v_name text := app.clean_text(p ->> 'name');
begin
  perform app.need(app.can_edit_catalog(), 'คุณไม่มีสิทธิ์แก้หมวดหมู่');
  perform app.need(v_name is not null, 'ใส่ชื่อหมวดหมู่ก่อน');
  perform app.need(not exists (select 1 from public.categories where lower(name) = lower(v_name) and id is distinct from v_id), 'มีหมวดหมู่ชื่อนี้อยู่แล้ว');
  if v_id is null then
    insert into public.categories (name, color, sort_order) values (v_name, p ->> 'color', (select coalesce(max(sort_order), 0) + 1 from public.categories)) returning id into v_id;
  else update public.categories set name = v_name, color = p ->> 'color', is_active = coalesce((p ->> 'is_active')::boolean, is_active) where id = v_id; end if;
  return v_id;
end $$;

create function public.reorder_categories(p_ids uuid[]) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.need(app.can_edit_catalog(), 'คุณไม่มีสิทธิ์แก้หมวดหมู่');
  update public.categories c set sort_order = u.o from unnest(p_ids) with ordinality u(id, o) where c.id = u.id and c.sort_order <> u.o;
end $$;

create function public.save_setting(p_key text, p_value jsonb) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.need(app.is_owner(), 'เฉพาะเจ้าของระบบที่แก้การตั้งค่าได้');
  if p_key = 'overdue_days'  then perform app.need((p_value #>> '{}')::int between 1 and 365, 'จำนวนวันต้องอยู่ระหว่าง 1–365'); end if;
  if p_key = 'stuck_minutes' then perform app.need((p_value #>> '{}')::int between 5 and 1440, 'จำนวนนาทีต้องอยู่ระหว่าง 5–1,440'); end if;
  update public.settings set value = p_value, updated_by = auth.uid() where key = p_key;
  perform app.need(found, 'ไม่รู้จักการตั้งค่านี้');
end $$;

-- ───────────── พนักงาน ─────────────
create function public.admin_save_profile(p jsonb) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_id uuid := (p ->> 'id')::uuid; o public.profiles; v_role public.user_role := (p ->> 'role')::public.user_role; v_active boolean := coalesce((p ->> 'is_active')::boolean, true);
begin
  perform app.need(app.is_owner(), 'เฉพาะเจ้าของระบบที่จัดการบัญชีพนักงานได้');
  perform app.need(app.clean_text(p ->> 'full_name') is not null, 'ใส่ชื่อพนักงานก่อน');
  perform pg_advisory_xact_lock(hashtext('bm_owner'));
  select * into o from public.profiles where id = v_id;
  if o.id is null then
    insert into public.profiles (id, full_name, email, position, role, is_active, can_edit_catalog, page_access, avatar_path)
    select u.id, app.clean_text(p ->> 'full_name'), u.email, app.clean_text(p ->> 'position'), v_role, v_active,
      coalesce((p ->> 'can_edit_catalog')::boolean, false), coalesce(p ->> 'page_access', 'assigned'), p ->> 'avatar_path' from auth.users u where u.id = v_id;
    perform app.need(found, 'ไม่พบบัญชีล็อกอินของพนักงานคนนี้');
  else
    perform app.need(not (o.role = 'owner' and o.is_active and (v_role <> 'owner' or not v_active))
      or exists (select 1 from public.profiles where role = 'owner' and is_active and id <> v_id), 'ต้องมีเจ้าของระบบที่ใช้งานได้อย่างน้อย 1 คน');
    update public.profiles set full_name = app.clean_text(p ->> 'full_name'), position = app.clean_text(p ->> 'position'), role = v_role, is_active = v_active,
      can_edit_catalog = coalesce((p ->> 'can_edit_catalog')::boolean, can_edit_catalog), page_access = coalesce(p ->> 'page_access', page_access),
      avatar_path = case when p ? 'avatar_path' then p ->> 'avatar_path' else avatar_path end where id = v_id;
  end if;
end $$;

create function public.update_me(p_avatar text default null, p_prefs jsonb default null) returns void
language sql security definer set search_path = public, app, pg_temp as $$
  update public.profiles set avatar_path = coalesce(p_avatar, avatar_path), ui_prefs = ui_prefs || coalesce(p_prefs, '{}')
  where id = auth.uid() and is_active and pg_column_size(coalesce(p_prefs, '{}')) < 20000
    and (p_avatar is null or split_part(p_avatar, '/', 1) = auth.uid()::text)
$$;

create function public.get_staff_report(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.need(app.is_manager(), 'เฉพาะหัวหน้าหรือเจ้าของระบบที่ดูรายงานพนักงานได้');
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'pages', (select count(*) from public.pages g where g.default_assignee_id = p.id and g.is_active),
      'rounds', coalesce(h.done, 0), 'problems', coalesce(h.prob, 0), 'days', coalesce(h.days, 0), 'minutes', h.mins))
    from public.profiles p left join (select broadcaster_id, count(*) filter (where status = 'done') done, count(*) filter (where status = 'problem') prob,
      count(distinct work_date) filter (where status = 'done') days,
      round((percentile_cont(0.5) within group (order by extract(epoch from finished_at - started_at)) filter (where status = 'done') / 60)::numeric, 1) mins
      from public.broadcast_history where work_date between p_from and p_to group by broadcaster_id) h on h.broadcaster_id = p.id), '[]');
end $$;

-- เรียกครั้งเดียวตอนติดตั้ง จาก SQL Editor เท่านั้น: select app.bootstrap_owner('อีเมล', 'ชื่อ');
create function app.bootstrap_owner(p_email text, p_name text) returns text
language plpgsql security definer set search_path = public, app, pg_temp as $$
begin
  perform app.need(not exists (select 1 from public.profiles where role = 'owner'), 'มีเจ้าของระบบอยู่แล้ว ให้เพิ่มคนใหม่จากหน้าจัดการพนักงาน');
  insert into public.profiles (id, full_name, email, role, can_edit_catalog, page_access)
    select id, p_name, email, 'owner', true, 'all' from auth.users where lower(email) = lower(p_email);
  perform app.need(found, 'ไม่พบอีเมลนี้ ให้สร้างผู้ใช้ที่ Authentication > Users ก่อน');
  return 'ตั้ง ' || p_name || ' เป็นเจ้าของระบบแล้ว';
end $$;

-- ───────────── แผนบรอด / ปฏิทิน ─────────────
create function public.get_calendar(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.need(app.is_member(), 'บัญชีนี้ไม่มีสิทธิ์ใช้งาน');
  perform app.need(p_to - p_from <= 62, 'ช่วงวันที่ยาวเกินไป');
  return coalesce((select jsonb_agg(to_jsonb(s) || jsonb_build_object(
      'pages', (select coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'active', g.is_active, 'status', coalesce(
          (select h.status::text from public.broadcast_history h where h.schedule_id = s.id and h.page_id = g.id and h.status <> 'cancelled' order by (h.status = 'done') desc, h.started_at desc limit 1),
          (select case when t.status in ('skipped', 'problem') then t.status::text end from public.broadcast_tasks t where t.page_id = g.id and t.task_date = s.work_date), 'pending')) order by g.name), '[]')
        from public.broadcast_schedule_pages sp join public.pages g on g.id = sp.page_id where sp.schedule_id = s.id),
      'products', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'sku', x.sku, 'name', x.name) order by x.sku), '[]')
        from public.broadcast_schedule_products z join public.products x on x.id = z.product_id where z.schedule_id = s.id),
      'files', (select coalesce(jsonb_agg(jsonb_build_object('path', storage_path, 'name', file_name, 'mime', mime_type, 'size', size_bytes) order by created_at), '[]')
        from public.broadcast_attachments where schedule_id = s.id)) order by s.scheduled_at)
    from public.broadcast_schedules s where s.work_date between p_from and p_to and app.can_see_schedule(s.id)), '[]');
end $$;

create function public.save_schedule(p jsonb) returns uuid
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare v_id uuid := (p ->> 'id')::uuid; v_pages uuid[] := app.uuids(p -> 'page_ids'); v_products uuid[] := app.uuids(p -> 'product_ids');
  o public.broadcast_schedules; s public.broadcast_schedules; is_new boolean := (p ->> 'id') is null;
begin
  perform app.need(app.is_manager(), 'เฉพาะหัวหน้าหรือเจ้าของระบบที่วางแผนบรอดได้');
  perform app.need((p ->> 'scheduled_at') is not null, 'เลือกวันที่และเวลาก่อน');
  perform app.need(cardinality(v_pages) > 0, 'เลือกเพจอย่างน้อย 1 เพจ');
  if is_new then insert into public.broadcast_schedules (scheduled_at, created_by) values ((p ->> 'scheduled_at')::timestamptz, auth.uid()) returning id into v_id;
  else
    select * into o from public.broadcast_schedules where id = v_id for update;
    perform app.need(o.id is not null and o.status = 'planned', 'แผนนี้ถูกยกเลิกไปแล้ว');
  end if;
  update public.broadcast_schedules set scheduled_at = (p ->> 'scheduled_at')::timestamptz, assignee_id = (p ->> 'assignee_id')::uuid, broadcast_type = app.clean_text(p ->> 'broadcast_type'),
    promotion = app.clean_text(p ->> 'promotion'), message = nullif(btrim(p ->> 'message'), ''), note = nullif(btrim(p ->> 'note'), '') where id = v_id returning * into s;
  delete from public.broadcast_schedule_pages where schedule_id = v_id and not page_id = any (v_pages);
  insert into public.broadcast_schedule_pages select v_id, u from unnest(v_pages) u on conflict do nothing;
  delete from public.broadcast_schedule_products where schedule_id = v_id and not product_id = any (v_products);
  insert into public.broadcast_schedule_products select v_id, u from unnest(v_products) u on conflict do nothing;
  perform app.save_files(null, v_id, p -> 'files');
  perform app.log(case when is_new then 'schedule.create' else 'schedule.update' end, 'schedule', v_id::text, coalesce(s.promotion, s.broadcast_type, 'แผนบรอด'),
    case when not is_new then jsonb_build_object('scheduled_at', o.scheduled_at, 'assignee', app.name_of(o.assignee_id)) end,
    jsonb_build_object('scheduled_at', s.scheduled_at, 'assignee', app.name_of(s.assignee_id), 'pages', cardinality(v_pages), 'skus', cardinality(v_products)));
  if s.assignee_id is not null and s.assignee_id is distinct from o.assignee_id and s.assignee_id <> auth.uid() then
    perform app.notify(s.assignee_id, 'assigned', 'มีแผนบรอดใหม่ ' || cardinality(v_pages) || ' เพจ',
      to_char(s.scheduled_at at time zone 'Asia/Bangkok', 'DD/MM HH24:MI') || ' น. ' || coalesce(s.promotion, s.broadcast_type, ''), '/calendar?date=' || s.work_date);
  end if;
  return v_id;
end $$;

create function public.move_schedule(p_id uuid, p_date date) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare o public.broadcast_schedules; n timestamptz;
begin
  perform app.need(app.is_manager(), 'เฉพาะหัวหน้าหรือเจ้าของระบบที่เลื่อนแผนได้');
  select * into o from public.broadcast_schedules where id = p_id and status = 'planned' for update;
  perform app.need(o.id is not null, 'ไม่พบแผนนี้ หรือแผนถูกยกเลิกแล้ว');
  n := (p_date + (o.scheduled_at at time zone 'Asia/Bangkok')::time) at time zone 'Asia/Bangkok';
  if n = o.scheduled_at then return; end if;
  update public.broadcast_schedules set scheduled_at = n where id = p_id;
  perform app.log('schedule.update', 'schedule', p_id::text, coalesce(o.promotion, o.broadcast_type, 'แผนบรอด'), jsonb_build_object('scheduled_at', o.scheduled_at), jsonb_build_object('scheduled_at', n));
end $$;

create function public.cancel_schedule(p_id uuid) returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare o public.broadcast_schedules;
begin
  perform app.need(app.is_manager(), 'เฉพาะหัวหน้าหรือเจ้าของระบบที่ยกเลิกแผนได้');
  update public.broadcast_schedules set status = 'cancelled' where id = p_id and status = 'planned' returning * into o;
  if o.id is not null then perform app.log('schedule.cancel', 'schedule', p_id::text, coalesce(o.promotion, o.broadcast_type, 'แผนบรอด'), '{"status":"planned"}', '{"status":"cancelled"}'); end if;
end $$;

-- รายการเพจ/SKU ย่อสำหรับช่องเลือกในแผนบรอด
create function public.get_picker() returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
begin
  perform app.need(app.is_manager(), 'คุณไม่มีสิทธิ์');
  return jsonb_build_object(
    'pages', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'product_ids', coalesce((select jsonb_agg(product_id) from public.page_products where page_id = p.id), '[]')) order by p.name) from public.pages p where p.is_active), '[]'),
    'products', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'sku', sku, 'name', name, 'cat', category_id) order by sku) from public.products where is_active), '[]'));
end $$;

-- ───────────── Dashboard ─────────────
create function public.get_dashboard() returns jsonb
language plpgsql stable security definer set search_path = public, app, pg_temp as $$
declare r jsonb; mgr boolean := app.is_manager(); me uuid := auth.uid(); d date := app.today();
begin
  perform app.need(app.is_member(), 'บัญชีนี้ไม่มีสิทธิ์ใช้งาน');
  with b as materialized (select * from app.board(null) x where exists (select 1 from public.pages p where p.id = x.page_id and p.is_active)),
  k as (select count(*) pages, count(*) filter (where status = 'pending') pending, count(*) filter (where status = 'in_progress') in_progress,
     count(*) filter (where status = 'done') done, count(*) filter (where status = 'problem') problem, count(*) filter (where status = 'skipped') skipped,
     count(*) filter (where days_since is null or days_since >= (app.setting('overdue_days') #>> '{}')::int) overdue from b)
  select to_jsonb(k) || jsonb_build_object('date', d,
    'skus', case when app.sees_all_pages() then (select count(*) from public.products where is_active) else (select count(distinct e ->> 'id') from b, jsonb_array_elements(b.products) e) end,
    'rounds', (select count(*) from public.broadcast_history where work_date = d and status = 'done' and (mgr or broadcaster_id = me)),
    'series', (select jsonb_agg(jsonb_build_object('date', g.d::date, 'n', coalesce(h.n, 0)) order by g.d) from generate_series(d - 29, d, interval '1 day') g(d)
       left join (select work_date, count(*) n from public.broadcast_history where status = 'done' and work_date >= d - 29 and (mgr or broadcaster_id = me) group by 1) h on h.work_date = g.d::date),
    'categories', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'color', c.color, 'pages', (select count(*) from b where c.id = any (b.category_ids))) order by c.sort_order), '[]') from public.categories c where c.is_active),
    'staff', (select coalesce(jsonb_agg(s order by s.total desc, s.name), '[]') from (
       select p.id, p.full_name name, p.avatar_path, count(b.page_id) total, count(*) filter (where b.status = 'done') done,
         count(*) filter (where b.status = 'in_progress') in_progress, count(*) filter (where b.status in ('pending', 'problem')) unfinished,
         (select count(*) from public.broadcast_history h where h.broadcaster_id = p.id and h.work_date = d and h.status = 'done') rounds
       from public.profiles p left join b on b.assignee_id = p.id where p.is_active and (mgr or p.id = me) group by p.id
       having count(b.page_id) > 0 or p.role = 'staff' or exists (select 1 from public.broadcast_history h where h.broadcaster_id = p.id and h.work_date = d)) s),
    'unassigned', (select count(*) from b where assignee_id is null)) into r from k;
  return r;
end $$;

-- ───────────── แจ้งเตือนตามเวลา (หน้าเว็บเรียกทุก 1 นาทีระหว่างเปิดใช้งาน, dedupe_key กันแจ้งซ้ำ) ─────────────
create function public.refresh_notifications() returns void
language plpgsql security definer set search_path = public, app, pg_temp as $$
declare me uuid := auth.uid(); mgr boolean := app.is_manager(); d date := app.today(); r record; n int; m int;
  od int := (app.setting('overdue_days') #>> '{}')::int; stuck int := (app.setting('stuck_minutes') #>> '{}')::int;
begin
  if not app.is_member() then return; end if;
  for r in select s.id, s.scheduled_at, s.promotion, s.broadcast_type, count(*) c from public.broadcast_schedules s join public.broadcast_schedule_pages sp on sp.schedule_id = s.id
      where s.status = 'planned' and s.work_date = d and s.scheduled_at <= app.now() and (app.effective_assignee(sp.page_id, d) = me or (mgr and app.effective_assignee(sp.page_id, d) is null))
        and not exists (select 1 from public.broadcast_history h where h.schedule_id = s.id and h.page_id = sp.page_id and h.status in ('done', 'in_progress'))
      group by s.id loop
    perform app.notify(me, 'schedule_due', 'ถึงเวลาบรอด ' || to_char(r.scheduled_at at time zone 'Asia/Bangkok', 'HH24:MI') || ' น. (' || r.c || ' เพจ)',
      coalesce(r.promotion, r.broadcast_type), '/today?plan=' || r.id, 'due:' || r.id || ':' || extract(epoch from r.scheduled_at));
  end loop;
  for r in select * from public.broadcast_history where status = 'in_progress' and started_at < app.now() - make_interval(mins => stuck) and (mgr or broadcaster_id = me) loop
    perform app.notify(me, 'stuck', 'งานค้างนาน: ' || r.page_name, r.broadcaster_name || ' เริ่ม ' || to_char(r.started_at at time zone 'Asia/Bangkok', 'DD/MM HH24:MI') || ' น. ยังไม่ปิดงาน',
      '/today?page=' || r.page_id, 'stuck:' || r.id);
  end loop;
  select count(*) into n from public.broadcast_schedules s join public.broadcast_schedule_pages sp on sp.schedule_id = s.id join public.pages p on p.id = sp.page_id and p.is_active
    where s.status = 'planned' and s.work_date = d - 1 and (mgr or s.assignee_id = me or (s.assignee_id is null and p.default_assignee_id = me))
      and not exists (select 1 from public.broadcast_history h where h.schedule_id = s.id and h.page_id = sp.page_id and h.status = 'done');
  if n > 0 then perform app.notify(me, 'unfinished', 'แผนเมื่อวานยังไม่เสร็จ ' || n || ' เพจ', 'เปิดปฏิทินเพื่อเลื่อนวันหรือยกเลิกแผน', '/calendar?date=' || (d - 1), 'unfinished:' || d); end if;
  if extract(hour from app.now() at time zone 'Asia/Bangkok') >= 17 then
    select count(*) into n from app.board(null) b where b.assignee_id = me and b.status in ('pending', 'problem');
    if n > 0 then perform app.notify(me, 'unfinished', 'วันนี้เหลืออีก ' || n || ' เพจที่ยังไม่เสร็จ', null, '/today?mine=1&status=pending', 'evening:' || d); end if;
  end if;
  if not exists (select 1 from public.notifications where user_id = me and dedupe_key = 'overdue:' || d) then
    select count(*) filter (where days_since >= od), count(*) filter (where days_since is null) into n, m from app.board(null) where status = 'pending' and (mgr or assignee_id = me);
    if n > 0 then perform app.notify(me, 'overdue', n || ' เพจไม่ได้บรอดเกิน ' || od || ' วัน', case when m > 0 then 'และอีก ' || m || ' เพจยังไม่เคยบรอดเลย' end, '/today?view=overdue', 'overdue:' || d); end if;
  end if;
end $$;

create function public.mark_notifications_read(p_ids uuid[] default null) returns void
language sql security definer set search_path = public, app, pg_temp as
$$ update public.notifications set read_at = now() where user_id = auth.uid() and read_at is null and (p_ids is null or id = any (p_ids)) $$;

-- ───────────── สิทธิ์เรียกฟังก์ชัน ─────────────
grant usage on schema app to authenticated, service_role;
revoke execute on all functions in schema app from public, anon, authenticated;
grant execute on function app.my_role(), app.is_member(), app.is_manager(), app.is_owner(), app.can_edit_catalog(), app.sees_all_pages(),
  app.can_see_page(uuid), app.can_see_schedule(uuid), app.can_see_history(uuid), app.can_see_file(text) to authenticated;
grant execute on all functions in schema app to service_role;
do $$ declare f text; begin
  foreach f in array array['get_board(uuid[])','start_broadcast(uuid,uuid[],uuid)','finish_broadcast(uuid)','cancel_broadcast(uuid)','report_problem(uuid,text)',
    'set_task_status(uuid[],public.task_status)','set_task_note(uuid,text)','unlock_broadcast(uuid,text)','assign_pages(uuid[],uuid,text,text)','update_history(uuid,jsonb)',
    'search_history(jsonb,integer,integer)','get_catalog()','save_product(jsonb)','save_page(jsonb)','bulk_update(text,uuid[],jsonb)','import_rows(jsonb,text,boolean)',
    'save_category(jsonb)','reorder_categories(uuid[])','save_setting(text,jsonb)','admin_save_profile(jsonb)','update_me(text,jsonb)','get_staff_report(date,date)',
    'get_calendar(date,date)','save_schedule(jsonb)','move_schedule(uuid,date)','cancel_schedule(uuid)','get_picker()','get_dashboard()','refresh_notifications()','mark_notifications_read(uuid[])'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
