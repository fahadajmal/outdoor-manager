-- Outdoor Manager round 3: authority permits / ad-tax records, vendor lease
-- contracts with a rent-payments log, and field work orders (+ a "docs" storage
-- bucket for permit and contract documents).
-- Idempotent: safe to run more than once. Run in the Supabase SQL editor AFTER
-- 20261209000000_round2.sql. Undo with supabase/rollback/20261210000000_round3_down.sql.
--
-- What it adds
--   permits           ('k')  per site: kind (Permit / Ad tax / Other), number, authority,
--                            start / expiry, fee, document link, note
--   vendor_contracts  ('v')  lease for a vendor / JV site: vendor, term, rent amount and
--                            frequency, escalation % every N months, document, note
--   rent_payments     ('g')  rent paid against a contract: due date it settles, paid on,
--                            amount, reference
--   work_orders       ('w')  flex change / repair / install / inspection: site, title,
--                            assignee (a Field user), due date, status, notes,
--                            before / after photo
--   om_field_users()         Field users (id, name) for the assignee picker (Owner / Sales)
--   docs bucket              public-read by unguessable URL, PDF + images, 10 MB;
--                            members upload into their own folder, Owner manages
-- Who can do what (row-level security)
--   permits           read: every approved user; write: Owner, Sales, Accounts
--   vendor_contracts,
--   rent_payments     read: Owner, Sales, Accounts; write: Owner, Accounts
--   work_orders       read: Owner, Sales, Accounts (all) / Field (only their own);
--                     create, reassign, delete: Owner, Sales;
--                     Field may update only status (not "cancelled"), notes and photos
--                     of their own orders
-- Backups: snapshots include the new tables; backups.restore_snapshot and
-- backups.restore_app_backup restore them too (the originals are kept as *_base).

