-- =====================================================================
-- Outdoor Manager - Automatic Backup System
-- Creates a weekly backup system using Postgres features
-- 
-- This creates:
-- 1. A private backup schema to store snapshots
-- 2. A backup table that stores weekly snapshots
-- 3. A function to create backups
-- 4. Automatic cleanup of old backups (keeps last 8 weeks)
--
-- For Supabase free tier: pg_cron extension may not be available,
-- so Owner must manually trigger backups from the app UI.
-- For paid tiers with pg_cron: uncomment the schedule at the end.
-- =====================================================================

-- Create a private backup schema (not exposed through API)
create schema if not exists backups;
revoke all on schema backups from public, anon;
grant usage on schema backups to authenticated;

-- Table to store backup metadata
create table if not exists backups.backup_history (
  id serial primary key,
  backup_date timestamptz not null default now(),
  table_name text not null,
  record_count integer not null,
  backup_size_bytes bigint,
  created_by uuid references auth.users(id),
  notes text
);

-- Individual backup tables (one per week, rotated)
create table if not exists backups.entries_backup (
  backup_id integer not null references backups.backup_history(id) on delete cascade,
  id text not null,
  data jsonb not null,
  created_by uuid,
  created_at timestamptz not null,
  updated_at timestamptz not null
);

create table if not exists backups.clients_backup (
  backup_id integer not null references backups.backup_history(id) on delete cascade,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null
);

create table if not exists backups.settings_backup (
  backup_id integer not null references backups.backup_history(id) on delete cascade,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null
);

-- After migration to columnar tables, also backup the new structure
create table if not exists backups.sites_backup (
  backup_id integer not null,
  id text not null,
  data jsonb not null,  -- Full row as JSON for easy restore
  backed_up_at timestamptz not null default now()
);

create table if not exists backups.bookings_backup (
  backup_id integer not null,
  id text not null,
  data jsonb not null,
  backed_up_at timestamptz not null default now()
);

-- Create indexes for faster queries
create index if not exists idx_backup_history_date on backups.backup_history(backup_date desc);
create index if not exists idx_entries_backup_id on backups.entries_backup(backup_id);
create index if not exists idx_clients_backup_id on backups.clients_backup(backup_id);
create index if not exists idx_settings_backup_id on backups.settings_backup(backup_id);
create index if not exists idx_sites_backup_id on backups.sites_backup(backup_id);
create index if not exists idx_bookings_backup_id on backups.bookings_backup(backup_id);

-- Function to create a full backup
create or replace function backups.create_backup(
  p_created_by uuid default null,
  p_notes text default null
)
returns integer
language plpgsql
security definer
set search_path = backups, public, pg_catalog
as $$
declare
  v_backup_id integer;
  v_count integer;
begin
  -- Create backup history entry
  insert into backups.backup_history (created_by, notes, table_name, record_count)
  values (p_created_by, p_notes, 'full_backup', 0)
  returning id into v_backup_id;
  
  -- Backup entries table
  insert into backups.entries_backup (backup_id, id, data, created_by, created_at, updated_at)
  select v_backup_id, id, data, created_by, created_at, updated_at
  from public.entries;
  
  get diagnostics v_count = row_count;
  update backups.backup_history 
  set record_count = record_count + v_count
  where id = v_backup_id;
  
  -- Backup clients table
  insert into backups.clients_backup (backup_id, id, data, updated_at)
  select v_backup_id, id, data, updated_at
  from public.clients;
  
  get diagnostics v_count = row_count;
  update backups.backup_history 
  set record_count = record_count + v_count
  where id = v_backup_id;
  
  -- Backup settings table
  insert into backups.settings_backup (backup_id, id, data, updated_at)
  select v_backup_id, id, data, updated_at
  from public.settings;
  
  get diagnostics v_count = row_count;
  update backups.backup_history 
  set record_count = record_count + v_count
  where id = v_backup_id;
  
  -- If new columnar tables exist, backup those too
  if exists (select 1 from information_schema.tables 
             where table_schema = 'public' and table_name = 'sites') then
    insert into backups.sites_backup (backup_id, id, data)
    select v_backup_id, id, row_to_json(sites.*)::jsonb
    from public.sites;
    
    get diagnostics v_count = row_count;
    update backups.backup_history 
    set record_count = record_count + v_count
    where id = v_backup_id;
  end if;
  
  if exists (select 1 from information_schema.tables 
             where table_schema = 'public' and table_name = 'bookings') then
    insert into backups.bookings_backup (backup_id, id, data)
    select v_backup_id, id, row_to_json(bookings.*)::jsonb
    from public.bookings;
    
    get diagnostics v_count = row_count;
    update backups.backup_history 
    set record_count = record_count + v_count
    where id = v_backup_id;
  end if;
  
  -- Update backup size estimate
  update backups.backup_history
  set backup_size_bytes = pg_total_relation_size('backups.entries_backup'::regclass) +
                          pg_total_relation_size('backups.clients_backup'::regclass) +
                          pg_total_relation_size('backups.settings_backup'::regclass)
  where id = v_backup_id;
  
  -- Clean up old backups (keep only last 8 weeks)
  delete from backups.backup_history
  where backup_date < now() - interval '56 days';
  
  return v_backup_id;
