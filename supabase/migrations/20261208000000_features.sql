-- Outdoor Manager: inventory views, site status, map coordinates and day/night proof review.
-- Idempotent: safe to run more than once. Run in the Supabase SQL editor AFTER
-- 20261205000000_columns.sql, 20261205000001_backups.sql and 20261205000002_monthly_backups.sql.
-- Undo with supabase/rollback/20261208000000_features_down.sql.
--
-- What it does
--   sites:        + site_status ('active' | 'maintenance', null = active)
--                 latitude / longitude already exist; adds range checks.
--   field_proofs: + status ('pending' | 'verified' | 'issue', null = pending)
--                 + verified_by, verified_at, review_note  (set by the Owner)
--                 + uploader_name, uploaded_at             (stamped by the server)
--   A trigger enforces the review rules on top of the existing RLS
--   (Owner + Field may write proofs, everyone else reads):
--     * only the Owner can set status / verified_* / review_note;
--       Field rows always start (and stay) pending, and a new photo on an
--       existing proof sends it back to pending;
--     * uploader_name / uploaded_at come from the signed-in profile and the
--       server clock and cannot be faked;
--     * rows written from the SQL editor or the backup restore functions
--       (no signed-in user) keep their values.
--   Values the app stored in the jsonb "extra" column before this migration
--   (keys st, ps, by, up, vby, vat, rn) are moved into the new columns.
begin;

-- ---------------------------------------------------------------- sites
alter table public.sites add column if not exists site_status text;
alter table public.sites add column if not exists latitude numeric;
alter table public.sites add column if not exists longitude numeric;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'sites_site_status_check') then
    alter table public.sites add constraint sites_site_status_check check (site_status is null or site_status in ('active', 'maintenance'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'sites_latlng_check') then
    alter table public.sites add constraint sites_latlng_check check ((latitude is null or latitude between -90 and 90) and (longitude is null or longitude between -180 and 180)) not valid;
  end if;
end $$;

create or replace function private.site_status_promote()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.extra ? 'st' then
    if new.site_status is null and new.extra ->> 'st' in ('active', 'maintenance') then
      new.site_status := new.extra ->> 'st';
    end if;
    new.extra := new.extra - 'st';
  end if;
  return new;
end $$;
drop trigger if exists sites_status_promote on public.sites;
create trigger sites_status_promote before insert or update on public.sites
  for each row execute function private.site_status_promote();

-- ---------------------------------------------------------------- field proofs
alter table public.field_proofs add column if not exists status text;
alter table public.field_proofs add column if not exists verified_by uuid;
alter table public.field_proofs add column if not exists verified_at timestamptz;
alter table public.field_proofs add column if not exists review_note text;
alter table public.field_proofs add column if not exists uploader_name text;
alter table public.field_proofs add column if not exists uploaded_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'field_proofs_status_check') then
    alter table public.field_proofs add constraint field_proofs_status_check check (status is null or status in ('pending', 'verified', 'issue'));
  end if;
end $$;
create index if not exists field_proofs_site_date_idx on public.field_proofs (site_id, proof_date);

create or replace function private.field_proof_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := (select auth.uid());
  v_owner boolean := coalesce((select private.app_role()) = 'Owner', false);
  v_name text;
begin
  -- 1. values kept in "extra" (written before this migration, or by the backup-file restore)
  if new.extra ?| array['ps', 'by', 'up', 'vby', 'vat', 'rn'] then
    begin
      if new.status is null and new.extra ->> 'ps' in ('pending', 'verified', 'issue') then new.status := new.extra ->> 'ps'; end if;
      if new.uploader_name is null and jsonb_typeof(new.extra -> 'by') = 'string' then new.uploader_name := left(new.extra ->> 'by', 200); end if;
      if new.uploaded_at is null and private.om_is_js_iso(new.extra ->> 'up') then new.uploaded_at := (new.extra ->> 'up')::timestamptz; end if;
      if new.verified_by is null and (new.extra ->> 'vby') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then new.verified_by := (new.extra ->> 'vby')::uuid; end if;
      if new.verified_at is null and private.om_is_js_iso(new.extra ->> 'vat') then new.verified_at := (new.extra ->> 'vat')::timestamptz; end if;
      if new.review_note is null and jsonb_typeof(new.extra -> 'rn') = 'string' then new.review_note := left(new.extra ->> 'rn', 500); end if;
      new.extra := new.extra - 'ps' - 'by' - 'up' - 'vby' - 'vat' - 'rn';
    end;
  end if;
  if new.status = 'pending' then new.status := null; end if; -- null means pending

  -- 2. SQL editor / restore functions: keep values as given
  if v_uid is null then return new; end if;

  select coalesce(nullif(p.name, ''), p.email) into v_name from public.profiles p where p.id = v_uid;

  if tg_op = 'INSERT' then
    new.uploader_name := v_name;
    new.uploaded_at := now();
    if not v_owner then
      new.status := null; new.verified_by := null; new.verified_at := null; new.review_note := null;
    elsif new.status is not null then
      new.verified_by := v_uid; new.verified_at := now();
    else
      new.verified_by := null; new.verified_at := null;
    end if;
    return new;
  end if;

  -- UPDATE
  new.uploader_name := old.uploader_name;
  new.uploaded_at := old.uploaded_at;
  if new.photo_url is distinct from old.photo_url then
    new.uploader_name := v_name;
    new.uploaded_at := now();
  end if;
  if not v_owner then
    if new.photo_url is distinct from old.photo_url then
      new.status := null; new.verified_by := null; new.verified_at := null; new.review_note := null;
    else
      new.status := old.status; new.verified_by := old.verified_by; new.verified_at := old.verified_at; new.review_note := old.review_note;
    end if;
  elsif new.status is distinct from old.status then
    new.verified_by := case when new.status is null then null else v_uid end;
    new.verified_at := case when new.status is null then null else now() end;
  else
    new.verified_by := old.verified_by; new.verified_at := old.verified_at;
  end if;
  return new;
end $$;
revoke execute on function private.field_proof_guard() from public, anon, authenticated;
revoke execute on function private.site_status_promote() from public, anon, authenticated;
drop trigger if exists field_proofs_review_guard on public.field_proofs;
create trigger field_proofs_review_guard before insert or update on public.field_proofs
  for each row execute function private.field_proof_guard();

-- ---------------------------------------------------------------- move old "extra" values into the new columns
update public.sites set extra = extra where extra ? 'st';
update public.field_proofs set extra = extra where extra ?| array['ps', 'by', 'up', 'vby', 'vat', 'rn'];

commit;

-- refresh the API schema cache so the new columns are visible at once
notify pgrst, 'reload schema';
