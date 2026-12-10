-- ==============================================================================
-- PennyWise Pro — Canadian Tax & Financial Management
-- Hardened Supabase PostgreSQL Migration (`pennywise_schema_v2.sql`)
--
-- Keeps the exact 9 tables, Supabase Auth, Private Storage, and free-tier design.
--
-- Security & Integrity Fixes Incorporated in v2:
--   1. Clients cannot forge or alter transaction `status = 'verified'`,
--      `verified_by`, or `verified_at`, and cannot mutate/delete verified entries.
--   2. AI extraction review fields (`reviewed_by`, `reviewed_at`,
--      `confirmed_transaction_id`, `raw_ai_payload`) and `documents.status = 'Confirmed'`
--      are protected against client tampering; includes controlled RPC
--      `public.approve_document_extraction(...)` for assigned administrators.
--   3. Direct client/admin INSERT, UPDATE, and DELETE on `public.audit_logs` are
--      blocked; trusted audit events are generated automatically by database
--      triggers and `service_role` backend workflows.
--   4. Overlapping Confirmed appointments for the same administrator are blocked
--      atomically across both `start_time` and `duration_minutes` using a
--      GiST exclusion constraint (`btree_gist`).
--   5. Confirmed documents (and documents linked to verified transactions) cannot
--      be deleted or overwritten in either `public.documents` or `storage.objects`;
--      client uploads must exist in `financial-documents` before metadata insert.
--   6. Record ownership (`client_id`, `created_by`, `uploaded_by`, `storage_path`,
--      `document_id`, `admin_id`) is immutable on UPDATE; cross-client receipt
--      and extraction references are rejected by triggers.
--   7. `public.profiles.email` stays synchronized with `auth.users.email` via
--      trigger, while client-side `email` and `role` edits are blocked at both
--      RLS and trigger layers.
--
-- Execution Order:
--   1. Extensions (`pgcrypto`, `btree_gist`)
--   2. Tables & Constraints (strict FK dependency order)
--   3. Indexes
--   4. Security Helper Functions & Grants
--   5. Internal Audit Logger & Integrity/Sync Triggers
--   6. Controlled Verification Workflow RPC (`approve_document_extraction`)
--   7. Row Level Security (RLS) Policies on all 9 `public` tables
--   8. Private Storage Bucket (`financial-documents`) & Storage RLS Policies
--   9. Safe Idempotent Backfill for Any Pre-Existing `auth.users` Accounts
--  10. Post-Execution Verification Queries & Security Test Scenarios (commented)
-- ==============================================================================

-- ==============================================================================
-- 1. EXTENSIONS
-- ==============================================================================

create extension if not exists "pgcrypto";
create extension if not exists "btree_gist";

-- ==============================================================================
-- 2. TABLES & CONSTRAINTS (STRICT FOREIGN-KEY DEPENDENCY ORDER)
-- ==============================================================================

-- 2.1 User Profiles & Roles (1:1 with Supabase Auth `auth.users`, no password column)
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

-- 2.2 Administrator-to-Client Assignments (strictly controls admin scope)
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
  updated_at timestamptz not null default now(),
  constraint chk_transaction_verification_consistency check (
    (status = 'recorded' and verified_by is null and verified_at is null)
    or (status = 'verified' and verified_by is not null and verified_at is not null)
  )
);

-- 2.5 AI Document Extractions (editable drafts until authorized review approval)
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
  updated_at timestamptz not null default now(),
  constraint chk_extraction_review_consistency check (
    (reviewed_by is null and reviewed_at is null and confirmed_transaction_id is null)
    or (reviewed_by is not null and reviewed_at is not null)
  )
);

-- 2.6 Appointments (prevents overlapping Confirmed slots across start_time + duration_minutes)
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
  constraint chk_appointment_distinct_users check (client_id <> admin_id),
  -- Half-open interval [start, end): back-to-back slots (e.g. 10:00-10:30 & 10:30-11:00)
  -- are allowed, while any partial or full overlap for the same admin is rejected atomically.
  constraint excl_confirmed_admin_overlap exclude using gist (
    admin_id with =,
    tsrange(
      appointment_date + start_time,
      (appointment_date + start_time) + make_interval(mins => duration_minutes),
      '[)'
    ) with &&
  ) where (status = 'Confirmed')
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

-- 2.9 Audit Logs (immutable, backend/trigger-generated activity trail)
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

create index if not exists idx_transactions_receipt_doc
  on public.transactions (receipt_document_id)
  where receipt_document_id is not null;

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

-- True only in direct SQL Editor (`postgres`) or `service_role` backend calls
create or replace function public.is_service_or_db_admin()
returns boolean
language sql
stable
set search_path = public
as $$
  select
    coalesce(current_setting('request.jwt.claim.role', true), '') in ('', 'service_role')
    and auth.uid() is null;
$$;

-- True inside trusted internal SECURITY DEFINER triggers/RPCs or service/DBA sessions
create or replace function public.is_trusted_backend_context()
returns boolean
language sql
stable
set search_path = public
as $$
  select
    public.is_service_or_db_admin()
    or current_setting('app.trusted_workflow', true) = 'true';
$$;

-- Safely read the authenticated user's role without recursive RLS evaluation
create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid();
$$;

-- Safely read the authenticated user's email without recursive RLS evaluation
create or replace function public.current_user_email()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select email from public.profiles where id = auth.uid();
$$;

