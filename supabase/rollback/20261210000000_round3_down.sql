-- Undo supabase/migrations/20261210000000_round3.sql.
-- WARNING: deletes the permits, vendor contracts, rent payments and work orders
-- (download a backup from the Reports tab first). Files already uploaded to the
-- "docs" bucket are kept; the bucket stays but nobody can upload to it any more.
-- The app keeps working without these tables (the Permits & leases and Work orders
-- tabs and their reminders are hidden).

-- restore functions: put the originals back
do $do$
begin
  if to_regprocedure('backups.restore_snapshot_base(bigint, text[])') is not null then
    drop function if exists backups.restore_snapshot(bigint, text[]);
    alter function backups.restore_snapshot_base(bigint, text[]) rename to restore_snapshot;
  end if;
  if to_regprocedure('backups.restore_app_backup_base(jsonb)') is not null then
    drop function if exists backups.restore_app_backup(jsonb);
    alter function backups.restore_app_backup_base(jsonb) rename to restore_app_backup;
  end if;
  if to_regclass('backups.snapshots') is not null then
    drop trigger if exists snapshots_round3_tables on backups.snapshots;
  end if;
end $do$;
drop function if exists backups.r3_snapshot_tables();

drop policy if exists "docs upload by members" on storage.objects;
drop policy if exists "docs manage by owner" on storage.objects;

drop function if exists public.om_field_users();
drop table if exists public.rent_payments;
drop table if exists public.vendor_contracts;
drop table if exists public.permits;
drop table if exists public.work_orders;
drop function if exists private.work_order_guard();
drop function if exists private.r3_profile_name(uuid);
drop function if exists private.om_validate_r3();
drop function if exists private.om_check_r3(text, jsonb);
drop function if exists private.r3_role_in(text[]);
-- change-history rows about the dropped tables stay in audit_log (Owner-only, trimmed after 12 months)
