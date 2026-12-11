-- ============================================================================
-- SEVEN SUNDAY MANUFACTURING & TRADING PLC - SUPABASE POSTGRESQL SCHEMA
-- Run this entire script inside your Supabase Dashboard -> SQL Editor.
-- Includes:
--   1. Core Enterprise Tables (Auth Profiles, HR, Attendance, Payroll, Inventory,
--      Supply Chain, Sales/CRM, Finance, Fleet, Forms, Documents, Chat & Files)
--   2. Automatic `updated_at` triggers and `handle_new_user()` profile trigger
--   3. Row Level Security (RLS) policies scoped by `user_id = auth.uid()`
--   4. Storage RLS policies for bucket `app-files` (user folder isolation)
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- Shared Trigger Helpers
-- ----------------------------------------------------------------------------
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ----------------------------------------------------------------------------
-- 1. User Profiles (1:1 with auth.users)
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text unique,
  full_name text not null default 'Corporate User',
  department text not null default 'Operations',
  job_title text not null default 'Staff Member',
  role text not null default 'Employee',
  avatar_url text default '',
  avatar_path text default '',
  cover_url text default '',
  cover_path text default '',
  tenant_id integer not null default 1,
  status text not null default 'Active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, department, job_title)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(coalesce(new.email, 'user'), '@', 1)),
    coalesce(new.raw_user_meta_data->>'department', 'Operations'),
    coalesce(new.raw_user_meta_data->>'job_title', 'Staff Member')
  )
  on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

insert into public.profiles (id, email, full_name, department, job_title)
select
  u.id,
  u.email,
  coalesce(u.raw_user_meta_data->>'full_name', split_part(coalesce(u.email, 'user'), '@', 1)),
  coalesce(u.raw_user_meta_data->>'department', 'Operations'),
  coalesce(u.raw_user_meta_data->>'job_title', 'Staff Member')
from auth.users u
on conflict do nothing;

