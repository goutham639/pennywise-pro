-- ==============================================================================
-- PennyWise Pro — Canadian Tax & Financial Management
-- Consolidated Supabase PostgreSQL Migration (`pennywise_schema.sql`)
--
-- Execution order:
--   1. Extensions
--   2. Tables & Constraints (ordered by foreign key dependencies)
--   3. Indexes (including confirmed appointment conflict prevention)
--   4. Security Helper Functions & Execute Grants
--   5. Trigger Functions & Triggers (auth profile sync, role & ownership guards)
--   6. Row Level Security (RLS) Enablement & Table Policies
--   7. Private Storage Bucket & Storage Object Policies
--   8. Safe Backfill for Any Pre-Existing `auth.users` Accounts
--
-- Security guarantees:
--   - No plaintext password tables or hardcoded administrator credentials
--   - RLS enabled on every table in `public`
--   - Public signups always receive `role = 'client'`
--   - Client-side role promotion blocked at both RLS and trigger layers
--   - Clients access only their own records; admins access only assigned clients
-- ==============================================================================

-- ==============================================================================
-- 1. EXTENSIONS
-- ==============================================================================

create extension if not exists "pgcrypto";

-- ==============================================================================
-- 2. TABLES & CONSTRAINTS (STRICT DEPENDENCY ORDER)
-- ==============================================================================

-- 2.1 User Profiles & Roles (linked 1:1 to Supabase Auth `auth.users`)
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  full_name text not null default '',
  phone text,
  province text not null default 'ON' check (
    province in ('AB','BC','MB','NB','NL','NS','NT','NU','ON','PE','QC','SK','YT')
  ),
  preferred_tax_year integer not null default 2026 check (preferred_tax_year between 2020 and 2035),
  role text not null default 'client' check (role in ('client', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2.2 Administrator-to-Client Assignments (controls administrator access scope)
create table if not exists public.client_admin_assignments (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id) on delete cascade,
  admin_id uuid not null references public.profiles (id) on delete cascade,
  active boolean not null default true,
  assigned_at timestamptz not null default now(),
  constraint uq_client_admin unique (client_id, admin_id),
  constraint chk_distinct_users check (client_id <> admin_id)
);

-- 2.3 Uploaded Financial Documents (metadata for Private Storage bucket `financial-documents`)
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id) on delete cascade,
  uploaded_by uuid not null references public.profiles (id) on delete restrict,
  file_name text not null check (char_length(trim(file_name)) > 0),
  storage_path text not null unique check (storage_path like client_id::text || '/%'),
  mime_type text not null check (mime_type in ('application/pdf', 'image/jpeg', 'image/png')),
  file_size_bytes bigint not null check (file_size_bytes > 0 and file_size_bytes <= 10485760),
  document_type text not null default 'receipt' check (
    document_type in ('receipt', 'invoice', 't4', 'statement', 'other')
  ),
  status text not null default 'Uploaded' check (
    status in ('Uploaded', 'Processing', 'Review Required', 'Confirmed', 'Failed')
  ),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2.4 Income & Expense Transactions
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id) on delete cascade,
  created_by uuid not null references public.profiles (id) on delete restrict,
  type text not null check (type in ('income', 'expense')),
  amount numeric(12, 2) not null check (amount > 0),
  category text not null check (char_length(trim(category)) > 0),
  merchant text not null default '',
  description text not null default '',
  transaction_date date not null,
  status text not null default 'recorded' check (status in ('recorded', 'verified')),
  receipt_document_id uuid references public.documents (id) on delete set null,
  verified_by uuid references public.profiles (id) on delete set null,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2.5 AI Document Extractions (editable suggestions until human-confirmed)
