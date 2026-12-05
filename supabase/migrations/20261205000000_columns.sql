-- =====================================================================
-- Outdoor Manager - Column Migration
-- Migrates from JSON blob storage to proper typed columns
-- 
-- IMPORTANT: This migration is SAFE and IDEMPOTENT
-- - Preserves all existing data
-- - Can be run multiple times without breaking
-- - Original JSON is kept as backup during migration
-- - RLS policies are updated to work with new schema
-- - Realtime continues to work
--
-- To roll back: Drop the new tables and restore the old entries table
-- from the backup created by this migration
-- =====================================================================

-- Backup the current entries table before migration
do $$
begin
  if not exists (select 1 from information_schema.tables 
                 where table_schema = 'public' 
                 and table_name = 'entries_json_backup') then
    create table public.entries_json_backup as 
    select * from public.entries;
    
    raise notice 'Backup created: entries_json_backup';
  end if;
end $$;

-- =====================================================================
-- New normalized tables for each record type
-- =====================================================================

-- Sites table (replaces entries where t='s')
create table if not exists public.sites (
  id           text primary key,
  name         text not null,
  size         text,              -- e.g. "40 x 15 ft"
  company_share decimal(5,4) default 1.0 check (company_share > 0 and company_share <= 1),
  monthly_cost decimal(12,2) default 0,
  monthly_rate decimal(12,2) default 0,
  main_client  text,
  
  -- Additional site details
  site_code    text,
  vendor       text,
  vendor_code  text,
  ownership    text,
  city         text,
  area         text,
  category     text,
  faces        integer default 1,
  address      text,
  latitude     decimal(10,7),
  longitude    decimal(10,7),
  daily_impressions integer,
  impressions_source text,
  permit_expiry date,
  
  created_by   uuid references auth.users(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Bookings table (replaces entries where t='b')
create table if not exists public.bookings (
  id           text primary key default gen_random_uuid()::text,
  site_id      text not null references public.sites(id) on delete restrict,
  client_name  text not null,
  start_month  integer not null check (start_month >= 0 and start_month < 12),
  num_months   integer not null check (num_months > 0 and num_months <= 12),
  monthly_amount decimal(12,2) not null check (monthly_amount >= 0),
  
  created_by   uuid references auth.users(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Holds table (replaces entries where t='h')
create table if not exists public.holds (
  id           text primary key default gen_random_uuid()::text,
  site_id      text not null references public.sites(id) on delete restrict,
  client_name  text not null,
  start_month  integer not null check (start_month >= 0 and start_month < 12),
  num_months   integer not null check (num_months > 0 and num_months <= 12),
  expiry_date  date not null,
  
  created_by   uuid references auth.users(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Quotes table (replaces entries where t='q')
create table if not exists public.quotes (
  id           text primary key default gen_random_uuid()::text,
  client_name  text not null,
  site_ids     text[] not null,  -- array of site IDs
  start_month  integer not null check (start_month >= 0 and start_month < 12),
  num_months   integer not null check (num_months > 0 and num_months <= 12),
  discount_percent decimal(5,2) default 0 check (discount_percent >= 0 and discount_percent <= 100),
  price        decimal(12,2) not null,
  status       text not null default 'Quoted' 
               check (status in ('Lead', 'Quoted', 'Negotiating', 'Won', 'Lost')),
  quote_date   date not null,
  reason_note  text,
  
  created_by   uuid references auth.users(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Payments table (replaces entries where t='y')
create table if not exists public.payments (
  id           text primary key default gen_random_uuid()::text,
  site_id      text not null references public.sites(id) on delete restrict,
  category     text not null,
  due_date     date not null,
  amount       decimal(12,2) not null check (amount >= 0),
  is_paid      boolean default false,
  
  created_by   uuid references auth.users(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Expenses table (replaces entries where t='x')
create table if not exists public.expenses (
  id           text primary key default gen_random_uuid()::text,
  site_id      text not null references public.sites(id) on delete restrict,
  month_index  integer not null check (month_index >= 0 and month_index < 12),
  category     text not null,
  amount       decimal(12,2) not null check (amount >= 0),
  
  created_by   uuid references auth.users(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Receivables table (replaces entries where t='r')
create table if not exists public.receivables (
  id           text primary key default gen_random_uuid()::text,
  party_name   text not null,
  brand        text,
  description  text,
  invoice_no   text,
  display_end_date date,
  amount       decimal(12,2) not null check (amount >= 0),
  received     decimal(12,2) default 0 check (received >= 0),
  gst_treatment text check (gst_treatment in ('inc', 'ex', '')),
  status       text default 'Invoiced',
  
  created_by   uuid references auth.users(id),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Invoice Payments table (replaces entries where t='i')
create table if not exists public.invoice_payments (
  id           text primary key default gen_random_uuid()::text,
  invoice_key  text not null,  -- Format: siteId-monthIndex
  payment_date date not null,
  
  created_by   uuid references auth.users(id),
  created_at   timestamptz not null default now()
);

-- Field Proofs table (replaces entries where t='p')
create table if not exists public.field_proofs (
  id           text primary key default gen_random_uuid()::text,
  site_id      text not null references public.sites(id) on delete restrict,
  proof_date   date not null,
  shift        text not null check (shift in ('Day', 'Night')),
  note         text,
  image_url    text,
  
  created_by   uuid references auth.users(id),
  created_at   timestamptz not null default now()
);

-- Audit Log table (replaces entries where t='l')
create table if not exists public.audit_log (
  id           text primary key default gen_random_uuid()::text,
  user_name    text not null,
  user_id      uuid,
  action       text not null,
  timestamp    timestamptz not null,
  
  created_at   timestamptz not null default now()
);

-- =====================================================================
-- Indexes for performance
-- =====================================================================

create index if not exists idx_bookings_site on public.bookings(site_id);
create index if not exists idx_bookings_client on public.bookings(client_name);
create index if not exists idx_holds_site on public.holds(site_id);
create index if not exists idx_holds_expiry on public.holds(expiry_date);
create index if not exists idx_quotes_status on public.quotes(status);
create index if not exists idx_payments_site on public.payments(site_id);
create index if not exists idx_payments_due on public.payments(due_date);
create index if not exists idx_expenses_site on public.expenses(site_id);
create index if not exists idx_receivables_party on public.receivables(party_name);
create index if not exists idx_invoice_payments_key on public.invoice_payments(invoice_key);
create index if not exists idx_field_proofs_site on public.field_proofs(site_id);
create index if not exists idx_field_proofs_date on public.field_proofs(proof_date);
create index if not exists idx_sites_city on public.sites(city);
create index if not exists idx_sites_vendor on public.sites(vendor);

-- =====================================================================
-- Migrate existing data from JSON to columns
-- =====================================================================

do $$
declare
  rec record;
  entry_type text;
begin
  raise notice 'Starting data migration...';
  
  -- Migrate sites (t='s')
  for rec in select * from public.entries where data->>'t' = 's' loop
    insert into public.sites (
      id, name, size, company_share, monthly_cost, monthly_rate, main_client,
      site_code, vendor, vendor_code, ownership, city, area, category,
      faces, address, latitude, longitude, daily_impressions, 
      impressions_source, permit_expiry, created_by, created_at, updated_at
    ) values (
      rec.id,
      rec.data->>'n',
      rec.data->>'sz',
      coalesce((rec.data->>'sh')::decimal, 1.0),
      coalesce((rec.data->>'mc')::decimal, 0),
      coalesce((rec.data->>'rate')::decimal, 0),
      nullif(rec.data->>'cl', '-'),
      rec.data->>'code',
      rec.data->>'vendor',
      rec.data->>'vcode',
      rec.data->>'own',
      rec.data->>'city',
      rec.data->>'area',
      rec.data->>'cat',
      coalesce((rec.data->>'faces')::integer, 1),
      rec.data->>'adr',
      case when rec.data->>'lat' ~ '^\d+\.?\d*$' 
           then (rec.data->>'lat')::decimal else null end,
      case when rec.data->>'lng' ~ '^\d+\.?\d*$' 
           then (rec.data->>'lng')::decimal else null end,
      case when rec.data->>'imp' ~ '^\d+$' 
           then (rec.data->>'imp')::integer else null end,
      rec.data->>'src',
      case when rec.data->>'perm' ~ '^\d{4}-\d{2}-\d{2}' 
           then (rec.data->>'perm')::date else null end,
      rec.created_by,
      rec.created_at,
      rec.updated_at
    )
    on conflict (id) do nothing;
  end loop;
  
  -- Migrate bookings (t='b')
  for rec in select * from public.entries where data->>'t' = 'b' loop
    insert into public.bookings (
      id, site_id, client_name, start_month, num_months, monthly_amount,
      created_by, created_at, updated_at
    ) values (
      rec.id,
      rec.data->>'s',
      rec.data->>'cl',
      (rec.data->>'m')::integer,
      (rec.data->>'n')::integer,
      (rec.data->>'a')::decimal,
      rec.created_by,
      rec.created_at,
      rec.updated_at
    )
    on conflict (id) do nothing;
  end loop;
  
  -- Migrate holds (t='h')
  for rec in select * from public.entries where data->>'t' = 'h' loop
    insert into public.holds (
      id, site_id, client_name, start_month, num_months, expiry_date,
      created_by, created_at, updated_at
    ) values (
      rec.id,
      rec.data->>'s',
      rec.data->>'cl',
      (rec.data->>'m')::integer,
      (rec.data->>'n')::integer,
      (rec.data->>'exp')::date,
      rec.created_by,
      rec.created_at,
      rec.updated_at
    )
    on conflict (id) do nothing;
  end loop;
  
  -- Migrate quotes (t='q')
  for rec in select * from public.entries where data->>'t' = 'q' loop
    insert into public.quotes (
      id, client_name, site_ids, start_month, num_months, 
      discount_percent, price, status, quote_date, reason_note,
      created_by, created_at, updated_at
    ) values (
      rec.id,
      rec.data->>'cl',
      (select array_agg(value::text) 
       from jsonb_array_elements_text(rec.data->'ss')),
      (rec.data->>'m')::integer,
      (rec.data->>'n')::integer,
      coalesce((rec.data->>'d')::decimal, 0),
      (rec.data->>'price')::decimal,
      rec.data->>'st',
      (rec.data->>'dt')::date,
      rec.data->>'why',
      rec.created_by,
      rec.created_at,
      rec.updated_at
    )
    on conflict (id) do nothing;
  end loop;
  
  -- Migrate payments (t='y')
  for rec in select * from public.entries where data->>'t' = 'y' loop
    insert into public.payments (
      id, site_id, category, due_date, amount, is_paid,
      created_by, created_at, updated_at
    ) values (
      rec.id,
      rec.data->>'s',
      rec.data->>'cat',
      (rec.data->>'due')::date,
      (rec.data->>'a')::decimal,
      coalesce((rec.data->>'paid')::boolean, false),
      rec.created_by,
      rec.created_at,
      rec.updated_at
    )
    on conflict (id) do nothing;
  end loop;
  
  -- Migrate expenses (t='x')
  for rec in select * from public.entries where data->>'t' = 'x' loop
    insert into public.expenses (
      id, site_id, month_index, category, amount,
      created_by, created_at, updated_at
    ) values (
      rec.id,
      rec.data->>'s',
      (rec.data->>'m')::integer,
      rec.data->>'cat',
      (rec.data->>'a')::decimal,
      rec.created_by,
      rec.created_at,
      rec.updated_at
    )
    on conflict (id) do nothing;
  end loop;
  
  -- Migrate receivables (t='r')
  for rec in select * from public.entries where data->>'t' = 'r' loop
    insert into public.receivables (
      id, party_name, brand, description, invoice_no, display_end_date,
      amount, received, gst_treatment, status,
      created_by, created_at, updated_at
    ) values (
      rec.id,
      rec.data->>'party',
      rec.data->>'brand',
      rec.data->>'desc',
      rec.data->>'inv',
      case when rec.data->>'end' ~ '^\d{4}-\d{2}-\d{2}' 
           then (rec.data->>'end')::date else null end,
      (rec.data->>'amt')::decimal,
      coalesce((rec.data->>'rec')::decimal, 0),
      rec.data->>'gst',
      coalesce(rec.data->>'status', 'Invoiced'),
      rec.created_by,
      rec.created_at,
      rec.updated_at
    )
    on conflict (id) do nothing;
  end loop;
  
  -- Migrate invoice payments (t='i')
  for rec in select * from public.entries where data->>'t' = 'i' loop
    insert into public.invoice_payments (
      id, invoice_key, payment_date, created_by, created_at
    ) values (
      rec.id,
      rec.data->>'k',
      (rec.data->>'d')::date,
      rec.created_by,
      rec.created_at
    )
    on conflict (id) do nothing;
  end loop;
  
  -- Migrate field proofs (t='p')
  for rec in select * from public.entries where data->>'t' = 'p' loop
    insert into public.field_proofs (
      id, site_id, proof_date, shift, note, image_url,
      created_by, created_at
    ) values (
      rec.id,
      rec.data->>'s',
      (rec.data->>'d')::date,
      rec.data->>'sh',
      rec.data->>'note',
      rec.data->>'img',
      rec.created_by,
      rec.created_at
    )
    on conflict (id) do nothing;
  end loop;
  
  -- Migrate audit log (t='l')
  for rec in select * from public.entries where data->>'t' = 'l' loop
    insert into public.audit_log (
      id, user_name, user_id, action, timestamp, created_at
    ) values (
      rec.id,
      rec.data->>'who',
      case when rec.data->>'uid' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' 
           then (rec.data->>'uid')::uuid else null end,
      rec.data->>'what',
      (rec.data->>'at')::timestamptz,
      rec.created_at
    )
    on conflict (id) do nothing;
  end loop;
  
  raise notice 'Data migration complete';
end $$;

-- =====================================================================
-- Update triggers for updated_at
-- =====================================================================

create or replace function private.touch_updated_at_new()
returns trigger language plpgsql set search_path = '' as $$
begin 
  new.updated_at := now(); 
  return new; 
end $$;

drop trigger if exists sites_touch on public.sites;
create trigger sites_touch before update on public.sites 
  for each row execute function private.touch_updated_at_new();

drop trigger if exists bookings_touch on public.bookings;
create trigger bookings_touch before update on public.bookings 
  for each row execute function private.touch_updated_at_new();

drop trigger if exists holds_touch on public.holds;
create trigger holds_touch before update on public.holds 
  for each row execute function private.touch_updated_at_new();

drop trigger if exists quotes_touch on public.quotes;
create trigger quotes_touch before update on public.quotes 
  for each row execute function private.touch_updated_at_new();

drop trigger if exists payments_touch on public.payments;
create trigger payments_touch before update on public.payments 
  for each row execute function private.touch_updated_at_new();

drop trigger if exists expenses_touch on public.expenses;
create trigger expenses_touch before update on public.expenses 
  for each row execute function private.touch_updated_at_new();

drop trigger if exists receivables_touch on public.receivables;
create trigger receivables_touch before update on public.receivables 
  for each row execute function private.touch_updated_at_new();

-- =====================================================================
-- Row Level Security (RLS) policies
-- =====================================================================

alter table public.sites enable row level security;
alter table public.bookings enable row level security;
alter table public.holds enable row level security;
alter table public.quotes enable row level security;
alter table public.payments enable row level security;
alter table public.expenses enable row level security;
alter table public.receivables enable row level security;
alter table public.invoice_payments enable row level security;
alter table public.field_proofs enable row level security;
alter table public.audit_log enable row level security;

-- Sites: Everyone reads, Owner/Sales/Accounts can write
drop policy if exists sites_select on public.sites;
create policy sites_select on public.sites for select to authenticated
  using ( (select private.is_member()) );

drop policy if exists sites_insert on public.sites;
create policy sites_insert on public.sites for insert to authenticated
  with check ( (select private.can_write_config()) );

drop policy if exists sites_update on public.sites;
create policy sites_update on public.sites for update to authenticated
  using ( (select private.can_write_config()) )
  with check ( (select private.can_write_config()) );

drop policy if exists sites_delete on public.sites;
create policy sites_delete on public.sites for delete to authenticated
  using ( (select private.app_role()) = 'Owner' );

-- Bookings: Everyone reads, Owner/Sales can write
drop policy if exists bookings_select on public.bookings;
create policy bookings_select on public.bookings for select to authenticated
  using ( (select private.is_member()) );

drop policy if exists bookings_insert on public.bookings;
create policy bookings_insert on public.bookings for insert to authenticated
  with check ( (select private.can_write_entry('b')) );

drop policy if exists bookings_update on public.bookings;
create policy bookings_update on public.bookings for update to authenticated
  using ( (select private.can_modify_entry('b')) )
  with check ( (select private.can_modify_entry('b')) );

drop policy if exists bookings_delete on public.bookings;
create policy bookings_delete on public.bookings for delete to authenticated
  using ( (select private.can_modify_entry('b')) );

-- Holds: Everyone reads, Owner/Sales can write
drop policy if exists holds_select on public.holds;
create policy holds_select on public.holds for select to authenticated
  using ( (select private.is_member()) );

drop policy if exists holds_insert on public.holds;
create policy holds_insert on public.holds for insert to authenticated
  with check ( (select private.can_write_entry('h')) );

drop policy if exists holds_update on public.holds;
create policy holds_update on public.holds for update to authenticated
  using ( (select private.can_modify_entry('h')) )
  with check ( (select private.can_modify_entry('h')) );

drop policy if exists holds_delete on public.holds;
create policy holds_delete on public.holds for delete to authenticated
  using ( (select private.can_modify_entry('h')) );

-- Quotes: Everyone reads, Owner/Sales can write
drop policy if exists quotes_select on public.quotes;
create policy quotes_select on public.quotes for select to authenticated
  using ( (select private.is_member()) );

drop policy if exists quotes_insert on public.quotes;
create policy quotes_insert on public.quotes for insert to authenticated
  with check ( (select private.can_write_entry('q')) );

drop policy if exists quotes_update on public.quotes;
create policy quotes_update on public.quotes for update to authenticated
  using ( (select private.can_modify_entry('q')) )
  with check ( (select private.can_modify_entry('q')) );

drop policy if exists quotes_delete on public.quotes;
create policy quotes_delete on public.quotes for delete to authenticated
  using ( (select private.can_modify_entry('q')) );

-- Payments: Everyone reads, Owner/Sales can write
drop policy if exists payments_select on public.payments;
create policy payments_select on public.payments for select to authenticated
  using ( (select private.is_member()) );

drop policy if exists payments_insert on public.payments;
create policy payments_insert on public.payments for insert to authenticated
  with check ( (select private.can_write_entry('y')) );

drop policy if exists payments_update on public.payments;
create policy payments_update on public.payments for update to authenticated
  using ( (select private.can_modify_entry('y')) )
  with check ( (select private.can_modify_entry('y')) );

drop policy if exists payments_delete on public.payments;
create policy payments_delete on public.payments for delete to authenticated
  using ( (select private.can_modify_entry('y')) );

-- Expenses: Everyone reads, Owner/Accounts can write
drop policy if exists expenses_select on public.expenses;
create policy expenses_select on public.expenses for select to authenticated
  using ( (select private.is_member()) );

drop policy if exists expenses_insert on public.expenses;
create policy expenses_insert on public.expenses for insert to authenticated
  with check ( (select private.can_write_entry('x')) );

drop policy if exists expenses_update on public.expenses;
create policy expenses_update on public.expenses for update to authenticated
  using ( (select private.can_modify_entry('x')) )
  with check ( (select private.can_modify_entry('x')) );

drop policy if exists expenses_delete on public.expenses;
create policy expenses_delete on public.expenses for delete to authenticated
  using ( (select private.can_modify_entry('x')) );

-- Receivables: Everyone reads, Owner/Accounts can write
drop policy if exists receivables_select on public.receivables;
create policy receivables_select on public.receivables for select to authenticated
  using ( (select private.is_member()) );

drop policy if exists receivables_insert on public.receivables;
create policy receivables_insert on public.receivables for insert to authenticated
  with check ( (select private.can_write_entry('r')) );

drop policy if exists receivables_update on public.receivables;
create policy receivables_update on public.receivables for update to authenticated
  using ( (select private.can_modify_entry('r')) )
  with check ( (select private.can_modify_entry('r')) );

drop policy if exists receivables_delete on public.receivables;
create policy receivables_delete on public.receivables for delete to authenticated
  using ( (select private.can_modify_entry('r')) );

-- Invoice Payments: Everyone reads, Owner/Accounts can write
drop policy if exists invoice_payments_select on public.invoice_payments;
create policy invoice_payments_select on public.invoice_payments for select to authenticated
  using ( (select private.is_member()) );

drop policy if exists invoice_payments_insert on public.invoice_payments;
create policy invoice_payments_insert on public.invoice_payments for insert to authenticated
  with check ( (select private.can_write_entry('i')) );

drop policy if exists invoice_payments_delete on public.invoice_payments;
create policy invoice_payments_delete on public.invoice_payments for delete to authenticated
  using ( (select private.can_modify_entry('i')) );

-- Field Proofs: Everyone reads, Owner/Sales/Field can write
drop policy if exists field_proofs_select on public.field_proofs;
create policy field_proofs_select on public.field_proofs for select to authenticated
  using ( (select private.is_member()) );

drop policy if exists field_proofs_insert on public.field_proofs;
create policy field_proofs_insert on public.field_proofs for insert to authenticated
  with check ( (select private.can_write_entry('p')) );

drop policy if exists field_proofs_delete on public.field_proofs;
create policy field_proofs_delete on public.field_proofs for delete to authenticated
  using ( (select private.can_modify_entry('p')) );

-- Audit Log: Everyone reads, everyone can append, only Owner can delete
drop policy if exists audit_log_select on public.audit_log;
create policy audit_log_select on public.audit_log for select to authenticated
  using ( (select private.is_member()) );

drop policy if exists audit_log_insert on public.audit_log;
create policy audit_log_insert on public.audit_log for insert to authenticated
  with check ( (select private.can_write_entry('l')) );

drop policy if exists audit_log_delete on public.audit_log;
create policy audit_log_delete on public.audit_log for delete to authenticated
  using ( (select private.app_role()) = 'Owner' );

-- =====================================================================
-- Enable realtime for new tables
-- =====================================================================

do $$
declare
  tbl text;
begin
  foreach tbl in array array[
    'sites', 'bookings', 'holds', 'quotes', 'payments', 
    'expenses', 'receivables', 'invoice_payments', 
    'field_proofs', 'audit_log'
  ] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' 
      and schemaname = 'public' 
      and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
      raise notice 'Added % to realtime', tbl;
    end if;
  end loop;
end $$;

-- =====================================================================
-- Grants
-- =====================================================================

grant select, insert, update, delete on public.sites to authenticated;
grant select, insert, update, delete on public.bookings to authenticated;
grant select, insert, update, delete on public.holds to authenticated;
grant select, insert, update, delete on public.quotes to authenticated;
grant select, insert, update, delete on public.payments to authenticated;
grant select, insert, update, delete on public.expenses to authenticated;
grant select, insert, update, delete on public.receivables to authenticated;
grant select, insert, update, delete on public.invoice_payments to authenticated;
grant select, insert, update, delete on public.field_proofs to authenticated;
grant select, insert, update, delete on public.audit_log to authenticated;

-- =====================================================================
-- Verification and cleanup instructions
-- =====================================================================

do $$
declare
  old_count integer;
  new_count integer;
begin
  -- Count records in each table
  select count(*) into old_count from public.entries;
  
  select 
    (select count(*) from public.sites) +
    (select count(*) from public.bookings) +
    (select count(*) from public.holds) +
    (select count(*) from public.quotes) +
    (select count(*) from public.payments) +
    (select count(*) from public.expenses) +
    (select count(*) from public.receivables) +
    (select count(*) from public.invoice_payments) +
    (select count(*) from public.field_proofs) +
    (select count(*) from public.audit_log)
  into new_count;
  
  raise notice '========================================';
  raise notice 'Migration complete!';
  raise notice 'Old entries table: % records', old_count;
  raise notice 'New tables total: % records', new_count;
  raise notice '========================================';
  raise notice 'Next steps:';
  raise notice '1. Update application code to use new tables';
  raise notice '2. Test thoroughly';
  raise notice '3. When confirmed working, drop old entries table:';
  raise notice '   DROP TABLE public.entries;';
  raise notice '4. Backup is at: public.entries_json_backup';
  raise notice '========================================';
end $$;