-- ----------------------------------------------------------------------------
-- 2. Company Settings & Multi-Tenant Workspace
-- ----------------------------------------------------------------------------
create table if not exists public.company_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  tenant_id integer not null default 1,
  company_name text not null default 'Seven Sunday Manufacturing & Trading PLC',
  brand_name text not null default 'Seven Sunday Ethiopia',
  tin_number text default '',
  default_currency text not null default 'ETB',
  default_language text not null default 'en',
  logo_url text default '',
  logo_path text default '',
  stamp_url text default '',
  stamp_path text default '',
  signature_url text default '',
  signature_path text default '',
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 3. Departments, Employees, Attendance, Schedules, Leaves & Payroll
-- ----------------------------------------------------------------------------
create table if not exists public.departments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  name text not null,
  code text default '',
  manager_name text default '',
  status text not null default 'Active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.employees (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  employee_code text not null,
  full_name text not null,
  email text default '',
  phone text default '',
  department text not null default 'Operations',
  job_title text not null default 'Staff',
  employment_type text not null default 'Permanent',
  basic_salary numeric(14,2) not null default 0,
  start_date date,
  photo_url text default '',
  photo_path text default '',
  education text default '',
  education_doc_url text default '',
  education_doc_path text default '',
  status text not null default 'Active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  employee_code text default '',
  employee_name text not null,
  department text not null default 'Operations',
  work_date date not null default current_date,
  shift_name text default 'Morning',
  clock_in text default '',
  clock_out text default '',
  overtime_hours numeric(8,2) not null default 0,
  status text not null default 'Present',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.leaves (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  employee_name text not null,
  department text default 'Operations',
  leave_type text not null default 'Annual',
  start_date date not null,
  end_date date not null,
  days_count integer not null default 1,
  reason text default '',
  status text not null default 'Pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.staff_schedules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  employee_name text not null,
  department text not null default 'Operations',
  shift_pattern text not null default '3-Shift',
  shift_label text not null default 'Morning',
  schedule_date date not null default current_date,
  status text not null default 'Scheduled',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.salary_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  employee_code text default '',
  employee_name text not null,
  department text default 'Human Resources',
  basic_salary numeric(14,2) not null default 0,
  allowances numeric(14,2) not null default 0,
  effective_date date not null default current_date,
  status text not null default 'Active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.payroll_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  employee_code text default '',
  employee_name text not null,
  department text default 'Finance',
  payroll_period text not null,
  gross_pay numeric(14,2) not null default 0,
  income_tax numeric(14,2) not null default 0,
  emp_pension numeric(14,2) not null default 0,
  er_pension numeric(14,2) not null default 0,
  overtime_pay numeric(14,2) not null default 0,
  net_pay numeric(14,2) not null default 0,
  status text not null default 'Draft',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 4. Inventory, Warehouse, Procurement, Purchasing, Sales & CRM
-- ----------------------------------------------------------------------------
create table if not exists public.materials (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  sku text not null,
  name text not null,
  category text default 'General',
  unit text default 'pcs',
  location text default 'Main Warehouse',
  unit_cost numeric(14,2) not null default 0,
  stock_qty numeric(14,2) not null default 0,
  min_stock numeric(14,2) not null default 0,
  image_url text default '',
  image_path text default '',
  status text not null default 'Active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.material_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  request_number text not null,
  department text not null default 'Production',
  item_name text not null,
  quantity numeric(14,2) not null default 1,
  status text not null default 'Pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.grn_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  grn_number text not null,
  supplier_name text default '',
  material_name text not null,
  quantity numeric(14,2) not null default 0,
  unit_cost numeric(14,2) not null default 0,
  status text not null default 'Received',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.gin_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  gin_number text not null,
  department text default 'Production',
  material_name text not null,
  quantity numeric(14,2) not null default 0,
  status text not null default 'Issued',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.inventory_movements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  reference_no text not null,
  movement_type text not null default 'ADJUSTMENT',
  item_name text not null,
  quantity numeric(14,2) not null default 0,
  department text default 'Inventory',
  status text not null default 'Completed',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.procurement_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  pr_number text not null,
  item_name text not null,
  department text default 'Procurement',
  estimated_cost numeric(14,2) not null default 0,
  status text not null default 'Pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.purchasing_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  po_number text not null,
  supplier_name text not null,
  item_summary text default '',
  total_amount numeric(14,2) not null default 0,
  currency text not null default 'ETB',
  status text not null default 'Pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.crm_deals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  customer_name text not null,
  contact_email text default '',
  phone text default '',
  stage text not null default 'Lead',
  deal_value numeric(14,2) not null default 0,
  status text not null default 'Active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sales_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  order_number text not null,
  customer_name text not null,
  product_name text default '',
  total_amount numeric(14,2) not null default 0,
  currency text not null default 'ETB',
  payment_status text not null default 'Pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 5. Finance, Accounting, Vouchers, Budgets
-- ----------------------------------------------------------------------------
create table if not exists public.ledger_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  account_code text not null,
  account_name text not null,
  account_type text not null default 'Asset',
  balance numeric(14,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.journal_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  entry_number text not null,
  description text not null,
  total_debit numeric(14,2) not null default 0,
  total_credit numeric(14,2) not null default 0,
  entry_date date not null default current_date,
  status text not null default 'Posted',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.finance_vouchers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  voucher_number text not null,
  voucher_type text not null default 'Payment',
  payee text default '',
  description text not null,
  amount numeric(14,2) not null default 0,
  currency text not null default 'ETB',
  status text not null default 'Posted',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.finance_budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  department text not null,
  fiscal_year text not null,
  allocated_amount numeric(14,2) not null default 0,
  spent_amount numeric(14,2) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 6. Fleet, Assets, Maintenance, Gate Passes, Forms, Documents, Chat & Storage
-- ----------------------------------------------------------------------------
create table if not exists public.vehicles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  plate_number text not null,
  model text not null,
  driver_name text default '',
  status text not null default 'Active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.assets_uniforms (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  asset_code text not null,
  item_name text not null,
  assigned_to text default '',
  status text not null default 'Issued',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.equipment_maintenance (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  equipment_name text not null,
  maintenance_type text default 'Preventive',
  scheduled_date date,
  status text not null default 'Pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.gate_passes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  pass_code text not null,
  bearer_name text not null,
  department text default 'Security',
  purpose text default '',
  status text not null default 'Active',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.company_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  doc_number text not null,
  title text not null,
  doc_type text not null default 'Official Letter',
  department text default 'Secretary',
  content text default '',
  file_url text default '',
  file_path text default '',
  status text not null default 'Issued',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.company_form_submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  form_code text not null,
  form_title text not null,
  department text default 'Operations',
  submitted_by text default '',
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'Submitted',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.chat_channels (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  name text not null,
  description text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  external_ref text,
  channel_name text not null default 'general',
  sender_name text not null,
  content text not null,
  attachment_name text default '',
  attachment_url text default '',
  attachment_path text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  message text not null,
  is_read boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.user_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  bucket_name text not null default 'app-files',
  folder_category text not null default 'attachments',
  storage_path text not null,
  file_name text not null,
  mime_type text not null,
  file_size bigint not null default 0,
  public_url text default '',
  related_entity text default 'general',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  actor_name text not null,
  action text not null,
  module text not null,
  summary text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 7. Indexes & Updated-At Triggers
-- ----------------------------------------------------------------------------
do $$
declare
  tbl text;
  user_tables text[] := array[
    'company_settings','departments','employees','attendance_records','leaves',
    'staff_schedules','salary_records','payroll_records','materials','material_requests',
    'grn_records','gin_records','inventory_movements','procurement_records','purchasing_orders',
    'crm_deals','sales_orders','ledger_accounts','journal_entries','finance_vouchers',
    'finance_budgets','vehicles','assets_uniforms','equipment_maintenance','gate_passes',
    'company_documents','company_form_submissions','chat_channels','chat_messages',
    'notifications','user_files','activity_logs'
  ];
begin
  -- Profiles uses `id` = auth.users.id
  execute 'drop trigger if exists set_updated_at_profiles on public.profiles';
  execute 'create trigger set_updated_at_profiles before update on public.profiles for each row execute procedure public.handle_updated_at()';

  foreach tbl in array user_tables loop
    execute format('create index if not exists idx_%I_user_id on public.%I(user_id)', tbl, tbl);
    execute format('create index if not exists idx_%I_created_at on public.%I(created_at desc)', tbl, tbl);
    execute format('drop trigger if exists set_updated_at_%I on public.%I', tbl, tbl);
    execute format('create trigger set_updated_at_%I before update on public.%I for each row execute procedure public.handle_updated_at()', tbl, tbl);
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 8. Row Level Security (RLS) Policies for Database Tables
-- ----------------------------------------------------------------------------
alter table public.profiles enable row level security;

drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile" on public.profiles
  for select using (auth.uid() = id);

drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile" on public.profiles
  for insert with check (auth.uid() = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

do $$
declare
  tbl text;
  user_tables text[] := array[
    'company_settings','departments','employees','attendance_records','leaves',
    'staff_schedules','salary_records','payroll_records','materials','material_requests',
    'grn_records','gin_records','inventory_movements','procurement_records','purchasing_orders',
    'crm_deals','sales_orders','ledger_accounts','journal_entries','finance_vouchers',
    'finance_budgets','vehicles','assets_uniforms','equipment_maintenance','gate_passes',
    'company_documents','company_form_submissions','chat_channels','chat_messages',
    'notifications','user_files','activity_logs'
  ];
begin
  foreach tbl in array user_tables loop
    execute format('alter table public.%I enable row level security', tbl);
    execute format('drop policy if exists "Select own rows" on public.%I', tbl);
    execute format('create policy "Select own rows" on public.%I for select using (auth.uid() = user_id)', tbl);

    execute format('drop policy if exists "Insert own rows" on public.%I', tbl);
    execute format('create policy "Insert own rows" on public.%I for insert with check (auth.uid() = user_id)', tbl);

    execute format('drop policy if exists "Update own rows" on public.%I', tbl);
    execute format('create policy "Update own rows" on public.%I for update using (auth.uid() = user_id) with check (auth.uid() = user_id)', tbl);

    execute format('drop policy if exists "Delete own rows" on public.%I', tbl);
    execute format('create policy "Delete own rows" on public.%I for delete using (auth.uid() = user_id)', tbl);
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 9. Storage Bucket & User-Folder Security Policies (`app-files`)
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('app-files', 'app-files', false)
on conflict (id) do nothing;

drop policy if exists "Users can read own folder in app-files" on storage.objects;
create policy "Users can read own folder in app-files"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'app-files'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users can upload into own folder in app-files" on storage.objects;
create policy "Users can upload into own folder in app-files"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'app-files'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users can update own folder in app-files" on storage.objects;
create policy "Users can update own folder in app-files"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'app-files'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'app-files'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Users can delete own folder in app-files" on storage.objects;
create policy "Users can delete own folder in app-files"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'app-files'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