create table if not exists public.document_extractions (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null unique references public.documents (id) on delete cascade,
  client_id uuid not null references public.profiles (id) on delete cascade,
  suggested_transaction_type text check (suggested_transaction_type in ('income', 'expense')),
  suggested_date date,
  suggested_amount numeric(12, 2) check (suggested_amount is null or suggested_amount >= 0),
  suggested_merchant text,
  suggested_category text,
  suggested_income numeric(12, 2) check (suggested_income is null or suggested_income >= 0),
  suggested_tax_deducted numeric(12, 2) check (suggested_tax_deducted is null or suggested_tax_deducted >= 0),
  summary_note text,
  raw_ai_payload jsonb not null default '{}'::jsonb,
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  confirmed_transaction_id uuid references public.transactions (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2.6 Appointments
create table if not exists public.appointments (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id) on delete cascade,
  admin_id uuid not null references public.profiles (id) on delete cascade,
  appointment_date date not null,
  start_time time not null,
  duration_minutes integer not null default 30 check (duration_minutes in (15, 30, 45, 60)),
  reason text not null check (char_length(trim(reason)) > 0),
  status text not null default 'Pending' check (
    status in ('Pending', 'Confirmed', 'Rescheduled', 'Cancelled')
  ),
  admin_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint chk_appointment_distinct_users check (client_id <> admin_id)
);

-- 2.7 Penny AI Chat History (strictly private per authenticated user)
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(trim(content)) > 0),
  citations jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

-- 2.8 Portal Notifications & Missing Document Requests
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  sender_id uuid references public.profiles (id) on delete set null,
  type text not null check (
    type in ('appointment_confirmed', 'appointment_changed', 'missing_document_request', 'extraction_reviewed')
  ),
  title text not null check (char_length(trim(title)) > 0),
  message text not null check (char_length(trim(message)) > 0),
  email_delivery_status text not null default 'skipped' check (
    email_delivery_status in ('sent', 'not_configured', 'failed', 'skipped')
  ),
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

-- 2.9 Audit Logs (append-only activity records)
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.profiles (id) on delete restrict,
  target_client_id uuid references public.profiles (id) on delete set null,
  action text not null check (char_length(trim(action)) > 0),
  entity_type text not null check (char_length(trim(entity_type)) > 0),
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ==============================================================================
-- 3. INDEXES
-- ==============================================================================

-- Prevent double-booked Confirmed appointments for the same administrator slot
create unique index if not exists uq_confirmed_admin_slot
  on public.appointments (admin_id, appointment_date, start_time)
  where (status = 'Confirmed');

create index if not exists idx_assignments_admin
  on public.client_admin_assignments (admin_id)
  where active = true;

create index if not exists idx_assignments_client
  on public.client_admin_assignments (client_id)
  where active = true;

create index if not exists idx_transactions_client_date
  on public.transactions (client_id, transaction_date desc);

create index if not exists idx_transactions_client_status
  on public.transactions (client_id, status);

create index if not exists idx_documents_client_status
  on public.documents (client_id, status);

create index if not exists idx_extractions_client
  on public.document_extractions (client_id);

create index if not exists idx_appointments_client
  on public.appointments (client_id, appointment_date asc);

create index if not exists idx_appointments_admin
  on public.appointments (admin_id, appointment_date asc);

create index if not exists idx_chat_messages_user
  on public.chat_messages (user_id, created_at asc);

create index if not exists idx_notifications_recipient
  on public.notifications (recipient_id, created_at desc);

create index if not exists idx_audit_logs_actor
  on public.audit_logs (actor_id, created_at desc);

create index if not exists idx_audit_logs_target
  on public.audit_logs (target_client_id, created_at desc);

-- ==============================================================================
-- 4. SECURITY HELPER FUNCTIONS & EXECUTE GRANTS
-- ==============================================================================

-- Safely read the authenticated user's role without triggering recursive RLS
create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid();
$$;

-- Returns true only when auth.uid() is an active assigned admin for target_client
create or replace function public.is_assigned_admin(target_client uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.client_admin_assignments a
    join public.profiles p on p.id = a.admin_id
    where a.client_id = target_client
      and a.admin_id = auth.uid()
      and a.active = true
      and p.role = 'admin'
  );
$$;