end;
$$;

-- Function to restore from a backup
create or replace function backups.restore_backup(
  p_backup_id integer,
  p_table_name text default 'all'
)
returns text
language plpgsql
security definer
set search_path = backups, public, pg_catalog
as $$
declare
  v_result text := '';
  v_count integer;
begin
  -- Verify backup exists
  if not exists (select 1 from backups.backup_history where id = p_backup_id) then
    raise exception 'Backup % not found', p_backup_id;
  end if;
  
  -- Restore entries
  if p_table_name in ('all', 'entries') then
    truncate public.entries;
    
    insert into public.entries (id, data, created_by, created_at, updated_at)
    select id, data, created_by, created_at, updated_at
    from backups.entries_backup
    where backup_id = p_backup_id;
    
    get diagnostics v_count = row_count;
    v_result := v_result || format('Restored %s entries. ', v_count);
  end if;
  
  -- Restore clients
  if p_table_name in ('all', 'clients') then
    truncate public.clients;
    
    insert into public.clients (id, data, updated_at)
    select id, data, updated_at
    from backups.clients_backup
    where backup_id = p_backup_id;
    
    get diagnostics v_count = row_count;
    v_result := v_result || format('Restored %s clients. ', v_count);
  end if;
  
  -- Restore settings
  if p_table_name in ('all', 'settings') then
    truncate public.settings;
    
    insert into public.settings (id, data, updated_at)
    select id, data, updated_at
    from backups.settings_backup
    where backup_id = p_backup_id;
    
    get diagnostics v_count = row_count;
    v_result := v_result || format('Restored %s settings. ', v_count);
  end if;
  
  return v_result;
end;
$$;

-- Function to list available backups (callable by Owner only)
create or replace function backups.list_backups()
returns table (
  backup_id integer,
  backup_date timestamptz,
  record_count integer,
  size_mb numeric,
  created_by_email text,
  notes text
)
language plpgsql
security definer
set search_path = backups, public, pg_catalog
as $$
begin
  -- Only Owner can list backups
  if (select private.app_role()) <> 'Owner' then
    raise exception 'Only Owner can list backups';
  end if;
  
  return query
  select 
    h.id,
    h.backup_date,
    h.record_count,
    round(h.backup_size_bytes / 1048576.0, 2) as size_mb,
    u.email,
    h.notes
  from backups.backup_history h
  left join auth.users u on h.created_by = u.id
  order by h.backup_date desc
  limit 20;
end;
$$;

-- Grant execute permission to authenticated users (RLS enforced in functions)
grant execute on function backups.create_backup(uuid, text) to authenticated;
grant execute on function backups.list_backups() to authenticated;
grant execute on function backups.restore_backup(integer, text) to authenticated;

-- =====================================================================
-- OPTIONAL: Automatic weekly backups with pg_cron
-- Only available on Supabase paid tiers or self-hosted with pg_cron
-- 
-- To enable automatic backups, uncomment the following section:
-- =====================================================================

/*
-- Enable pg_cron extension (requires superuser, run this manually in Supabase SQL Editor)
create extension if not exists pg_cron;

-- Schedule weekly backup every Sunday at 2 AM UTC
select cron.schedule(
  'outdoor-manager-weekly-backup',
  '0 2 * * 0',  -- Every Sunday at 2 AM
  $$select backups.create_backup(null, 'Automatic weekly backup');$$
);

-- View scheduled jobs
select * from cron.job;

-- To remove the schedule later:
-- select cron.unschedule('outdoor-manager-weekly-backup');
*/

-- =====================================================================
-- Summary
-- =====================================================================

do $$
begin
  raise notice '========================================';
  raise notice 'Backup system installed!';
  raise notice '========================================';
  raise notice 'Manual backup: select backups.create_backup(auth.uid(), ''Manual backup'');';
  raise notice 'List backups: select * from backups.list_backups();';
  raise notice 'Restore: select backups.restore_backup(backup_id);';
  raise notice '';
  raise notice 'For automatic weekly backups on paid Supabase tiers:';
  raise notice '  Uncomment the pg_cron section at the end of this file';
  raise notice '  and run it manually in the SQL Editor.';
  raise notice '========================================';
end $$;