-- True only when auth.uid() is an active assigned administrator for target_client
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

-- Internal helper: check whether a document at storage_path is Confirmed (used by Storage RLS)
create or replace function public.is_confirmed_storage_document(p_storage_path text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.documents d
    where d.storage_path = p_storage_path
      and d.status = 'Confirmed'
  );
$$;

-- Tighten function execution privileges (never expose helpers to `anon`/`public`)
revoke all on function public.is_service_or_db_admin() from public;
grant execute on function public.is_service_or_db_admin() to authenticated;

revoke all on function public.is_trusted_backend_context() from public;
grant execute on function public.is_trusted_backend_context() to authenticated;

revoke all on function public.current_user_role() from public;
grant execute on function public.current_user_role() to authenticated;

revoke all on function public.current_user_email() from public;
grant execute on function public.current_user_email() to authenticated;

revoke all on function public.is_assigned_admin(uuid) from public;
grant execute on function public.is_assigned_admin(uuid) to authenticated;

revoke all on function public.is_assigned_admin_for_folder(text) from public;
grant execute on function public.is_assigned_admin_for_folder(text) to authenticated;

revoke all on function public.is_confirmed_storage_document(text) from public;
grant execute on function public.is_confirmed_storage_document(text) to authenticated;

-- ==============================================================================
-- 5. INTERNAL AUDIT LOGGER & INTEGRITY / SYNC TRIGGERS
-- ==============================================================================

-- 5.1 Controlled Internal Audit Event Writer (NOT callable by anon/authenticated)
create or replace function public.record_audit_event(
  p_actor_id uuid,
  p_target_client_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id uuid default null,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Skip gracefully if actor profile does not exist (e.g. during auth.users cascade delete)
  if p_actor_id is null or not exists (select 1 from public.profiles where id = p_actor_id) then
    return;
  end if;

  perform set_config('app.trusted_workflow', 'true', true);

  insert into public.audit_logs (
    actor_id,
    target_client_id,
    action,
    entity_type,
    entity_id,
    metadata
  ) values (
    p_actor_id,
    p_target_client_id,
    p_action,
    p_entity_type,
    p_entity_id,
    coalesce(p_metadata, '{}'::jsonb)
  );
end;
$$;

revoke all on function public.record_audit_event(uuid, uuid, text, text, uuid, jsonb) from public, anon, authenticated;

-- 5.2 Audit Logs Immutability & Direct-Write Guard (Fix 3)
create or replace function public.guard_audit_logs()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if not public.is_trusted_backend_context() then
      raise exception 'Direct writes to audit_logs are prohibited. Audit events are backend-generated.';
    end if;
    return new;
  end if;

  raise exception 'audit_logs records are immutable and cannot be updated or deleted.';
end;
$$;

drop trigger if exists trg_guard_audit_logs on public.audit_logs;
create trigger trg_guard_audit_logs
  before insert or update or delete on public.audit_logs
  for each row execute function public.guard_audit_logs();

-- 5.3 Auth -> Profiles Sync Triggers (Fix 7)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform set_config('app.trusted_workflow', 'true', true);

  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), ''),
    'client' -- Always assign client role on signup; ignore any client-supplied role metadata
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Keep public.profiles.email synchronized whenever Supabase Auth updates email
create or replace function public.handle_auth_user_email_sync()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is not null and new.email is distinct from old.email then
    perform set_config('app.trusted_workflow', 'true', true);
    update public.profiles
      set email = new.email,
          updated_at = now()
    where id = new.id
      and email is distinct from new.email;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_email_updated on auth.users;
create trigger on_auth_user_email_updated
  after update of email on auth.users
  for each row execute function public.handle_auth_user_email_sync();

-- 5.4 Profiles Guard Trigger: Block unauthorized role & email edits + audit role changes (Fix 7)
create or replace function public.guard_profile_changes()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.role is distinct from old.role then
    if not public.is_service_or_db_admin() then
      raise exception 'Role changes are strictly restricted to database administrators.';
    end if;
  end if;

  if new.email is distinct from old.email then
    if not public.is_trusted_backend_context() then
      raise exception 'Profile email is managed by Supabase Auth and cannot be edited directly.';
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_guard_profile_changes on public.profiles;
create trigger trg_guard_profile_changes
  before update on public.profiles
  for each row execute function public.guard_profile_changes();