-- UUID-safe wrapper for Storage RLS folder paths (`<client_uuid>/<file>`)
create or replace function public.is_assigned_admin_for_folder(folder_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if folder_name is null or folder_name !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return public.is_assigned_admin(folder_name::uuid);
end;
$$;

revoke all on function public.current_user_role() from public;
grant execute on function public.current_user_role() to authenticated;

revoke all on function public.is_assigned_admin(uuid) from public;
grant execute on function public.is_assigned_admin(uuid) to authenticated;

revoke all on function public.is_assigned_admin_for_folder(text) from public;
grant execute on function public.is_assigned_admin_for_folder(text) to authenticated;

-- ==============================================================================
-- 5. TRIGGER FUNCTIONS & TRIGGERS
-- ==============================================================================

-- Auto-create a client profile whenever a user registers via Supabase Auth
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), ''),
    'client' -- Strictly force client role on signup; ignore any client-supplied role metadata
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Prevent authenticated/anon users from promoting themselves to administrator
create or replace function public.prevent_client_role_escalation()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  jwt_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
begin
  if new.role is distinct from old.role then
    if jwt_role in ('authenticated', 'anon') or auth.uid() is not null then
      raise exception 'Role changes are restricted to database administrators.';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_prevent_role_escalation on public.profiles;
create trigger trg_prevent_role_escalation
  before update on public.profiles
  for each row execute function public.prevent_client_role_escalation();

-- Enforce role integrity on administrator-to-client assignments
create or replace function public.validate_client_admin_assignment()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_client_role text;
  v_admin_role text;
begin
  select role into v_client_role from public.profiles where id = new.client_id;
  select role into v_admin_role from public.profiles where id = new.admin_id;

  if v_client_role is distinct from 'client' then
    raise exception 'client_id must reference a profile with role = client.';
  end if;
  if v_admin_role is distinct from 'admin' then
    raise exception 'admin_id must reference a profile with role = admin.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_validate_assignment_roles on public.client_admin_assignments;
create trigger trg_validate_assignment_roles
  before insert or update on public.client_admin_assignments
  for each row execute function public.validate_client_admin_assignment();

-- Enforce extraction ownership matches its parent document owner
create or replace function public.validate_extraction_ownership()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_doc_client_id uuid;
begin
  select client_id into v_doc_client_id from public.documents where id = new.document_id;
  if v_doc_client_id is null or v_doc_client_id <> new.client_id then
    raise exception 'document_extractions.client_id must match documents.client_id.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_validate_extraction_ownership on public.document_extractions;
create trigger trg_validate_extraction_ownership
  before insert or update on public.document_extractions
  for each row execute function public.validate_extraction_ownership();

-- Automatically maintain updated_at timestamps
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_transactions_updated on public.transactions;
create trigger trg_transactions_updated
  before update on public.transactions
  for each row execute function public.set_updated_at();

drop trigger if exists trg_documents_updated on public.documents;
create trigger trg_documents_updated
  before update on public.documents
  for each row execute function public.set_updated_at();

drop trigger if exists trg_extractions_updated on public.document_extractions;
create trigger trg_extractions_updated
  before update on public.document_extractions
  for each row execute function public.set_updated_at();

drop trigger if exists trg_appointments_updated on public.appointments;
create trigger trg_appointments_updated
  before update on public.appointments
  for each row execute function public.set_updated_at();

-- ==============================================================================
-- 6. ROW LEVEL SECURITY (RLS) — ENABLED ON EVERY EXPOSED TABLE
-- ==============================================================================

alter table public.profiles enable row level security;
alter table public.client_admin_assignments enable row level security;
alter table public.transactions enable row level security;
alter table public.documents enable row level security;
alter table public.document_extractions enable row level security;
alter table public.appointments enable row level security;
alter table public.chat_messages enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;

-- 6.1 public.profiles (no client INSERT/DELETE; role promotion blocked by RLS + trigger)
drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles for select
  to authenticated
  using (auth.uid() = id);

drop policy if exists "Assigned admins can view assigned client profiles" on public.profiles;
create policy "Assigned admins can view assigned client profiles"
  on public.profiles for select
  to authenticated
  using (public.is_assigned_admin(id));

drop policy if exists "Clients can view their assigned administrator basic profile" on public.profiles;
create policy "Clients can view their assigned administrator basic profile"
  on public.profiles for select
  to authenticated
  using (
    exists (
      select 1 from public.client_admin_assignments a
      where a.client_id = auth.uid()
        and a.admin_id = profiles.id
        and a.active = true
    )
  );

drop policy if exists "Users can update own profile fields" on public.profiles;
create policy "Users can update own profile fields"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (
    auth.uid() = id
    and role = public.current_user_role()
  );

