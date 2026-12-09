-- Undo supabase/migrations/20261209000000_round2.sql.
-- WARNING: drops the change history (audit_log), the issued invoice numbers and
-- the columns agency, brand, start_date, end_date, foc_days (bookings, quotes)
-- and fiscal_year_start (settings). Their values are first copied into each
-- row's "extra" column (keys ag, br, sd, ed, foc, fy), which is where the app
-- keeps them when the migration is not applied, so no booking data is lost.
-- Take a backup (Reports -> Export all data) before running it.
begin;

do $$
declare t text;
begin
  foreach t in array array['sites','bookings','holds','quotes','payments','expenses','receivables','invoice_payments','field_proofs','clients','settings'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_audit', t);
    execute format('drop trigger if exists %I on public.%I', t || '_validate', t);
  end loop;
end $$;
drop trigger if exists bookings_validate_overlap on public.bookings;
drop trigger if exists receivables_invoice_unique on public.receivables;
drop trigger if exists bookings_round2_promote on public.bookings;
drop trigger if exists quotes_round2_promote on public.quotes;
drop trigger if exists settings_round2_promote on public.settings;

-- keep the values in "extra"
do $$
declare t text;
begin
  foreach t in array array['bookings', 'quotes'] loop
    if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = t and column_name = 'foc_days') then
      execute format($f$update public.%I set extra = extra || jsonb_strip_nulls(jsonb_build_object(
        'ag', agency, 'br', brand, 'sd', to_char(start_date, 'YYYY-MM-DD'), 'ed', to_char(end_date, 'YYYY-MM-DD'), 'foc', foc_days))
        where coalesce(agency, brand) is not null or start_date is not null or end_date is not null or foc_days is not null$f$, t);
    end if;
  end loop;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'settings' and column_name = 'fiscal_year_start') then
    update public.settings set extra = extra || jsonb_build_object('fy', fiscal_year_start) where fiscal_year_start is not null;
  end if;
end $$;

do $$ begin
  if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'audit_log') then
    alter publication supabase_realtime drop table public.audit_log;
  end if;
end $$;

drop function if exists public.om_assign_invoice_numbers(text[]);
drop table if exists public.invoice_numbers;
drop sequence if exists public.invoice_no_seq;
drop trigger if exists audit_log_prune on public.audit_log;
do $$ begin
  if to_regclass('backups.snapshots') is not null then
    drop trigger if exists snapshots_audit_prune on backups.snapshots;
  end if;
end $$;
drop table if exists public.audit_log;
drop function if exists private.om_audit_prune_trg();
drop function if exists private.om_audit_prune(boolean);
drop table if exists private.audit_maintenance;
drop function if exists private.om_audit();
drop function if exists private.om_validate();
drop function if exists private.om_check(text, jsonb);
drop function if exists private.om_booking_overlap();
drop function if exists private.om_booking_range(date, date, integer, integer);
drop function if exists private.om_receivable_invoice_unique();
drop function if exists private.round2_promote();

alter table public.bookings drop constraint if exists bookings_dates_check, drop constraint if exists bookings_foc_check;
alter table public.quotes drop constraint if exists quotes_dates_check, drop constraint if exists quotes_foc_check;
alter table public.settings drop constraint if exists settings_fiscal_year_start_check;
alter table public.bookings drop column if exists agency, drop column if exists brand, drop column if exists start_date, drop column if exists end_date, drop column if exists foc_days;
alter table public.quotes drop column if exists agency, drop column if exists brand, drop column if exists start_date, drop column if exists end_date, drop column if exists foc_days;
alter table public.settings drop column if exists fiscal_year_start;

commit;

notify pgrst, 'reload schema';