create or replace function public.audit_profile_role_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role then
    perform public.record_audit_event(
      coalesce(auth.uid(), new.id),
      case when new.role = 'client' or old.role = 'client' then new.id else null end,
      'profile_role_changed',
      'profile',
      new.id,
      jsonb_build_object(
        'old_role', old.role,
        'new_role', new.role,
        'changed_by_db_admin', (auth.uid() is null)
      )
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_audit_profile_role_change on public.profiles;
create trigger trg_audit_profile_role_change
  after update of role on public.profiles
  for each row execute function public.audit_profile_role_change();

-- 5.5 Assignment Role Integrity & Audit Trigger (Fix 6)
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

create or replace function public.audit_assignment_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.record_audit_event(
      coalesce(auth.uid(), new.admin_id),
      new.client_id,
      'client_admin_assigned',
      'client_admin_assignment',
      new.id,
      jsonb_build_object('admin_id', new.admin_id, 'active', new.active)
    );
    return new;
  elsif tg_op = 'UPDATE' then
    perform public.record_audit_event(
      coalesce(auth.uid(), new.admin_id),
      new.client_id,
      'client_admin_assignment_updated',
      'client_admin_assignment',
      new.id,
      jsonb_build_object('admin_id', new.admin_id, 'active', new.active)
    );
    return new;
  else
    perform public.record_audit_event(
      coalesce(auth.uid(), old.admin_id),
      old.client_id,
      'client_admin_assignment_removed',
      'client_admin_assignment',
      old.id,
      jsonb_build_object('admin_id', old.admin_id)
    );
    return old;
  end if;
end;
$$;

drop trigger if exists trg_audit_assignment_change on public.client_admin_assignments;
create trigger trg_audit_assignment_change
  after insert or update or delete on public.client_admin_assignments
  for each row execute function public.audit_assignment_change();

-- 5.6 Documents Integrity, Storage Consistency, Delete Restriction & Audit Triggers (Fixes 2, 5, 6)
create or replace function public.guard_document_integrity()
returns trigger
language plpgsql
security definer
set search_path = public, storage
as $$
declare
  v_trusted boolean := public.is_trusted_backend_context();
  v_is_admin boolean := public.is_assigned_admin(coalesce(new.client_id, old.client_id));
begin
  if tg_op = 'INSERT' then
    if not v_trusted then
      -- Clients may only register newly uploaded files in their own storage folder
      if new.status <> 'Uploaded' then
        raise exception 'New client document uploads must start with status = Uploaded.';
      end if;

      if not exists (
        select 1
        from storage.objects o
        where o.bucket_id = 'financial-documents'
          and o.name = new.storage_path
      ) then
        raise exception 'Private storage object (%) must be uploaded before creating document metadata.', new.storage_path;
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    -- Immutable ownership and file binding fields
    if not v_trusted then
      if new.client_id <> old.client_id
         or new.uploaded_by <> old.uploaded_by
         or new.storage_path <> old.storage_path
         or new.mime_type <> old.mime_type
         or new.file_size_bytes <> old.file_size_bytes then
        raise exception 'Document ownership and storage file binding fields are immutable.';
      end if;

      if not v_is_admin then
        -- Clients cannot alter confirmed documents or change workflow status to Confirmed/Processing
        if old.status = 'Confirmed' then
          raise exception 'Confirmed financial documents cannot be modified by clients.';
        end if;
        if new.status is distinct from old.status then
          raise exception 'Clients cannot manually change document review status.';
        end if;
      end if;
    end if;

    new.updated_at := now();
    return new;
  end if;

  if tg_op = 'DELETE' then
    if not v_trusted then
      if old.status = 'Confirmed' then
        raise exception 'Confirmed financial documents cannot be deleted.';
      end if;

      if exists (
        select 1
        from public.transactions t
        where t.receipt_document_id = old.id
          and t.status = 'verified'
      ) then
        raise exception 'Documents linked to verified financial transactions cannot be deleted.';
      end if;
    end if;
    return old;
  end if;

  return null;
end;
$$;

drop trigger if exists trg_guard_document_integrity on public.documents;
create trigger trg_guard_document_integrity
  before insert or update or delete on public.documents
  for each row execute function public.guard_document_integrity();

create or replace function public.audit_document_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.record_audit_event(
      coalesce(auth.uid(), new.uploaded_by),
      new.client_id,
      'document_uploaded',
      'document',
      new.id,
      jsonb_build_object('file_name', new.file_name, 'document_type', new.document_type)
    );
    return new;
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
    perform public.record_audit_event(
      coalesce(auth.uid(), new.uploaded_by),
      new.client_id,
      'document_status_changed',
      'document',
      new.id,
      jsonb_build_object('file_name', new.file_name, 'old_status', old.status, 'new_status', new.status)
    );
    return new;
  elsif tg_op = 'DELETE' then
    perform public.record_audit_event(
      coalesce(auth.uid(), old.uploaded_by),
      old.client_id,
      'document_deleted',
      'document',
      old.id,
      jsonb_build_object('file_name', old.file_name, 'previous_status', old.status)
    );
    return old;
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_audit_document_events on public.documents;
create trigger trg_audit_document_events
  after insert or update or delete on public.documents
  for each row execute function public.audit_document_events();

-- 5.7 Transactions Verification Guard, Ownership Guard & Audit Trigger (Fixes 1, 6)
create or replace function public.guard_transaction_integrity()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_trusted boolean := public.is_trusted_backend_context();
  v_is_admin boolean := public.is_assigned_admin(coalesce(new.client_id, old.client_id));
begin
  -- Validate same-client receipt document reference (prevents cross-client linking)
  if tg_op in ('INSERT', 'UPDATE') and new.receipt_document_id is not null then
    if not exists (
      select 1
      from public.documents d
      where d.id = new.receipt_document_id
        and d.client_id = new.client_id
    ) then
      raise exception 'receipt_document_id must reference a document belonging to the same client.';
    end if;
  end if;

  if tg_op = 'INSERT' then
    if not v_trusted then
      if v_is_admin then
        if new.status = 'verified' then
          new.verified_by := auth.uid();
          new.verified_at := now();
        else
          new.verified_by := null;
          new.verified_at := null;
        end if;
      else
        -- Clients cannot self-verify transactions on insert
        if new.status <> 'recorded' or new.verified_by is not null or new.verified_at is not null then
          raise exception 'Clients cannot create pre-verified transactions. Verification requires an authorized workflow.';
        end if;
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if not v_trusted then
      -- Immutable ownership fields
      if new.client_id <> old.client_id or new.created_by <> old.created_by then
        raise exception 'Transaction ownership fields (client_id, created_by) are immutable.';
      end if;

      if v_is_admin then
        if new.status = 'verified' and old.status = 'recorded' then
          new.verified_by := auth.uid();
          new.verified_at := now();
        elsif new.status = 'verified' and old.status = 'verified' then
          -- Preserve original verifier stamp unless re-verifying explicitly as self
          if new.verified_by is distinct from old.verified_by and new.verified_by <> auth.uid() then
            raise exception 'Administrators cannot attribute verification to another user.';
          end if;
        elsif new.status = 'recorded' then
          new.verified_by := null;
          new.verified_at := null;
        end if;
      else
        -- Clients cannot mutate verified transactions or alter verification fields
        if old.status = 'verified' then
          raise exception 'Verified financial transactions cannot be modified by clients.';
        end if;
        if new.status is distinct from old.status
           or new.verified_by is distinct from old.verified_by
           or new.verified_at is distinct from old.verified_at then
          raise exception 'Clients cannot change transaction verification status, verified_by, or verified_at.';
        end if;
      end if;
    end if;

    new.updated_at := now();
    return new;
  end if;

  if tg_op = 'DELETE' then
    if not v_trusted and not v_is_admin and old.status = 'verified' then
      raise exception 'Verified financial transactions cannot be deleted by clients.';
    end if;
    return old;
  end if;

  return null;
end;
$$;

drop trigger if exists trg_guard_transaction_integrity on public.transactions;
create trigger trg_guard_transaction_integrity
  before insert or update or delete on public.transactions
  for each row execute function public.guard_transaction_integrity();

create or replace function public.audit_transaction_verification()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (tg_op = 'INSERT' and new.status = 'verified')
     or (tg_op = 'UPDATE' and new.status = 'verified' and old.status is distinct from 'verified') then
    perform public.record_audit_event(
      coalesce(auth.uid(), new.verified_by, new.created_by),
      new.client_id,
      'transaction_verified',
      'transaction',
      new.id,
      jsonb_build_object(
        'merchant', new.merchant,
        'type', new.type,
        'amount', new.amount,
        'verified_by', new.verified_by
      )
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_audit_transaction_verification on public.transactions;
create trigger trg_audit_transaction_verification
  after insert or update on public.transactions
  for each row execute function public.audit_transaction_verification();

-- 5.8 AI Document Extractions Guard & Audit Triggers (Fixes 2, 6)
create or replace function public.guard_document_extraction_integrity()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_doc_client_id uuid;
  v_trusted boolean := public.is_trusted_backend_context();
  v_is_admin boolean := public.is_assigned_admin(new.client_id);
begin
  -- Verify parent document belongs to new.client_id
  select client_id into v_doc_client_id from public.documents where id = new.document_id;
  if v_doc_client_id is null or v_doc_client_id <> new.client_id then
    raise exception 'document_extractions.client_id must match documents.client_id.';
  end if;

  -- Verify linked confirmed transaction belongs to the same client
  if new.confirmed_transaction_id is not null then
    if not exists (
      select 1
      from public.transactions t
      where t.id = new.confirmed_transaction_id
        and t.client_id = new.client_id
    ) then
      raise exception 'confirmed_transaction_id must reference a transaction belonging to the same client.';
    end if;
  end if;

  if tg_op = 'INSERT' then
    if not v_trusted then
      if not v_is_admin then
        raise exception 'Clients cannot directly insert AI extraction review records.';
      end if;
      -- Assigned admin inserting an extraction must stamp themselves if marking reviewed
      if new.reviewed_by is not null or new.reviewed_at is not null or new.confirmed_transaction_id is not null then
        new.reviewed_by := auth.uid();
        new.reviewed_at := now();
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if not v_trusted then
      if new.document_id <> old.document_id or new.client_id <> old.client_id then
        raise exception 'Extraction ownership fields (document_id, client_id) are immutable.';
      end if;

      -- Preserve raw Gemini output immutably for auditability
      if new.raw_ai_payload is distinct from old.raw_ai_payload then
        raise exception 'raw_ai_payload is immutable after AI extraction.';
      end if;

      if v_is_admin then
        if new.reviewed_by is not null or new.reviewed_at is not null or new.confirmed_transaction_id is not null then
          new.reviewed_by := auth.uid();
          new.reviewed_at := coalesce(new.reviewed_at, now());
        end if;
      else
        -- Clients may edit suggested draft fields BEFORE review, but NEVER review/approval fields
        if old.reviewed_at is not null then
          raise exception 'Reviewed AI extractions cannot be modified by clients.';
        end if;
        if new.reviewed_by is distinct from old.reviewed_by
           or new.reviewed_at is distinct from old.reviewed_at
           or new.confirmed_transaction_id is distinct from old.confirmed_transaction_id then
          raise exception 'Clients cannot mark AI extraction results as reviewed or approved.';
        end if;
      end if;
    end if;

    new.updated_at := now();
    return new;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_extraction_integrity on public.document_extractions;
create trigger trg_guard_extraction_integrity
  before insert or update on public.document_extractions
  for each row execute function public.guard_document_extraction_integrity();

create or replace function public.audit_extraction_review()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.reviewed_at is not null and (tg_op = 'INSERT' or old.reviewed_at is null or new.confirmed_transaction_id is distinct from old.confirmed_transaction_id) then
    perform public.record_audit_event(
      coalesce(auth.uid(), new.reviewed_by, new.client_id),
      new.client_id,
      'document_extraction_reviewed',
      'document_extraction',
      new.id,
      jsonb_build_object(
        'document_id', new.document_id,
        'reviewed_by', new.reviewed_by,
        'confirmed_transaction_id', new.confirmed_transaction_id
      )
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_audit_extraction_review on public.document_extractions;
create trigger trg_audit_extraction_review
  after insert or update on public.document_extractions
  for each row execute function public.audit_extraction_review();

-- 5.9 Appointments Integrity & Audit Triggers (Fixes 4, 6)
create or replace function public.guard_appointment_integrity()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_trusted boolean := public.is_trusted_backend_context();
  v_is_admin boolean := (auth.uid() = new.admin_id and public.is_assigned_admin(new.client_id));
begin
  if tg_op = 'INSERT' then
    if not exists (
      select 1
      from public.client_admin_assignments a
      join public.profiles p_admin on p_admin.id = a.admin_id
      join public.profiles p_client on p_client.id = a.client_id
      where a.client_id = new.client_id
        and a.admin_id = new.admin_id
        and a.active = true
        and p_admin.role = 'admin'
        and p_client.role = 'client'
    ) then
      raise exception 'Appointments require an active assignment between a client and an administrator.';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if not v_trusted then
      -- Ownership fields are immutable
      if new.client_id <> old.client_id or new.admin_id <> old.admin_id then
        raise exception 'Appointment ownership fields (client_id, admin_id) are immutable.';
      end if;

      if not v_is_admin then
        -- Clients may only cancel their own appointment without altering slot/notes
        if new.status <> 'Cancelled'
           or new.appointment_date <> old.appointment_date
           or new.start_time <> old.start_time
           or new.duration_minutes <> old.duration_minutes
           or new.reason <> old.reason
           or new.admin_notes is distinct from old.admin_notes then
          raise exception 'Clients may only cancel their own appointment without modifying schedule details or admin notes.';
        end if;
      end if;
    end if;

    new.updated_at := now();
    return new;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_appointment_integrity on public.appointments;
create trigger trg_guard_appointment_integrity
  before insert or update on public.appointments
  for each row execute function public.guard_appointment_integrity();

create or replace function public.audit_appointment_events()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    perform public.record_audit_event(
      coalesce(auth.uid(), new.admin_id, new.client_id),
      new.client_id,
      case new.status
        when 'Confirmed' then 'appointment_confirmed'
        when 'Rescheduled' then 'appointment_rescheduled'
        when 'Cancelled' then 'appointment_cancelled'
        else 'appointment_updated'
      end,
      'appointment',
      new.id,
      jsonb_build_object(
        'appointment_date', new.appointment_date,
        'start_time', new.start_time,
        'duration_minutes', new.duration_minutes,
        'old_status', old.status,
        'new_status', new.status
      )
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_audit_appointment_events on public.appointments;
create trigger trg_audit_appointment_events
  after update on public.appointments
  for each row execute function public.audit_appointment_events();

-- 5.10 Notifications Integrity & Audit Triggers (Fix 6)
create or replace function public.guard_notification_update()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if not public.is_trusted_backend_context() then
    -- Recipients may only toggle is_read; all notification metadata is immutable
    if new.recipient_id <> old.recipient_id
       or new.sender_id is distinct from old.sender_id
       or new.type <> old.type
       or new.title <> old.title
       or new.message <> old.message
       or new.email_delivery_status <> old.email_delivery_status then
      raise exception 'Notification content and ownership fields are immutable; only is_read may be updated.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_notification_update on public.notifications;
create trigger trg_guard_notification_update
  before update on public.notifications
  for each row execute function public.guard_notification_update();

create or replace function public.audit_notification_created()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.type = 'missing_document_request' then
    perform public.record_audit_event(
      coalesce(auth.uid(), new.sender_id, new.recipient_id),
      new.recipient_id,
      'missing_document_requested',
      'notification',
      new.id,
      jsonb_build_object('title', new.title, 'email_delivery_status', new.email_delivery_status)
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_audit_notification_created on public.notifications;
create trigger trg_audit_notification_created
  after insert on public.notifications
  for each row execute function public.audit_notification_created();

-- Revoke direct invocation of all trigger functions from public/anon/authenticated
revoke all on function public.guard_audit_logs() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.handle_auth_user_email_sync() from public, anon, authenticated;
revoke all on function public.guard_profile_changes() from public, anon, authenticated;
revoke all on function public.audit_profile_role_change() from public, anon, authenticated;
revoke all on function public.validate_client_admin_assignment() from public, anon, authenticated;
revoke all on function public.audit_assignment_change() from public, anon, authenticated;
revoke all on function public.guard_document_integrity() from public, anon, authenticated;
revoke all on function public.audit_document_events() from public, anon, authenticated;
revoke all on function public.guard_transaction_integrity() from public, anon, authenticated;
revoke all on function public.audit_transaction_verification() from public, anon, authenticated;
revoke all on function public.guard_document_extraction_integrity() from public, anon, authenticated;
revoke all on function public.audit_extraction_review() from public, anon, authenticated;
revoke all on function public.guard_appointment_integrity() from public, anon, authenticated;
revoke all on function public.audit_appointment_events() from public, anon, authenticated;
revoke all on function public.guard_notification_update() from public, anon, authenticated;
revoke all on function public.audit_notification_created() from public, anon, authenticated;

-- ==============================================================================
-- 6. CONTROLLED VERIFICATION WORKFLOW RPC (ASSIGNED ADMINISTRATORS ONLY)
-- ==============================================================================

-- Atomically approves/corrects an AI extraction, optionally creates a verified
-- transaction, marks the document Confirmed, and records trusted audit events.
create or replace function public.approve_document_extraction(
  p_document_id uuid,
  p_type text,
  p_date date,
  p_amount numeric(12, 2),
  p_merchant text,
  p_category text,
  p_income numeric(12, 2) default null,
  p_tax_deducted numeric(12, 2) default null,
  p_create_verified_transaction boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_doc public.documents%rowtype;
  v_tx_id uuid := null;
  v_ext_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;

  select * into v_doc from public.documents where id = p_document_id;
  if not found then
    raise exception 'Document not found.';
  end if;

  if not public.is_assigned_admin(v_doc.client_id) then
    raise exception 'Only an assigned tax administrator may approve AI extractions and confirm documents.';
  end if;

  perform set_config('app.trusted_workflow', 'true', true);

  if p_create_verified_transaction and v_doc.status <> 'Confirmed' then
    insert into public.transactions (
      client_id,
      created_by,
      type,
      amount,
      category,
      merchant,
      description,
      transaction_date,
      status,
      receipt_document_id,
      verified_by,
      verified_at
    ) values (
      v_doc.client_id,
      auth.uid(),
      p_type,
      p_amount,
      p_category,
      coalesce(trim(p_merchant), ''),
      'Confirmed from ' || v_doc.file_name,
      p_date,
      'verified',
      v_doc.id,
      auth.uid(),
      now()
    )
    returning id into v_tx_id;
  end if;

  insert into public.document_extractions (
    document_id,
    client_id,
    suggested_transaction_type,
    suggested_date,
    suggested_amount,
    suggested_merchant,
    suggested_category,
    suggested_income,
    suggested_tax_deducted,
    reviewed_by,
    reviewed_at,
    confirmed_transaction_id
  ) values (
    v_doc.id,
    v_doc.client_id,
    p_type,
    p_date,
    p_amount,
    trim(p_merchant),
    trim(p_category),
    p_income,
    p_tax_deducted,
    auth.uid(),
    now(),
    v_tx_id
  )
  on conflict (document_id) do update
    set suggested_transaction_type = excluded.suggested_transaction_type,
        suggested_date = excluded.suggested_date,
        suggested_amount = excluded.suggested_amount,
        suggested_merchant = excluded.suggested_merchant,
        suggested_category = excluded.suggested_category,
        suggested_income = excluded.suggested_income,
        suggested_tax_deducted = excluded.suggested_tax_deducted,
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        confirmed_transaction_id = coalesce(excluded.confirmed_transaction_id, public.document_extractions.confirmed_transaction_id),
        updated_at = now()
  returning id into v_ext_id;

  update public.documents
    set status = 'Confirmed',
        updated_at = now()
  where id = v_doc.id;

  return jsonb_build_object(
    'document_id', v_doc.id,
    'extraction_id', v_ext_id,
    'confirmed_transaction_id', v_tx_id,
    'status', 'Confirmed'
  );
end;
$$;

revoke all on function public.approve_document_extraction(uuid, text, date, numeric, text, text, numeric, numeric, boolean) from public, anon;
grant execute on function public.approve_document_extraction(uuid, text, date, numeric, text, text, numeric, numeric, boolean) to authenticated;

-- ==============================================================================
-- 7. ROW LEVEL SECURITY (RLS) — ENABLED ON EVERY EXPOSED TABLE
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

-- 7.1 public.profiles (no client INSERT/DELETE; role & email locked by RLS + trigger)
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
    and email = public.current_user_email()
  );

-- 7.2 public.client_admin_assignments (read-only for authenticated; managed by DB admin / service_role)
drop policy if exists "Clients and admins can view their own assignments" on public.client_admin_assignments;
create policy "Clients and admins can view their own assignments"
  on public.client_admin_assignments for select
  to authenticated
  using (auth.uid() = client_id or auth.uid() = admin_id);

-- 7.3 public.transactions
drop policy if exists "Clients and assigned admins can view transactions" on public.transactions;
create policy "Clients and assigned admins can view transactions"
  on public.transactions for select
  to authenticated
  using (auth.uid() = client_id or public.is_assigned_admin(client_id));

drop policy if exists "Clients can insert own recorded transactions" on public.transactions;
drop policy if exists "Clients can insert own transactions" on public.transactions;
create policy "Clients can insert own recorded transactions"
  on public.transactions for insert
  to authenticated
  with check (
    auth.uid() = client_id
    and auth.uid() = created_by
    and status = 'recorded'
    and verified_by is null
    and verified_at is null
  );

drop policy if exists "Assigned admins can insert transactions for assigned clients" on public.transactions;
drop policy if exists "Assigned admins can insert verified transactions for assigned clients" on public.transactions;
create policy "Assigned admins can insert transactions for assigned clients"
  on public.transactions for insert
  to authenticated
  with check (
    public.is_assigned_admin(client_id)
    and auth.uid() = created_by
    and (
      (status = 'recorded' and verified_by is null and verified_at is null)
      or (status = 'verified' and verified_by = auth.uid() and verified_at is not null)
    )
  );

drop policy if exists "Clients can update own unverified transactions" on public.transactions;
drop policy if exists "Clients can update own transactions" on public.transactions;
create policy "Clients can update own unverified transactions"
  on public.transactions for update
  to authenticated
  using (auth.uid() = client_id and status = 'recorded')
  with check (
    auth.uid() = client_id
    and status = 'recorded'
    and verified_by is null
    and verified_at is null
  );

drop policy if exists "Assigned admins can update assigned client transactions" on public.transactions;
create policy "Assigned admins can update assigned client transactions"
  on public.transactions for update
  to authenticated
  using (public.is_assigned_admin(client_id))
  with check (
    public.is_assigned_admin(client_id)
    and (
      (status = 'recorded' and verified_by is null and verified_at is null)
      or (status = 'verified' and verified_by is not null and verified_at is not null)
    )
  );

drop policy if exists "Clients can delete own unverified transactions" on public.transactions;
drop policy if exists "Clients can delete own transactions" on public.transactions;
create policy "Clients can delete own unverified transactions"
  on public.transactions for delete
  to authenticated
  using (auth.uid() = client_id and status = 'recorded');

-- 7.4 public.documents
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
    and status = 'Uploaded'
    and storage_path like auth.uid()::text || '/%'
  );

drop policy if exists "Clients can update own unconfirmed document metadata" on public.documents;
drop policy if exists "Clients and assigned admins can update permitted documents" on public.documents;
create policy "Clients can update own unconfirmed document metadata"
  on public.documents for update
  to authenticated
  using (auth.uid() = client_id and status <> 'Confirmed')
  with check (auth.uid() = client_id and status <> 'Confirmed');

drop policy if exists "Assigned admins can update assigned client documents" on public.documents;
create policy "Assigned admins can update assigned client documents"
  on public.documents for update
  to authenticated
  using (public.is_assigned_admin(client_id))
  with check (public.is_assigned_admin(client_id));

drop policy if exists "Clients can delete own unconfirmed documents" on public.documents;
create policy "Clients can delete own unconfirmed documents"
  on public.documents for delete
  to authenticated
  using (auth.uid() = client_id and status <> 'Confirmed');

-- 7.5 public.document_extractions
drop policy if exists "Clients and assigned admins can view extractions" on public.document_extractions;
create policy "Clients and assigned admins can view extractions"
  on public.document_extractions for select
  to authenticated
  using (auth.uid() = client_id or public.is_assigned_admin(client_id));

drop policy if exists "Assigned admins can insert extractions during review" on public.document_extractions;
drop policy if exists "Clients and assigned admins can insert extractions during review" on public.document_extractions;
create policy "Assigned admins can insert extractions during review"
  on public.document_extractions for insert
  to authenticated
  with check (
    public.is_assigned_admin(client_id)
    and exists (
      select 1 from public.documents d
      where d.id = document_extractions.document_id
        and d.client_id = document_extractions.client_id
    )
  );

drop policy if exists "Clients can edit unreviewed extraction draft suggestions" on public.document_extractions;
drop policy if exists "Clients and assigned admins can update extractions during review" on public.document_extractions;
create policy "Clients can edit unreviewed extraction draft suggestions"
  on public.document_extractions for update
  to authenticated
  using (auth.uid() = client_id and reviewed_at is null)
  with check (
    auth.uid() = client_id
    and reviewed_by is null
    and reviewed_at is null
    and confirmed_transaction_id is null
  );

drop policy if exists "Assigned admins can review and approve extractions" on public.document_extractions;
create policy "Assigned admins can review and approve extractions"
  on public.document_extractions for update
  to authenticated
  using (public.is_assigned_admin(client_id))
  with check (
    public.is_assigned_admin(client_id)
    and (reviewed_by is null or reviewed_by = auth.uid())
  );

-- 7.6 public.appointments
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
    and admin_notes is null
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

-- 7.7 public.chat_messages (strictly private per user — admins cannot read client chats)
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

-- 7.8 public.notifications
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

-- 7.9 public.audit_logs (READ-ONLY for authenticated users; NO INSERT/UPDATE/DELETE policies)
drop policy if exists "Authenticated users can append own audit events" on public.audit_logs;
drop policy if exists "Users can view audit logs they performed or that belong to their assigned clients" on public.audit_logs;
create policy "Users can view audit logs they performed or that belong to their assigned clients"
  on public.audit_logs for select
  to authenticated
  using (
    auth.uid() = actor_id
    or auth.uid() = target_client_id
    or (target_client_id is not null and public.is_assigned_admin(target_client_id))
  );

-- ==============================================================================
-- 8. PRIVATE STORAGE BUCKET & STORAGE OBJECT POLICIES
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
drop policy if exists "Clients can update their own unconfirmed private documents" on storage.objects;
create policy "Clients can update their own unconfirmed private documents"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'financial-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not public.is_confirmed_storage_document(name)
  )
  with check (
    bucket_id = 'financial-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not public.is_confirmed_storage_document(name)
  );

drop policy if exists "Clients can delete their own private documents" on storage.objects;
drop policy if exists "Clients can delete their own unconfirmed private documents" on storage.objects;
create policy "Clients can delete their own unconfirmed private documents"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'financial-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not public.is_confirmed_storage_document(name)
  );

-- ==============================================================================
-- 9. SAFE IDEMPOTENT BACKFILL FOR ANY PRE-EXISTING `auth.users` ACCOUNTS
-- ==============================================================================

insert into public.profiles (id, email, full_name, role)
select
  u.id,
  u.email,
  coalesce(nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), ''),
  'client'
from auth.users u
on conflict (id) do nothing;

-- ==============================================================================
-- 10. POST-EXECUTION VERIFICATION QUERIES & SECURITY TEST SCENARIOS
--     (Commented out so the migration runs cleanly end-to-end on a fresh DB.
--      Run these queries separately after deployment to verify enforcement.)
-- ==============================================================================

/*
-- ------------------------------------------------------------------------------
-- A. VERIFICATION QUERIES (Run as postgres in Supabase SQL Editor)
-- ------------------------------------------------------------------------------

-- A1. Verify all 9 public tables exist and have RLS enabled
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
order by tablename;
-- Expected: 9 rows, all with rowsecurity = true.

-- A2. Verify private storage bucket configuration
select id, name, public, file_size_limit, allowed_mime_types
from storage.buckets
where id = 'financial-documents';
-- Expected: 1 row with public = false, file_size_limit = 10485760.

-- A3. Verify overlapping confirmed appointment exclusion constraint exists
select conname, pg_get_constraintdef(oid)
from pg_constraint
where conrelid = 'public.appointments'::regclass
  and contype = 'x';
-- Expected: excl_confirmed_admin_overlap using GiST tsrange overlap.

-- A4. Verify audit_logs has SELECT policy only (zero INSERT/UPDATE/DELETE policies)
select policyname, cmd
from pg_policies
where schemaname = 'public' and tablename = 'audit_logs';
-- Expected: 1 policy with cmd = 'SELECT'.

-- A5. Verify auth.users triggers are attached
select trigger_name, event_manipulation, action_statement
from information_schema.triggers
where event_object_schema = 'auth' and event_object_table = 'users'
order by trigger_name;
-- Expected: on_auth_user_created (INSERT) and on_auth_user_email_updated (UPDATE).

-- A6. Storage-to-database metadata consistency check (detect any orphaned rows)
select d.id, d.client_id, d.storage_path, d.status
from public.documents d
left join storage.objects o
  on o.bucket_id = 'financial-documents' and o.name = d.storage_path
where o.id is null;
-- Expected: 0 rows.

-- ------------------------------------------------------------------------------
-- B. SECURITY TEST SCENARIOS (Run inside a transaction that ROLLS BACK)
--    Replace <CLIENT_A_UUID>, <CLIENT_B_UUID>, <ADMIN_UUID> with real test IDs
--    after registering test accounts through Supabase Auth.
-- ------------------------------------------------------------------------------

begin;

-- Simulate authenticated JWT for Client A
select set_config('role', 'authenticated', true);
select set_config('request.jwt.claim.role', 'authenticated', true);
select set_config('request.jwt.claim.sub', '<CLIENT_A_UUID>', true);

-- TEST 1 (Fix 7): Client A attempts self-promotion to admin -> MUST FAIL
update public.profiles set role = 'admin' where id = '<CLIENT_A_UUID>';

-- TEST 2 (Fix 7): Client A attempts direct email spoofing -> MUST FAIL
update public.profiles set email = 'spoofed@example.ca' where id = '<CLIENT_A_UUID>';

-- TEST 3 (Fix 1): Client A attempts inserting a pre-verified transaction -> MUST FAIL
insert into public.transactions (
  client_id, created_by, type, amount, category, merchant, transaction_date,
  status, verified_by, verified_at
) values (
  '<CLIENT_A_UUID>', '<CLIENT_A_UUID>', 'income', 1000.00, 'Employment Income',
  'Test Corp', current_date, 'verified', '<CLIENT_A_UUID>', now()
);

-- TEST 4 (Fix 2): Client A attempts marking an AI extraction as reviewed -> MUST FAIL
update public.document_extractions
set reviewed_by = '<CLIENT_A_UUID>', reviewed_at = now()
where client_id = '<CLIENT_A_UUID>';

-- TEST 5 (Fix 3): Client A attempts forging an audit log record -> MUST FAIL
insert into public.audit_logs (actor_id, target_client_id, action, entity_type)
values ('<CLIENT_A_UUID>', '<CLIENT_A_UUID>', 'transaction_verified', 'transaction');

-- TEST 6 (Fix 6): Client A attempts referencing Client B's document on a transaction -> MUST FAIL
insert into public.transactions (
  client_id, created_by, type, amount, category, merchant, transaction_date,
  receipt_document_id
) values (
  '<CLIENT_A_UUID>', '<CLIENT_A_UUID>', 'expense', 50.00, 'Office Supplies',
  'Test Store', current_date, '<CLIENT_B_DOCUMENT_UUID>'
);

-- TEST 7 (Fix 5): Client A attempts deleting a Confirmed document -> MUST FAIL (0 rows / error)
delete from public.documents where client_id = '<CLIENT_A_UUID>' and status = 'Confirmed';

-- TEST 8 (Fix 4): Simulate assigned Admin confirming overlapping appointments -> MUST FAIL
select set_config('request.jwt.claim.sub', '<ADMIN_UUID>', true);
-- Given Confirmed appointment 10:00 for 45 minutes ([10:00, 10:45)),
-- attempting to confirm 10:30 for 30 minutes ([10:30, 11:00)) MUST raise exclusion_violation (23P01):
-- update public.appointments set status = 'Confirmed' where id = '<OVERLAPPING_APT_UUID>';

rollback;
*/