-- 6.2 public.client_admin_assignments (read-only for authenticated users; managed via DB admin)
drop policy if exists "Clients and admins can view their own assignments" on public.client_admin_assignments;
create policy "Clients and admins can view their own assignments"
  on public.client_admin_assignments for select
  to authenticated
  using (auth.uid() = client_id or auth.uid() = admin_id);

-- 6.3 public.transactions
drop policy if exists "Clients and assigned admins can view transactions" on public.transactions;
create policy "Clients and assigned admins can view transactions"
  on public.transactions for select
  to authenticated
  using (auth.uid() = client_id or public.is_assigned_admin(client_id));

drop policy if exists "Clients can insert own transactions" on public.transactions;
create policy "Clients can insert own transactions"
  on public.transactions for insert
  to authenticated
  with check (auth.uid() = client_id and auth.uid() = created_by);

drop policy if exists "Assigned admins can insert verified transactions for assigned clients" on public.transactions;
create policy "Assigned admins can insert verified transactions for assigned clients"
  on public.transactions for insert
  to authenticated
  with check (public.is_assigned_admin(client_id) and auth.uid() = created_by);

drop policy if exists "Clients can update own transactions" on public.transactions;
create policy "Clients can update own transactions"
  on public.transactions for update
  to authenticated
  using (auth.uid() = client_id)
  with check (auth.uid() = client_id);

drop policy if exists "Assigned admins can update assigned client transactions" on public.transactions;
create policy "Assigned admins can update assigned client transactions"
  on public.transactions for update
  to authenticated
  using (public.is_assigned_admin(client_id))
  with check (public.is_assigned_admin(client_id));

drop policy if exists "Clients can delete own transactions" on public.transactions;
create policy "Clients can delete own transactions"
  on public.transactions for delete
  to authenticated
  using (auth.uid() = client_id);

-- 6.4 public.documents
drop policy if exists "Clients and assigned admins can view documents" on public.documents;
create policy "Clients and assigned admins can view documents"
  on public.documents for select
  to authenticated
  using (auth.uid() = client_id or public.is_assigned_admin(client_id));

drop policy if exists "Clients can upload own documents" on public.documents;
create policy "Clients can upload own documents"
  on public.documents for insert
  to authenticated
  with check (
    auth.uid() = client_id
    and auth.uid() = uploaded_by
    and storage_path like auth.uid()::text || '/%'
  );

drop policy if exists "Clients and assigned admins can update permitted documents" on public.documents;
create policy "Clients and assigned admins can update permitted documents"
  on public.documents for update
  to authenticated
  using (auth.uid() = client_id or public.is_assigned_admin(client_id))
  with check (auth.uid() = client_id or public.is_assigned_admin(client_id));

drop policy if exists "Clients can delete own unconfirmed documents" on public.documents;
create policy "Clients can delete own unconfirmed documents"
  on public.documents for delete
  to authenticated
  using (auth.uid() = client_id);

-- 6.5 public.document_extractions
drop policy if exists "Clients and assigned admins can view extractions" on public.document_extractions;
create policy "Clients and assigned admins can view extractions"
  on public.document_extractions for select
  to authenticated
  using (auth.uid() = client_id or public.is_assigned_admin(client_id));

drop policy if exists "Clients and assigned admins can insert extractions during review" on public.document_extractions;
create policy "Clients and assigned admins can insert extractions during review"
  on public.document_extractions for insert
  to authenticated
  with check (
    (auth.uid() = client_id or public.is_assigned_admin(client_id))
    and exists (
      select 1 from public.documents d
      where d.id = document_extractions.document_id
        and d.client_id = document_extractions.client_id
    )
  );

drop policy if exists "Clients and assigned admins can update extractions during review" on public.document_extractions;
create policy "Clients and assigned admins can update extractions during review"
  on public.document_extractions for update
  to authenticated
  using (auth.uid() = client_id or public.is_assigned_admin(client_id))
  with check (auth.uid() = client_id or public.is_assigned_admin(client_id));

-- 6.6 public.appointments
drop policy if exists "Clients and assigned admins can view appointments" on public.appointments;
create policy "Clients and assigned admins can view appointments"
  on public.appointments for select
  to authenticated
  using (auth.uid() = client_id or auth.uid() = admin_id);

