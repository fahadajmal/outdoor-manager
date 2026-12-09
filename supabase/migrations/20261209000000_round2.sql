-- Outdoor Manager round 2: change history, server-side input checks, booking
-- overlap blocking, unique invoice numbers, agency / brand / dates / FOC days on
-- bookings and quotes, and the financial-year first month.
-- Idempotent: safe to run more than once. Run in the Supabase SQL editor AFTER
-- 20261208000000_features.sql. Undo with supabase/rollback/20261209000000_round2_down.sql.
--
-- What it does
--   audit_log (new table)   one row per changed or deleted record: who, when,
--                           table, row id, and either the changed fields
--                           {"column": {"old": .., "new": ..}} or the full
--                           deleted row. Written only by triggers; only the
--                           Owner can read it; nobody can edit or delete it
--                           through the API.
--   input checks            a trigger on every data table rejects bad values
--                           (missing site / client, months < 1, negative
--                           amounts, end date before start date, ...) with a
--                           readable message.
--   booking overlaps        a trigger rejects a booking whose dates overlap
--                           another booking of the same site (dates when given,
--                           otherwise the booked months).
--   invoice numbers         invoice_numbers (new table) + om_assign_invoice_numbers()
--                           hand out INV-YYMM-00001 style numbers that never
--                           repeat; a receivable cannot reuse a number.
--   bookings, quotes        + agency, brand, start_date, end_date, foc_days
--   settings                + fiscal_year_start (1-12, month the financial year starts)
--
-- Rows written from the SQL editor or by the backup restore functions skip the
-- input / overlap checks (so an old backup always restores), and existing rows
-- are not re-checked (an edit is refused only when it adds a problem). Run the
-- "existing problems" queries at the end to list them.
begin;

-- ---------------------------------------------------------------- new columns
alter table public.bookings add column if not exists agency text;
alter table public.bookings add column if not exists brand text;
alter table public.bookings add column if not exists start_date date;
alter table public.bookings add column if not exists end_date date;
alter table public.bookings add column if not exists foc_days integer;
alter table public.quotes add column if not exists agency text;
alter table public.quotes add column if not exists brand text;
alter table public.quotes add column if not exists start_date date;
alter table public.quotes add column if not exists end_date date;
alter table public.quotes add column if not exists foc_days integer;
alter table public.settings add column if not exists fiscal_year_start integer;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'bookings_dates_check') then
    alter table public.bookings add constraint bookings_dates_check check (end_date is null or start_date is null or end_date >= start_date);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'bookings_foc_check') then
    alter table public.bookings add constraint bookings_foc_check check (foc_days is null or foc_days >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'quotes_dates_check') then
    alter table public.quotes add constraint quotes_dates_check check (end_date is null or start_date is null or end_date >= start_date);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'quotes_foc_check') then
    alter table public.quotes add constraint quotes_foc_check check (foc_days is null or foc_days >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'settings_fiscal_year_start_check') then
    alter table public.settings add constraint settings_fiscal_year_start_check check (fiscal_year_start is null or fiscal_year_start between 1 and 12);
  end if;
end $$;

-- Values the app kept in "extra" while this migration was not applied
-- (keys ag, br, sd, ed, foc on bookings / quotes, fy on settings) move into the columns.
create or replace function private.round2_promote()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'settings' then
    if new.extra ? 'fy' then
      if new.fiscal_year_start is null and (new.extra ->> 'fy') ~ '^([1-9]|1[0-2])$' then new.fiscal_year_start := (new.extra ->> 'fy')::integer; end if;
      new.extra := new.extra - 'fy';
    end if;
    return new;
  end if;
  if new.extra ?| array['ag', 'br', 'sd', 'ed', 'foc'] then
    if new.agency is null and jsonb_typeof(new.extra -> 'ag') = 'string' then new.agency := left(new.extra ->> 'ag', 200); end if;
    if new.brand is null and jsonb_typeof(new.extra -> 'br') = 'string' then new.brand := left(new.extra ->> 'br', 200); end if;
    if new.start_date is null and private.om_is_date(new.extra ->> 'sd') then new.start_date := (new.extra ->> 'sd')::date; end if;
    if new.end_date is null and private.om_is_date(new.extra ->> 'ed') then new.end_date := (new.extra ->> 'ed')::date; end if;
    if new.foc_days is null and (new.extra ->> 'foc') ~ '^\d{1,4}$' then new.foc_days := (new.extra ->> 'foc')::integer; end if;
    if new.start_date is not null and new.end_date is not null and new.end_date < new.start_date then new.end_date := null; end if;
    new.extra := new.extra - 'ag' - 'br' - 'sd' - 'ed' - 'foc';
  end if;
  return new;
