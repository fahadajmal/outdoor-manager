-- =====================================================================
-- Outdoor Manager - Supabase schema
-- Run ONCE in: Supabase dashboard -> SQL Editor -> New query -> Run.
-- Safe to re-run (idempotent).
--
-- What it creates
--   * profiles   one row per user, with a role (Owner / Sales / Field / Accounts / Pending)
--   * entries    bookings, holds, quotes, expenses, receivables, sites, proofs, audit log ...
--   * clients    client records
--   * settings   app settings (single row, id = 'cfg')
--   * a public-read 'photos' storage bucket (only signed-in approved users may upload)
--   * Row Level Security on everything, realtime on the data tables
--   * a trigger that makes the FIRST user to sign up the Owner; everyone after
--     that starts as 'Pending' (no access) until the Owner assigns a role.
-- =====================================================================

-- ---------- private helper schema (not exposed through the API) ----------
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- ---------- tables ----------
create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text,
  name       text,
  role       text not null default 'Pending'
             check (role in ('Owner','Sales','Field','Accounts','Pending')),
  created_at timestamptz not null default now()
);

-- The app stores each record as a JSON document; "t" is the record type:
--   b booking, h hold, q quote, s site, y payment, x expense,
--   r receivable, i invoice-paid mark, p field proof, l audit log
create table if not exists public.entries (
  id         text primary key default gen_random_uuid()::text,
  data       jsonb not null default '{}'::jsonb,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists entries_type_idx    on public.entries ((data ->> 't'));
create index if not exists entries_created_idx on public.entries (created_at);

create table if not exists public.clients (
  id         text primary key,            -- slug of the client name
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.settings (
  id         text primary key,            -- 'cfg'
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.entries  enable row level security;
alter table public.clients  enable row level security;
alter table public.settings enable row level security;

-- ---------- helper functions ----------
-- SECURITY DEFINER so policies can read profiles without recursion; they live in
-- the non-exposed "private" schema so they are not callable through the API.
create or replace function private.app_role()
returns text language sql stable security definer set search_path = '' as $$
  select role from public.profiles where id = (select auth.uid())
$$;

create or replace function private.is_member()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select role from public.profiles where id = (select auth.uid()))
                  in ('Owner','Sales','Field','Accounts'), false)
$$;

-- Which record types each role may create / change.
create or replace function private.can_write_entry(t text)
returns boolean language sql stable security definer set search_path = '' as $$
  select case (select role from public.profiles where id = (select auth.uid()))
    when 'Owner'    then true
    when 'Sales'    then t in ('b','h','q','s','y','l')
    when 'Field'    then t in ('p','l')
    when 'Accounts' then t in ('x','r','i','l')
    else false end
$$;

-- Audit-log rows ('l') can only be edited or removed by the Owner.
create or replace function private.can_modify_entry(t text)
returns boolean language sql stable security definer set search_path = '' as $$
  select case
    when t = 'l' then (select role from public.profiles where id = (select auth.uid())) = 'Owner'
    else private.can_write_entry(t) end
$$;

-- Clients and settings: Owner, Sales and Accounts.
create or replace function private.can_write_config()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select role from public.profiles where id = (select auth.uid()))
                  in ('Owner','Sales','Accounts'), false)
$$;

revoke execute on all functions in schema private from public, anon;
grant  execute on all functions in schema private to authenticated;

-- ---------- triggers ----------
-- New signup -> profile. The very first user becomes Owner, later users are Pending.
create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(7001);  -- two simultaneous first signups cannot both be Owner
  insert into public.profiles (id, email, name, role)
  values (
    new.id,
    new.email,
    coalesce(nullif(new.raw_user_meta_data ->> 'name', ''), split_part(coalesce(new.email, ''), '@', 1)),
    case when exists (select 1 from public.profiles) then 'Pending' else 'Owner' end
  )
  on conflict (id) do nothing;
  return new;
end $$;
revoke execute on function private.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Only an Owner may change roles / emails; the last Owner cannot be demoted.
create or replace function private.profiles_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (select auth.uid()) is not null then          -- API calls; the SQL editor (postgres) is exempt
    if private.app_role() is distinct from 'Owner' then
      new.role  := old.role;
      new.email := old.email;
    end if;
  end if;
  if old.role = 'Owner' and new.role <> 'Owner'
     and not exists (select 1 from public.profiles where role = 'Owner' and id <> old.id) then
    raise exception 'There must be at least one Owner';
  end if;
  return new;
end $$;
revoke execute on function private.profiles_guard() from public, anon, authenticated;

drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before update on public.profiles
  for each row execute function private.profiles_guard();