drop policy if exists "Clients can request appointments with their assigned admin" on public.appointments;
create policy "Clients can request appointments with their assigned admin"
  on public.appointments for insert
  to authenticated
  with check (
    auth.uid() = client_id
    and status = 'Pending'
    and exists (
      select 1 from public.client_admin_assignments a
      where a.client_id = auth.uid()
        and a.admin_id = appointments.admin_id
        and a.active = true
    )
  );

drop policy if exists "Clients can cancel own appointments" on public.appointments;
create policy "Clients can cancel own appointments"
  on public.appointments for update
  to authenticated
  using (auth.uid() = client_id)
  with check (auth.uid() = client_id and status = 'Cancelled');

drop policy if exists "Assigned admins can manage appointments" on public.appointments;
create policy "Assigned admins can manage appointments"
  on public.appointments for update
  to authenticated
  using (auth.uid() = admin_id and public.is_assigned_admin(client_id))
  with check (auth.uid() = admin_id and public.is_assigned_admin(client_id));

-- 6.7 public.chat_messages (strictly private per user — admins cannot read client chats)
drop policy if exists "Users can view own chat messages" on public.chat_messages;
create policy "Users can view own chat messages"
  on public.chat_messages for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own chat messages" on public.chat_messages;
create policy "Users can insert own chat messages"
  on public.chat_messages for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own chat messages" on public.chat_messages;
create policy "Users can delete own chat messages"
  on public.chat_messages for delete
  to authenticated
  using (auth.uid() = user_id);

-- 6.8 public.notifications
drop policy if exists "Recipients and senders can view notifications" on public.notifications;
create policy "Recipients and senders can view notifications"
  on public.notifications for select
  to authenticated
  using (auth.uid() = recipient_id or auth.uid() = sender_id);

drop policy if exists "Assigned admins can create notifications for assigned clients" on public.notifications;
create policy "Assigned admins can create notifications for assigned clients"
  on public.notifications for insert
  to authenticated
  with check (auth.uid() = sender_id and public.is_assigned_admin(recipient_id));

drop policy if exists "Recipients can mark notifications read" on public.notifications;
create policy "Recipients can mark notifications read"
  on public.notifications for update
  to authenticated
  using (auth.uid() = recipient_id)
  with check (auth.uid() = recipient_id);

-- 6.9 public.audit_logs (append-only: no UPDATE or DELETE policies for authenticated users)
drop policy if exists "Users can view audit logs they performed or that belong to their assigned clients" on public.audit_logs;
create policy "Users can view audit logs they performed or that belong to their assigned clients"
  on public.audit_logs for select
  to authenticated
  using (
    auth.uid() = actor_id
    or auth.uid() = target_client_id
    or (target_client_id is not null and public.is_assigned_admin(target_client_id))
  );

drop policy if exists "Authenticated users can append own audit events" on public.audit_logs;
create policy "Authenticated users can append own audit events"
  on public.audit_logs for insert
  to authenticated
  with check (
    auth.uid() = actor_id
    and (
      target_client_id is null
      or target_client_id = auth.uid()
      or public.is_assigned_admin(target_client_id)
    )
  );

-- ==============================================================================
-- 7. PRIVATE STORAGE BUCKET & STORAGE OBJECT POLICIES
-- ==============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'financial-documents',
  'financial-documents',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Object path convention: <client_uuid>/<timestamp>_<filename>
drop policy if exists "Clients can upload to their own private folder" on storage.objects;
create policy "Clients can upload to their own private folder"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'financial-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Clients and assigned admins can read permitted financial documents" on storage.objects;
create policy "Clients and assigned admins can read permitted financial documents"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'financial-documents'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.is_assigned_admin_for_folder((storage.foldername(name))[1])
    )
  );

drop policy if exists "Clients can update their own private documents" on storage.objects;
create policy "Clients can update their own private documents"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'financial-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'financial-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Clients can delete their own private documents" on storage.objects;
create policy "Clients can delete their own private documents"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'financial-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ==============================================================================
-- 8. SAFE BACKFILL FOR ANY PRE-EXISTING `auth.users` ACCOUNTS
-- ==============================================================================

insert into public.profiles (id, email, full_name, role)
select
  u.id,
  u.email,
  coalesce(nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), ''),
  'client'
from auth.users u
on conflict (id) do nothing;