end $$;
drop trigger if exists bookings_round2_promote on public.bookings;
create trigger bookings_round2_promote before insert or update on public.bookings for each row execute function private.round2_promote();
drop trigger if exists quotes_round2_promote on public.quotes;
create trigger quotes_round2_promote before insert or update on public.quotes for each row execute function private.round2_promote();
drop trigger if exists settings_round2_promote on public.settings;
create trigger settings_round2_promote before insert or update on public.settings for each row execute function private.round2_promote();

-- ---------------------------------------------------------------- change history
create table if not exists public.audit_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor_id    uuid,
  actor_name  text,
  table_name  text not null,
  row_id      text,
  op          text not null check (op in ('UPDATE', 'DELETE')),
  changes     jsonb,   -- UPDATE: {"column": {"old": .., "new": ..}}; keys inside "extra" appear as "extra.key"
  old_row     jsonb    -- DELETE: the whole row as it was
);
create index if not exists audit_log_at_idx on public.audit_log (at desc);
create index if not exists audit_log_row_idx on public.audit_log (table_name, row_id);
alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;
drop policy if exists audit_log_select on public.audit_log;
create policy audit_log_select on public.audit_log for select to authenticated using ( (select private.app_role()) = 'Owner' );

create or replace function private.om_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_changes jsonb;
  v_name text;
begin
  if v_uid is null then return null; end if;  -- SQL editor, scheduled jobs: not user actions
  select coalesce(nullif(p.name, ''), p.email) into v_name from public.profiles p where p.id = v_uid;
  if tg_op = 'DELETE' then
    insert into public.audit_log (actor_id, actor_name, table_name, row_id, op, old_row)
    values (v_uid, v_name, tg_table_name, old.id::text, 'DELETE', to_jsonb(old) - 'created_by' - 'updated_at');
    return null;
  end if;
  select jsonb_object_agg(k, jsonb_build_object('old', ov, 'new', nv)) into v_changes from (
    select coalesce(n.key, o.key) k, o.value ov, n.value nv
      from jsonb_each(to_jsonb(new) - 'extra' - 'updated_at' - 'created_at' - 'created_by') n
      full join jsonb_each(to_jsonb(old) - 'extra' - 'updated_at' - 'created_at' - 'created_by') o on o.key = n.key
     where n.value is distinct from o.value
    union all
    select 'extra.' || coalesce(n.key, o.key), o.value, n.value
      from jsonb_each(coalesce(to_jsonb(new) -> 'extra', '{}'::jsonb)) n
      full join jsonb_each(coalesce(to_jsonb(old) -> 'extra', '{}'::jsonb)) o on o.key = n.key
     where n.value is distinct from o.value
  ) d;
  if v_changes is null then return null; end if;  -- nothing really changed
  insert into public.audit_log (actor_id, actor_name, table_name, row_id, op, changes)
  values (v_uid, v_name, tg_table_name, new.id::text, 'UPDATE', v_changes);
  return null;
