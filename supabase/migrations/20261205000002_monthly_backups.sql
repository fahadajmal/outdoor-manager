-- =====================================================================
-- Outdoor Manager - monthly in-database snapshots (one newest copy)
--
-- Run AFTER 20261205000001_backups.sql. Safe to re-run.
--
-- * A scheduled copy is taken at most once every 30 days, when the
--   twice-weekly keep-alive (or optional pg_cron) runs.
-- * After a successful scheduled copy, all older snapshots are deleted,
--   so only the newest remains.
-- * A pre-restore safety copy (or a manual snapshot) is kept until the
--   next scheduled copy succeeds; it is not deleted at once.
-- * Keep-alive still only *touches* the database on every call, so the
--   free project does not pause. It just takes a copy less often.
-- * Does not take a snapshot at apply time (the existing newest scheduled
--   copy is kept).
-- =====================================================================
begin;

-- Scheduled (monthly / leftover weekly / installed) copies replace every
-- older snapshot. Safety and manual copies use other reason strings, so
-- they are kept until the next scheduled copy succeeds.
create or replace function backups.take_snapshot(p_reason text default 'manual')
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_payload jsonb := '{}'::jsonb; v_counts jsonb := '{}'::jsonb; t text; v_rows jsonb; v_id bigint;
begin
  foreach t in array array['profiles','sites','bookings','holds','quotes','payments','expenses','receivables','invoice_payments','field_proofs','activity_log','clients','settings'] loop
    if to_regclass('public.' || t) is not null then
      execute format('select coalesce(jsonb_agg(to_jsonb(x) order by x.id), ''[]''::jsonb) from public.%I x', t) into v_rows;
      v_payload := v_payload || jsonb_build_object(t, v_rows);
      v_counts  := v_counts  || jsonb_build_object(t, jsonb_array_length(v_rows));
    end if;
  end loop;
  insert into backups.snapshots (reason, counts, payload) values (p_reason, v_counts, v_payload) returning id into v_id;
  if p_reason = 'installed'
     or p_reason like 'monthly (%'
     or p_reason like 'weekly (%' then
    delete from backups.snapshots where id <> v_id;
  end if;
  return v_id;
end $$;
revoke execute on function backups.take_snapshot(text) from public, anon, authenticated;

-- Take a scheduled copy only if the last scheduled one is at least 30 days old.
-- Not callable with the public key (SQL editor / keep-alive's om_keepalive only).
create or replace function backups.take_monthly_snapshot(p_reason text default 'monthly (keep-alive)')
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_last timestamptz; v_id bigint;
begin
  perform pg_advisory_xact_lock(7002);
  select max(taken_at) into v_last
    from backups.snapshots
   where reason = 'installed'
      or reason like 'monthly (%'
      or reason like 'weekly (%';
  if v_last is null or v_last < now() - interval '30 days' then
    v_id := backups.take_snapshot(coalesce(nullif(trim(p_reason), ''), 'monthly (keep-alive)'));
  end if;
  return v_id;
end $$;
revoke execute on function backups.take_monthly_snapshot(text) from public, anon, authenticated;

create or replace function public.om_keepalive()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_new bigint; v_last timestamptz;
begin
  v_new := backups.take_monthly_snapshot('monthly (keep-alive)');
  select max(taken_at) into v_last
    from backups.snapshots
   where reason = 'installed'
      or reason like 'monthly (%'
      or reason like 'weekly (%';
  return jsonb_build_object('ok', true, 'snapshot_taken', v_new is not null,
                            'last_snapshot', v_last);
end $$;
revoke execute on function public.om_keepalive() from public;
grant execute on function public.om_keepalive() to anon, authenticated;

-- If leftover weekly copies already exist, drop everything older than the
-- newest scheduled one (safety copies taken after it are kept).
delete from backups.snapshots s
where exists (
  select 1 from backups.snapshots k
   where k.reason = 'installed' or k.reason like 'monthly (%' or k.reason like 'weekly (%'
)
and s.taken_at < (
  select max(k.taken_at) from backups.snapshots k
   where k.reason = 'installed' or k.reason like 'monthly (%' or k.reason like 'weekly (%'
);

-- Optional pg_cron: first of the month 21:00 UTC, still gated to every 30 days.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule(jobid) from cron.job
      where jobname in ('outdoor-manager-weekly-snapshot', 'outdoor-manager-monthly-snapshot');
    perform cron.schedule('outdoor-manager-monthly-snapshot', '0 21 1 * *',
                          $c$select backups.take_monthly_snapshot('monthly (pg_cron)')$c$);
    raise notice 'pg_cron found: monthly snapshot scheduled (1st of month, 21:00 UTC)';
  else
    raise notice 'pg_cron not enabled: snapshots are driven by the keep-alive workflow';
  end if;
end $$;

commit;