create or replace function private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
revoke execute on function private.touch_updated_at() from public, anon, authenticated;

drop trigger if exists entries_touch  on public.entries;
create trigger entries_touch  before update on public.entries  for each row execute function private.touch_updated_at();
drop trigger if exists clients_touch  on public.clients;
create trigger clients_touch  before update on public.clients  for each row execute function private.touch_updated_at();
drop trigger if exists settings_touch on public.settings;
create trigger settings_touch before update on public.settings for each row execute function private.touch_updated_at();

-- Backfill: if you already had users before running this script.
insert into public.profiles (id, email, name, role)
select u.id, u.email, split_part(coalesce(u.email, ''), '@', 1), 'Pending'
from auth.users u
on conflict (id) do nothing;
update public.profiles set role = 'Owner'
where id = (select id from public.profiles order by created_at, id limit 1)
  and not exists (select 1 from public.profiles where role = 'Owner');

-- ---------- grants (RLS below decides which rows) ----------
revoke all on public.profiles, public.entries, public.clients, public.settings from anon;
grant select, update                 on public.profiles to authenticated;
grant select, insert, update, delete on public.entries  to authenticated;
grant select, insert, update, delete on public.clients  to authenticated;
grant select, insert, update, delete on public.settings to authenticated;

-- ---------- Row Level Security policies ----------
-- profiles: you see your own row; the Owner sees and edits everyone.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using ( id = (select auth.uid()) or (select private.app_role()) = 'Owner' );

drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using      ( id = (select auth.uid()) or (select private.app_role()) = 'Owner' )
  with check ( id = (select auth.uid()) or (select private.app_role()) = 'Owner' );

-- entries: every approved user reads; writes depend on role and record type.
drop policy if exists entries_select on public.entries;
create policy entries_select on public.entries for select to authenticated
  using ( (select private.is_member()) );

drop policy if exists entries_insert on public.entries;
create policy entries_insert on public.entries for insert to authenticated
  with check ( (select private.can_write_entry(data ->> 't')) );

drop policy if exists entries_update on public.entries;
create policy entries_update on public.entries for update to authenticated
  using      ( (select private.can_modify_entry(data ->> 't')) )
  with check ( (select private.can_modify_entry(data ->> 't')) );

drop policy if exists entries_delete on public.entries;
create policy entries_delete on public.entries for delete to authenticated
  using ( (select private.can_modify_entry(data ->> 't')) );

-- clients
drop policy if exists clients_select on public.clients;
create policy clients_select on public.clients for select to authenticated
  using ( (select private.is_member()) );
drop policy if exists clients_insert on public.clients;
create policy clients_insert on public.clients for insert to authenticated
  with check ( (select private.can_write_config()) );
drop policy if exists clients_update on public.clients;
create policy clients_update on public.clients for update to authenticated
  using ( (select private.can_write_config()) ) with check ( (select private.can_write_config()) );
drop policy if exists clients_delete on public.clients;
create policy clients_delete on public.clients for delete to authenticated
  using ( (select private.can_write_config()) );

-- settings
drop policy if exists settings_select on public.settings;
create policy settings_select on public.settings for select to authenticated
  using ( (select private.is_member()) );
drop policy if exists settings_insert on public.settings;
create policy settings_insert on public.settings for insert to authenticated
  with check ( (select private.can_write_config()) );
drop policy if exists settings_update on public.settings;
create policy settings_update on public.settings for update to authenticated
  using ( (select private.can_write_config()) ) with check ( (select private.can_write_config()) );
drop policy if exists settings_delete on public.settings;
create policy settings_delete on public.settings for delete to authenticated
  using ( (select private.app_role()) = 'Owner' );

-- ---------- realtime ----------
do $$
declare t text;
begin
  foreach t in array array['entries','clients','settings'] loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ---------- storage: public-read 'photos' bucket ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', true, 10485760,
        array['image/jpeg','image/png','image/webp','image/gif','image/heic','image/heif'])
on conflict (id) do update
  set public = true, file_size_limit = 10485760,
      allowed_mime_types = excluded.allowed_mime_types;

-- Photos are served by public URL (no policy needed to read them).
-- Upload: any approved user. Replace / delete / list: Owner only.
drop policy if exists "photos upload by members" on storage.objects;
create policy "photos upload by members" on storage.objects for insert to authenticated
  with check ( bucket_id = 'photos' and (select private.is_member()) );

drop policy if exists "photos manage by owner" on storage.objects;
create policy "photos manage by owner" on storage.objects for all to authenticated
  using      ( bucket_id = 'photos' and (select private.app_role()) = 'Owner' )
  with check ( bucket_id = 'photos' and (select private.app_role()) = 'Owner' );
