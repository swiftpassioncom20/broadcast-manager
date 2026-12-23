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
