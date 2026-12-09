-- Undo 20261208000000_features.sql. Run in the Supabase SQL editor.
-- The values in the new columns are copied back into each row's "extra" jsonb
-- (keys st, ps, by, up, vby, vat, rn) before the columns are dropped, so an app
-- version without the columns still shows them and re-applying the migration
-- moves them back. Latitude / longitude existed before and are kept.
begin;
drop trigger if exists field_proofs_review_guard on public.field_proofs;
drop trigger if exists sites_status_promote on public.sites;

do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sites' and column_name = 'site_status') then
    execute $q$ update public.sites set extra = extra || jsonb_build_object('st', site_status) where site_status is not null $q$;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'field_proofs' and column_name = 'status') then
    execute $q$ update public.field_proofs set extra = extra || jsonb_strip_nulls(jsonb_build_object(
      'ps', status, 'by', uploader_name,
      'up', case when uploaded_at is not null then private.om_js_iso(uploaded_at) end,
      'vby', verified_by::text,
      'vat', case when verified_at is not null then private.om_js_iso(verified_at) end,
      'rn', review_note)) $q$;
  end if;
end $$;

alter table public.sites drop constraint if exists sites_site_status_check;
alter table public.sites drop constraint if exists sites_latlng_check;
alter table public.sites drop column if exists site_status;
alter table public.field_proofs drop constraint if exists field_proofs_status_check;
drop index if exists public.field_proofs_site_date_idx;
alter table public.field_proofs drop column if exists status;
alter table public.field_proofs drop column if exists verified_by;
alter table public.field_proofs drop column if exists verified_at;
alter table public.field_proofs drop column if exists review_note;
alter table public.field_proofs drop column if exists uploader_name;
alter table public.field_proofs drop column if exists uploaded_at;
drop function if exists private.field_proof_guard();
drop function if exists private.site_status_promote();
commit;
notify pgrst, 'reload schema';