end $$;
revoke execute on function private.om_audit() from public, anon, authenticated;
do $$
declare t text;
begin
  foreach t in array array['sites','bookings','holds','quotes','payments','expenses','receivables','invoice_payments','field_proofs','clients','settings'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('create trigger %I after update or delete on public.%I for each row execute function private.om_audit()', t || '_audit', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- input checks
-- private.om_check returns the first problem with a row (or null). The trigger
-- rejects a new row with a problem, and an update that introduces one; an
-- update of an old row that already had the same problem is let through, so
-- existing data never becomes uneditable.
create or replace function private.om_check(p_table text, j jsonb)
returns text language plpgsql stable set search_path = '' as $$
declare
  l text := initcap(replace(rtrim(p_table, 's'), '_', ' '));
  v_days integer;
  num numeric;
begin
  -- shared rules: no negative money, sensible month counts, dates in order
  if coalesce((j ->> 'months')::numeric, 1) < 1 then return l || ': months must be at least 1.'; end if;
  if coalesce((j ->> 'months')::numeric, 1) > 120 then return l || ': months must be 120 or fewer.'; end if;
  if coalesce((j ->> 'start_month_index')::numeric, 0) < 0 or coalesce((j ->> 'month_index')::numeric, 0) < 0 then
    return l || ': the month is before the first tracked month.';
  end if;
  if j ? 'start_date' then
    if ((j ->> 'start_date') is null) <> ((j ->> 'end_date') is null) then return l || ': give both a start and an end date, or neither.'; end if;
    if (j ->> 'end_date')::date < (j ->> 'start_date')::date then return l || ': the end date is before the start date.'; end if;
  end if;
  if coalesce((j ->> 'foc_days')::numeric, 0) < 0 then return l || ': FOC days cannot be negative.'; end if;
  if (j ->> 'start_date') is not null and (j ->> 'foc_days') is not null then
    v_days := (j ->> 'end_date')::date - (j ->> 'start_date')::date + 1;
    if (j ->> 'foc_days')::integer > v_days then
      return format('%s: FOC days (%s) are more than the %s days booked.', l, j ->> 'foc_days', v_days);
    end if;
  end if;
  num := least(coalesce((j ->> 'monthly_amount')::numeric, 0), coalesce((j ->> 'amount')::numeric, 0), coalesce((j ->> 'total_price')::numeric, 0),
               coalesce((j ->> 'received')::numeric, 0), coalesce((j ->> 'list_rate')::numeric, 0), coalesce((j ->> 'min_rate')::numeric, 0),
               coalesce((j ->> 'monthly_cost')::numeric, 0));
  if num < 0 then return l || ': amounts cannot be negative.'; end if;

  case p_table
    when 'bookings', 'holds' then
      if nullif(btrim(coalesce(j ->> 'site_id', '')), '') is null then return l || ': choose a site.'; end if;
      if nullif(btrim(coalesce(j ->> 'client_name', '')), '') is null then return l || ': enter a client.'; end if;
      if (j ->> 'months') is null or (j ->> 'start_month_index') is null then return l || ': choose the start month and number of months.'; end if;
      if p_table = 'bookings' and (j ->> 'monthly_amount') is null then return 'Booking: enter the monthly amount.'; end if;
    when 'quotes' then
      if nullif(btrim(coalesce(j ->> 'client_name', '')), '') is null then return 'Quote: enter a client.'; end if;
      if coalesce((j ->> 'discount_pct')::numeric, 0) not between 0 and 100 then return 'Quote: the discount must be between 0 and 100%.'; end if;
    when 'sites' then
      if nullif(btrim(coalesce(j ->> 'name', '')), '') is null then return 'Site: enter a name.'; end if;
      if (j ->> 'company_share') is not null and (j ->> 'company_share')::numeric not between 0.01 and 1 then return 'Site: the company share must be between 1% and 100%.'; end if;
      if coalesce((j ->> 'faces')::numeric, 1) < 1 then return 'Site: faces must be at least 1.'; end if;
    when 'expenses', 'payments' then
      if (j ->> 'amount') is null then return l || ': enter the amount.'; end if;
    when 'receivables' then
      if (j ->> 'amount') is null then return 'Receivable: enter the amount.'; end if;
      if coalesce((j ->> 'received')::numeric, 0) > (j ->> 'amount')::numeric then return 'Receivable: received is more than the amount.'; end if;
    when 'settings' then
      if coalesce((j ->> 'tax_pct')::numeric, 0) not between 0 and 100 then return 'Settings: tax must be between 0 and 100%.'; end if;
      if coalesce((j ->> 'target_margin_pct')::numeric, 0) < 0 or coalesce((j ->> 'target_margin_pct')::numeric, 0) >= 100 then return 'Settings: the target margin must be from 0 to 99%.'; end if;
      if (j ->> 'start_month') is not null and (j ->> 'start_month') !~ '^\d{4}-(0[1-9]|1[0-2])$' then return 'Settings: the first tracked month must look like 2026-10.'; end if;
    else null;
  end case;
  return null;
end $$;

-- SECURITY INVOKER on purpose: inside the restore functions (security definer)
-- and in the SQL editor current_user is not "authenticated", so they are skipped.
create or replace function private.om_validate()
returns trigger language plpgsql set search_path = '' as $$
declare msg text;
begin
  if current_user <> 'authenticated' then return new; end if;
  msg := private.om_check(tg_table_name, to_jsonb(new));
  if msg is not null and (tg_op = 'INSERT' or msg is distinct from private.om_check(tg_table_name, to_jsonb(old))) then
    raise exception '%', msg using errcode = '23514';
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['sites','bookings','holds','quotes','payments','expenses','receivables','settings'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_validate', t);
    -- name sorts after *_round2_promote and *_stamp_* so it sees the final values
    execute format('create trigger %I before insert or update on public.%I for each row execute function private.om_validate()', t || '_validate', t);
  end loop;
end $$;

-- ---------------------------------------------------------------- booking overlaps
-- Effective dates of a booking: start_date..end_date when set, otherwise the
-- whole booked months counted from settings.start_month (default 2026-10).
create or replace function private.om_booking_range(p_start date, p_end date, p_month integer, p_months integer)
returns daterange language sql stable set search_path = '' as $$
  select case
    when p_start is not null then daterange(p_start, coalesce(p_end, p_start), '[]')
    when p_month is null or p_months is null or p_months < 1 then null
    else (select daterange((b + make_interval(months => p_month))::date, (b + make_interval(months => p_month + p_months))::date, '[)')
            from (select coalesce((select to_date(s.start_month, 'YYYY-MM') from public.settings s where s.id = 'cfg' and s.start_month ~ '^\d{4}-(0[1-9]|1[0-2])$'), date '2026-10-01') b) x)
  end
$$;

create or replace function private.om_booking_overlap()
returns trigger language plpgsql set search_path = '' as $$
declare
  r daterange;
  c record;
begin
  if current_user <> 'authenticated' then return new; end if;
  if tg_op = 'UPDATE' and new.site_id is not distinct from old.site_id and new.start_date is not distinct from old.start_date
     and new.end_date is not distinct from old.end_date and new.start_month_index is not distinct from old.start_month_index
     and new.months is not distinct from old.months then
    return new;  -- dates unchanged (for example only the amount was edited)
  end if;
  r := private.om_booking_range(new.start_date, new.end_date, new.start_month_index, new.months);
  if r is null or new.site_id is null then return new; end if;
  perform pg_advisory_xact_lock(7101, hashtext(new.site_id));  -- two people booking the same site at once
  select b.client_name, lower(x.rg) f, upper(x.rg) - 1 t into c
    from public.bookings b
    cross join lateral (select private.om_booking_range(b.start_date, b.end_date, b.start_month_index, b.months) rg) x
   where b.site_id = new.site_id and b.id <> new.id and x.rg && r
   order by lower(x.rg) limit 1;
  if found then
    raise exception 'This site is already booked by % from % to %. Pick other dates or another site.',
      coalesce(nullif(c.client_name, ''), 'another client'), to_char(c.f, 'DD Mon YYYY'), to_char(c.t, 'DD Mon YYYY')
      using errcode = '23P01';
  end if;
  return new;
end $$;
drop trigger if exists bookings_validate_overlap on public.bookings;
-- name sorts after bookings_validate, so input checks run first
create trigger bookings_validate_overlap before insert or update on public.bookings for each row execute function private.om_booking_overlap();

-- ---------------------------------------------------------------- invoice numbers
create sequence if not exists public.invoice_no_seq;
create table if not exists public.invoice_numbers (
  invoice_key text primary key,          -- '<site id>|YYYY-MM' (calendar month, so it survives a change of first month)
  invoice_no  text not null unique,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);
alter table public.invoice_numbers enable row level security;
revoke all on public.invoice_numbers from anon, authenticated;
revoke all on sequence public.invoice_no_seq from anon, authenticated;
grant select on public.invoice_numbers to authenticated;
drop policy if exists invoice_numbers_select on public.invoice_numbers;
create policy invoice_numbers_select on public.invoice_numbers for select to authenticated using ( (select private.is_member()) );

-- Numbers for the given invoice keys; missing ones are created (Owner and Accounts only).
create or replace function public.om_assign_invoice_numbers(p_keys text[])
returns table (invoice_key text, invoice_no text)
language plpgsql security definer set search_path = '' as $$
declare
  k text;
  v_no text;
begin
  if not coalesce((select private.app_role()) in ('Owner', 'Accounts'), false) then
    raise exception 'Only the Owner or Accounts can issue invoice numbers.' using errcode = '42501';
  end if;
  if coalesce(array_length(p_keys, 1), 0) > 1000 then raise exception 'Too many invoices at once.' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(7102);
  foreach k in array coalesce(p_keys, '{}') loop
    if k !~ '^[^|]{1,200}\|\d{4}-(0[1-9]|1[0-2])$' then raise exception 'Bad invoice key %', k using errcode = '22023'; end if;
    if exists (select 1 from public.invoice_numbers n where n.invoice_key = k) then continue; end if;
    loop
      v_no := 'INV-' || substr(split_part(k, '|', 2), 3, 2) || substr(split_part(k, '|', 2), 6, 2) || '-' || lpad(nextval('public.invoice_no_seq')::text, 5, '0');
      exit when not exists (select 1 from public.invoice_numbers n where n.invoice_no = v_no)
            and not exists (select 1 from public.receivables r where lower(btrim(r.invoice_no)) = lower(v_no));
    end loop;
    insert into public.invoice_numbers (invoice_key, invoice_no) values (k, v_no);
  end loop;
  return query select n.invoice_key, n.invoice_no from public.invoice_numbers n where n.invoice_key = any (p_keys);
end $$;
revoke execute on function public.om_assign_invoice_numbers(text[]) from public, anon;
grant execute on function public.om_assign_invoice_numbers(text[]) to authenticated;

-- A receivable cannot reuse another receivable's (or an issued) invoice number.
create or replace function private.om_receivable_invoice_unique()
returns trigger language plpgsql set search_path = '' as $$
declare v text := lower(btrim(coalesce(new.invoice_no, '')));
begin
  if current_user <> 'authenticated' or v = '' then return new; end if;  -- SQL editor / restore functions keep their data
  if tg_op = 'UPDATE' and lower(btrim(coalesce(old.invoice_no, ''))) = v then return new; end if;
  perform pg_advisory_xact_lock(7103);
  if exists (select 1 from public.receivables r where lower(btrim(r.invoice_no)) = v and r.id <> new.id)
     or exists (select 1 from public.invoice_numbers n where lower(n.invoice_no) = v) then
    raise exception 'Invoice number % is already used. Each invoice number must be unique.', btrim(new.invoice_no) using errcode = '23505';
  end if;
  return new;
end $$;
revoke execute on function private.om_receivable_invoice_unique() from public, anon;
grant execute on function private.om_receivable_invoice_unique() to authenticated;
drop trigger if exists receivables_invoice_unique on public.receivables;
create trigger receivables_invoice_unique before insert or update on public.receivables for each row execute function private.om_receivable_invoice_unique();

revoke execute on function private.round2_promote(), private.om_validate(), private.om_booking_overlap() from public, anon;
grant execute on function private.om_validate(), private.om_check(text, jsonb), private.om_booking_overlap(), private.om_booking_range(date, date, integer, integer) to authenticated;

-- ---------------------------------------------------------------- move old "extra" values into the new columns
update public.bookings set extra = extra where extra ?| array['ag', 'br', 'sd', 'ed', 'foc'];
update public.quotes set extra = extra where extra ?| array['ag', 'br', 'sd', 'ed', 'foc'];
update public.settings set extra = extra where extra ? 'fy';

-- realtime for the change history (the Owner's activity view updates live)
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'audit_log') then
    alter publication supabase_realtime add table public.audit_log;
  end if;
end $$;

-- ---------------------------------------------------------------- change history: 12-month retention (no pg_cron)
-- Change-history rows older than 12 months are deleted automatically, at most
-- once a day, piggybacked on work the database already does:
--   * every new change-history row (someone changed or deleted a record);
--   * every scheduled monthly snapshot (row in backups.snapshots, taken by the
--     keep-alive / pg_cron; attached only when the backups migration is installed).
-- private.audit_maintenance remembers the last trim so the check is one index
-- lookup; a trim that fails (for example lock timeout) never fails the user's save.
create table if not exists private.audit_maintenance (
  id          boolean primary key default true check (id),
  last_prune  timestamptz,
  last_rows   integer
);
insert into private.audit_maintenance (id) values (true) on conflict do nothing;
revoke all on private.audit_maintenance from public, anon, authenticated;

create or replace function private.om_audit_prune(p_force boolean default false)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_last timestamptz; v_n integer := 0;
begin
  if not pg_try_advisory_xact_lock(7105) then return 0; end if;  -- another trim is running
  select last_prune into v_last from private.audit_maintenance where id;
  if not p_force and v_last is not null and v_last > now() - interval '1 day' then return 0; end if;
  delete from public.audit_log where at < now() - interval '12 months';
  get diagnostics v_n = row_count;
  update private.audit_maintenance set last_prune = now(), last_rows = v_n where id;
  return v_n;
end $$;
revoke execute on function private.om_audit_prune(boolean) from public, anon, authenticated;

create or replace function private.om_audit_prune_trg()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    perform private.om_audit_prune(false);
  exception when others then
    null;  -- housekeeping must never block a save
  end;
  return null;
end $$;
revoke execute on function private.om_audit_prune_trg() from public, anon, authenticated;
drop trigger if exists audit_log_prune on public.audit_log;
create trigger audit_log_prune after insert on public.audit_log
  for each statement execute function private.om_audit_prune_trg();
do $$ begin
  if to_regclass('backups.snapshots') is not null then
    drop trigger if exists snapshots_audit_prune on backups.snapshots;
    create trigger snapshots_audit_prune after insert on backups.snapshots
      for each statement execute function private.om_audit_prune_trg();
  end if;
end $$;
select private.om_audit_prune(true);  -- trim once when the migration runs

commit;

notify pgrst, 'reload schema';

-- ---------------------------------------------------------------- existing problems (read-only, optional)
-- Bookings that already overlap (created before this migration):
--   select a.id, b.id, a.site_id, a.client_name, b.client_name
--     from public.bookings a join public.bookings b on a.site_id = b.site_id and a.id < b.id
--    where private.om_booking_range(a.start_date, a.end_date, a.start_month_index, a.months)
--       && private.om_booking_range(b.start_date, b.end_date, b.start_month_index, b.months);
-- Receivables sharing an invoice number:
--   select lower(btrim(invoice_no)), count(*) from public.receivables
--    where coalesce(btrim(invoice_no), '') <> '' group by 1 having count(*) > 1;