-- ---------------------------------------------------------------- tables
create table if not exists public.permits (
  id           text primary key default gen_random_uuid()::text,
  site_id      text,        -- app key "s"
  kind         text,        -- app key "kind"  (Permit / Ad tax / Other)
  permit_no    text,        -- app key "no"
  authority    text,        -- app key "auth"
  start_date   date,        -- app key "sd"
  expiry_date  date,        -- app key "ed"
  fee          numeric,     -- app key "fee"
  document_url text,        -- app key "doc"
  note         text,        -- app key "note"
  extra        jsonb not null default '{}'::jsonb,
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create table if not exists public.vendor_contracts (
  id                      text primary key default gen_random_uuid()::text,
  site_id                 text,     -- app key "s"
  vendor                  text,     -- app key "ven"
  start_date              date,     -- app key "sd"
  end_date                date,     -- app key "ed"
  rent_amount             numeric,  -- app key "rent"  (per period)
  rent_frequency          text,     -- app key "fq"    (Monthly / Quarterly / Half-yearly / Yearly)
  escalation_pct          numeric,  -- app key "esc"
  escalation_every_months integer,  -- app key "escm"  (default 12)
  document_url            text,     -- app key "doc"
  note                    text,     -- app key "note"
  extra                   jsonb not null default '{}'::jsonb,
  created_by              uuid default auth.uid(),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create table if not exists public.rent_payments (
  id          text primary key default gen_random_uuid()::text,
  contract_id text,      -- app key "c"
  site_id     text,      -- app key "s"
  due_on      date,      -- app key "due"  (the rent period this payment settles)
  paid_on     date,      -- app key "d"
  amount      numeric,   -- app key "a"
  reference   text,      -- app key "ref"
  note        text,      -- app key "note"
  extra       jsonb not null default '{}'::jsonb,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create table if not exists public.work_orders (
  id            text primary key default gen_random_uuid()::text,
  site_id       text,         -- app key "s"
  kind          text,         -- app key "kind" (Flex change / Repair / Install / Inspection)
  title         text,         -- app key "ti"
  assignee_id   uuid references public.profiles(id) on delete set null,  -- app key "to"
  assignee_name text,         -- app key "ton" (set by the server)
  due_date      date,         -- app key "due"
  status        text not null default 'Open',  -- app key "st" (Open / In progress / Done / Cancelled)
  notes         text,         -- app key "note"
  before_url    text,         -- app key "bf"
  after_url     text,         -- app key "af"
  done_at       timestamptz,  -- app key "done" (set by the server)
  extra         jsonb not null default '{}'::jsonb,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists permits_created_idx on public.permits (created_at, id);
create index if not exists vendor_contracts_created_idx on public.vendor_contracts (created_at, id);
create index if not exists rent_payments_created_idx on public.rent_payments (created_at, id);
create index if not exists rent_payments_contract_idx on public.rent_payments (contract_id);
create index if not exists work_orders_created_idx on public.work_orders (created_at, id);
create index if not exists work_orders_assignee_idx on public.work_orders (assignee_id);

do $$
declare t text;
begin
  foreach t in array array['permits','vendor_contracts','rent_payments','work_orders'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('drop trigger if exists %I on public.%I', t || '_stamp_insert', t);
    execute format('create trigger %I before insert on public.%I for each row execute function private.stamp_insert()', t || '_stamp_insert', t);
    execute format('drop trigger if exists %I on public.%I', t || '_stamp_update', t);
    execute format('create trigger %I before update on public.%I for each row execute function private.stamp_update()', t || '_stamp_update', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- row-level security
create or replace function private.r3_role_in(p_roles text[])
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select role from public.profiles where id = (select auth.uid())) = any (p_roles), false)
$$;

drop policy if exists permits_select on public.permits;
create policy permits_select on public.permits for select to authenticated using ( (select private.is_member()) );
drop policy if exists permits_insert on public.permits;
create policy permits_insert on public.permits for insert to authenticated with check ( (select private.r3_role_in(array['Owner','Sales','Accounts'])) );
drop policy if exists permits_update on public.permits;
create policy permits_update on public.permits for update to authenticated
  using ( (select private.r3_role_in(array['Owner','Sales','Accounts'])) ) with check ( (select private.r3_role_in(array['Owner','Sales','Accounts'])) );
drop policy if exists permits_delete on public.permits;
create policy permits_delete on public.permits for delete to authenticated using ( (select private.r3_role_in(array['Owner','Sales','Accounts'])) );

do $$
declare t text;
begin
  foreach t in array array['vendor_contracts','rent_payments'] loop
    execute format('drop policy if exists %I on public.%I', t || '_select', t);
    execute format('create policy %I on public.%I for select to authenticated using ( (select private.r3_role_in(array[''Owner'',''Sales'',''Accounts''])) )', t || '_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('create policy %I on public.%I for insert to authenticated with check ( (select private.r3_role_in(array[''Owner'',''Accounts''])) )', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('create policy %I on public.%I for update to authenticated using ( (select private.r3_role_in(array[''Owner'',''Accounts''])) ) with check ( (select private.r3_role_in(array[''Owner'',''Accounts''])) )', t || '_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for delete to authenticated using ( (select private.r3_role_in(array[''Owner'',''Accounts''])) )', t || '_delete', t);
  end loop;
end $$;

drop policy if exists work_orders_select on public.work_orders;
create policy work_orders_select on public.work_orders for select to authenticated using (
  (select private.r3_role_in(array['Owner','Sales','Accounts']))
  or ((select private.app_role()) = 'Field' and assignee_id = (select auth.uid())) );
drop policy if exists work_orders_insert on public.work_orders;
create policy work_orders_insert on public.work_orders for insert to authenticated
  with check ( (select private.r3_role_in(array['Owner','Sales'])) );
drop policy if exists work_orders_update on public.work_orders;
create policy work_orders_update on public.work_orders for update to authenticated
  using ( (select private.r3_role_in(array['Owner','Sales']))
          or ((select private.app_role()) = 'Field' and assignee_id = (select auth.uid())) )
  with check ( (select private.r3_role_in(array['Owner','Sales']))
               or ((select private.app_role()) = 'Field' and assignee_id = (select auth.uid())) );
drop policy if exists work_orders_delete on public.work_orders;
create policy work_orders_delete on public.work_orders for delete to authenticated
  using ( (select private.r3_role_in(array['Owner','Sales'])) );

-- Work-order bookkeeping and the Field user's limits. SECURITY INVOKER so
-- current_user tells API calls ('authenticated') from the SQL editor / restore
-- functions (skipped); the profile name comes from a SECURITY DEFINER helper.
create or replace function private.r3_profile_name(p_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(p.name, ''), split_part(p.email, '@', 1)) from public.profiles p where p.id = p_id
$$;
create or replace function private.work_order_guard()
returns trigger language plpgsql set search_path = '' as $$
declare v_api boolean := current_user = 'authenticated';
begin
  if v_api and tg_op = 'UPDATE' and (select private.app_role()) = 'Field' then
    if new.site_id is distinct from old.site_id or new.kind is distinct from old.kind
       or new.title is distinct from old.title or new.assignee_id is distinct from old.assignee_id
       or new.due_date is distinct from old.due_date then
      raise exception 'Field users can only change the status, notes and photos of a work order' using errcode = '42501';
    end if;
    if new.status = 'Cancelled' and old.status is distinct from 'Cancelled' then
      raise exception 'Only Owner or Sales can cancel a work order' using errcode = '42501';
    end if;
    new.extra := old.extra;
  end if;
  new.assignee_name := case when new.assignee_id is null then
    case when v_api then null else new.assignee_name end
    else coalesce(private.r3_profile_name(new.assignee_id), new.assignee_name) end;
  if not v_api then return new; end if;  -- restore / SQL editor: keep done_at as given
  if new.status = 'Done' then
    new.done_at := case when tg_op = 'UPDATE' and old.status = 'Done' and old.done_at is not null then old.done_at else now() end;
  else
    new.done_at := null;
  end if;
  return new;
end $$;
drop trigger if exists work_orders_guard on public.work_orders;
create trigger work_orders_guard before insert or update on public.work_orders for each row execute function private.work_order_guard();

-- Field users for the assignee picker (Sales cannot read other profiles).
create or replace function public.om_field_users()
returns table (id uuid, name text) language sql stable security definer set search_path = '' as $$
  select p.id, coalesce(nullif(p.name, ''), split_part(p.email, '@', 1))
    from public.profiles p
   where p.role = 'Field' and (select private.r3_role_in(array['Owner','Sales']))
   order by 2
$$;
revoke execute on function public.om_field_users() from public, anon;
grant execute on function public.om_field_users() to authenticated;

-- ---------------------------------------------------------------- input checks
-- Same rules as the app (js/core/validate.js). Skipped outside the API (SQL
-- editor, restore functions); an update is refused only when it adds a problem.
create or replace function private.om_check_r3(p_table text, j jsonb)
returns text language plpgsql stable set search_path = '' as $$
begin
  if p_table = 'permits' then
    if coalesce(j ->> 'site_id', '') = '' then return 'Choose a site for the permit'; end if;
    if j ->> 'expiry_date' is null then return 'Enter the permit expiry date'; end if;
    if (j ->> 'start_date') is not null and (j ->> 'expiry_date')::date < (j ->> 'start_date')::date then return 'Expiry date is before the start date'; end if;
    if coalesce((j ->> 'fee')::numeric, 0) < 0 then return 'Fee cannot be negative'; end if;
  elsif p_table = 'vendor_contracts' then
    if coalesce(j ->> 'site_id', '') = '' then return 'Choose a site for the contract'; end if;
    if j ->> 'start_date' is null then return 'Enter the contract start date'; end if;
    if (j ->> 'end_date') is not null and (j ->> 'end_date')::date < (j ->> 'start_date')::date then return 'End date is before the start date'; end if;
    if coalesce((j ->> 'rent_amount')::numeric, -1) < 0 then return 'Enter the rent amount'; end if;
    if coalesce(j ->> 'rent_frequency', 'Monthly') not in ('Monthly','Quarterly','Half-yearly','Yearly') then return 'Rent frequency must be Monthly, Quarterly, Half-yearly or Yearly'; end if;
    if coalesce((j ->> 'escalation_pct')::numeric, 0) not between 0 and 100 then return 'Escalation must be between 0 and 100%'; end if;
    if coalesce((j ->> 'escalation_every_months')::integer, 12) < 1 then return 'Escalation interval must be at least 1 month'; end if;
  elsif p_table = 'rent_payments' then
    if coalesce(j ->> 'contract_id', '') = '' then return 'Choose the contract this rent payment is for'; end if;
    if j ->> 'paid_on' is null then return 'Enter the payment date'; end if;
    if coalesce((j ->> 'amount')::numeric, 0) <= 0 then return 'Amount must be more than 0'; end if;
  elsif p_table = 'work_orders' then
    if coalesce(j ->> 'site_id', '') = '' then return 'Choose a site for the work order'; end if;
    if coalesce(j ->> 'kind', '') not in ('Flex change','Repair','Install','Inspection') then return 'Type must be Flex change, Repair, Install or Inspection'; end if;
    if j ->> 'due_date' is null then return 'Enter the due date'; end if;
    if coalesce(j ->> 'status', '') not in ('Open','In progress','Done','Cancelled') then return 'Status must be Open, In progress, Done or Cancelled'; end if;
  end if;
  return null;
end $$;
create or replace function private.om_validate_r3()
returns trigger language plpgsql set search_path = '' as $$
declare msg text;
begin
  if current_user <> 'authenticated' then return new; end if;
  msg := private.om_check_r3(tg_table_name, to_jsonb(new));
  if msg is not null and (tg_op = 'INSERT' or msg is distinct from private.om_check_r3(tg_table_name, to_jsonb(old))) then
    raise exception '%', msg using errcode = '23514';
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['permits','vendor_contracts','rent_payments','work_orders'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_validate', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function private.om_validate_r3()', t || '_validate', t);
    -- change history (round 2) when installed
    if to_regprocedure('private.om_audit()') is not null then
      execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
      execute format('create trigger %I after update or delete on public.%I for each row execute function private.om_audit()', t || '_audit', t);
    end if;
    -- realtime
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
       and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------- documents bucket
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('docs', 'docs', true, 10485760, array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do update
  set public = true, file_size_limit = 10485760, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists "docs upload by members" on storage.objects;
create policy "docs upload by members" on storage.objects for insert to authenticated
  with check ( bucket_id = 'docs' and (select private.r3_role_in(array['Owner','Sales','Accounts']))
               and (storage.foldername(name))[1] = (select auth.uid())::text );
drop policy if exists "docs manage by owner" on storage.objects;
create policy "docs manage by owner" on storage.objects for all to authenticated
  using      ( bucket_id = 'docs' and (select private.app_role()) = 'Owner' )
  with check ( bucket_id = 'docs' and (select private.app_role()) = 'Owner' );

-- ---------------------------------------------------------------- backups
-- (only when 20261205000001_backups.sql is installed)
do $do$
begin
  if to_regclass('backups.snapshots') is null then return; end if;

  -- every snapshot also carries the new tables
  create or replace function backups.r3_snapshot_tables()
  returns trigger language plpgsql security definer set search_path = '' as $f$
  declare t text; v_rows jsonb;
  begin
    foreach t in array array['permits','vendor_contracts','rent_payments','work_orders'] loop
      if to_regclass('public.' || t) is not null and not (new.payload ? t) then
        execute format('select coalesce(jsonb_agg(to_jsonb(x) order by x.id), ''[]''::jsonb) from public.%I x', t) into v_rows;
        new.payload := new.payload || jsonb_build_object(t, v_rows);
        new.counts  := new.counts  || jsonb_build_object(t, jsonb_array_length(v_rows));
      end if;
    end loop;
    return new;
  end $f$;
  revoke execute on function backups.r3_snapshot_tables() from public, anon, authenticated;
  drop trigger if exists snapshots_round3_tables on backups.snapshots;
  create trigger snapshots_round3_tables before insert on backups.snapshots for each row execute function backups.r3_snapshot_tables();

  -- keep the original restore functions as *_base and wrap them
  if to_regprocedure('backups.restore_snapshot_base(bigint, text[])') is null then
    alter function backups.restore_snapshot(bigint, text[]) rename to restore_snapshot_base;
  end if;
  if to_regprocedure('backups.restore_app_backup_base(jsonb)') is null then
    alter function backups.restore_app_backup(jsonb) rename to restore_app_backup_base;
  end if;
end $do$;

do $do$
begin
  if to_regclass('backups.snapshots') is null then return; end if;

  create or replace function backups.restore_snapshot(p_id bigint, p_tables text[] default null)
  returns jsonb language plpgsql security definer set search_path = '' as $f$
  declare v_payload jsonb; v_done jsonb; t text; n bigint;
  begin
    select payload into v_payload from backups.snapshots where id = p_id;
    if v_payload is null then raise exception 'snapshot % not found', p_id; end if;
    v_done := backups.restore_snapshot_base(p_id, p_tables);  -- takes the safety snapshot
    foreach t in array array['permits','vendor_contracts','rent_payments','work_orders'] loop
      continue when p_tables is not null and not (t = any (p_tables));
      continue when not (v_payload ? t);
      execute format('delete from public.%I', t);
      execute format('insert into public.%I select * from jsonb_populate_recordset(null::public.%I, $1)', t, t) using v_payload -> t;
      get diagnostics n = row_count;
      v_done := v_done || jsonb_build_object(t, n);
    end loop;
    return v_done;
  end $f$;
  revoke execute on function backups.restore_snapshot(bigint, text[]) from public, anon, authenticated;
  revoke execute on function backups.restore_snapshot_base(bigint, text[]) from public, anon, authenticated;

  -- the app's "Download backup" file: entries with t = k / v / g / w go to the new tables
  create or replace function backups.restore_app_backup(p_backup jsonb)
  returns jsonb language plpgsql security definer set search_path = '' as $f$
  declare
    v_done jsonb; e jsonb; m jsonb; v_row jsonb; v_extra jsonb; k text; t text; n bigint;
    v_map jsonb := '{
      "k": {"table": "permits", "cols": {"s":"site_id","kind":"kind","no":"permit_no","auth":"authority","sd":"start_date","ed":"expiry_date","fee":"fee","doc":"document_url","note":"note"}},
      "v": {"table": "vendor_contracts", "cols": {"s":"site_id","ven":"vendor","sd":"start_date","ed":"end_date","rent":"rent_amount","fq":"rent_frequency","esc":"escalation_pct","escm":"escalation_every_months","doc":"document_url","note":"note"}},
      "g": {"table": "rent_payments", "cols": {"c":"contract_id","s":"site_id","due":"due_on","d":"paid_on","a":"amount","ref":"reference","note":"note"}},
      "w": {"table": "work_orders", "cols": {"s":"site_id","kind":"kind","ti":"title","to":"assignee_id","ton":"assignee_name","due":"due_date","st":"status","note":"notes","bf":"before_url","af":"after_url","done":"done_at"}}
    }'::jsonb;
  begin
    v_done := backups.restore_app_backup_base(p_backup);  -- checks the file, takes the safety snapshot
    -- rent payments / work orders first: nothing references them
    delete from public.rent_payments; delete from public.work_orders;
    delete from public.permits; delete from public.vendor_contracts;
    for e in select x from jsonb_array_elements(p_backup -> 'entries') x where x ->> 't' in ('k','v','g','w') loop
      m := v_map -> (e ->> 't');
      v_row := jsonb_build_object('id', coalesce(e ->> 'id', gen_random_uuid()::text));
      v_extra := '{}'::jsonb;
      for k in select jsonb_object_keys(e) loop
        continue when k in ('t', 'id');
        if (m -> 'cols') ? k then v_row := v_row || jsonb_build_object(m -> 'cols' ->> k, e -> k);
        else v_extra := v_extra || jsonb_build_object(k, e -> k); end if;
      end loop;
      if v_row ? 'assignee_id' and not exists (select 1 from public.profiles p where p.id::text = v_row ->> 'assignee_id') then
        v_extra := v_extra || jsonb_build_object('to', v_row -> 'assignee_id'); v_row := v_row - 'assignee_id';
      end if;
      -- the file keeps the app's order: give rows increasing creation times
      v_row := v_row || jsonb_build_object('extra', v_extra, 'created_at', clock_timestamp(), 'updated_at', clock_timestamp());
      if m ->> 'table' = 'work_orders' and not (v_row ? 'status') then v_row := v_row || '{"status":"Open"}'; end if;
      begin
        execute format('insert into public.%I select * from jsonb_populate_record(null::public.%I, $1)', m ->> 'table', m ->> 'table') using v_row;
      exception when others then
        -- a value that does not fit its column: keep the whole record in "extra"
        execute format('insert into public.%I (id, extra%s) values ($1, $2%s)', m ->> 'table',
                       case when m ->> 'table' = 'work_orders' then ', status' else '' end,
                       case when m ->> 'table' = 'work_orders' then ', ''Open''' else '' end)
          using v_row ->> 'id', (e - 't' - 'id');
      end;
    end loop;
    foreach t in array array['permits','vendor_contracts','rent_payments','work_orders'] loop
      execute format('select count(*) from public.%I', t) into n;
      v_done := v_done || jsonb_build_object(t, n);
    end loop;
    return v_done;
  end $f$;
  revoke execute on function backups.restore_app_backup(jsonb) from public, anon, authenticated;
  revoke execute on function backups.restore_app_backup_base(jsonb) from public, anon, authenticated;
end $do$;

revoke execute on all functions in schema private from public, anon;
grant  execute on all functions in schema private to authenticated;
