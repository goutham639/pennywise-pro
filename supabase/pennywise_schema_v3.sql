-- ==============================================================================
-- PennyWise Pro — Canadian Tax & Financial Management
-- Final Hardened Supabase PostgreSQL Migration (pennywise_schema_v3.sql)
--
-- Preserves all 9 tables, Supabase Auth, Private Storage (`financial-documents`),
-- Edge Functions architecture, and Supabase Free Tier compatibility.
--
-- Key Security Fixes from v2 -> v3:
--   1. AI Assistant Integrity: Authenticated users may ONLY insert `chat_messages`
--      with `role = 'user'` and `citations = '[]'::jsonb`; `role = 'assistant'`
--      replies require authorized `service_role` backend processing; messages are
--      immutable (`UPDATE` revoked and blocked).
--   2. Email Delivery Integrity: Clients and administrators CANNOT insert or
--      update `notifications.email_delivery_status` to `'sent'` (or spoof delivery).
--      Authenticated admin inserts must start with `email_delivery_status = 'skipped'`
--      and `is_read = false`; only trusted `service_role` backend processing may
--      set `'sent'`, `'failed'`, or `'not_configured'` after Resend responds.
--   3. Storage & Metadata Consistency Lock: Protects `storage.objects` files
--      against deletion, replacement (`UPDATE`), and overwrite (`INSERT` collision)
--      when referenced by a `Confirmed` document, ANY `verified` transaction (even
--      if the document is NOT marked `Confirmed`), or a reviewed AI extraction.
--      Also blocks out-of-order storage deletion while metadata still exists.
--   4. Removal of Insecure `app.trusted_workflow` GUC: Completely replaces the
--      spoofable/transaction-leaking session setting with unforgeable PostgreSQL
--      role checks (`is_direct_service_or_db_admin()`, `is_privileged_db_context()`),
--      least-privilege table/function grants (`anon` stripped from all 9 tables),
--      `SECURITY INVOKER` BEFORE guard triggers, pinned `search_path = public, pg_temp`,
--      and `pg_trigger_depth()`-guarded `record_audit_event(...)`.
-- ==============================================================================

-- ==============================================================================
-- 1. EXTENSIONS
-- ==============================================================================

create extension if not exists "pgcrypto";
create extension if not exists "btree_gist";

-- ==============================================================================
-- 2. TABLES & CONSTRAINTS (STRICT FOREIGN-KEY DEPENDENCY ORDER)
-- ==============================================================================

-- 2.1 User Profiles & Roles (1:1 with auth.users; no password storage)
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

-- 2.2 Administrator-to-Client Assignments
create table if not exists public.client_admin_assignments (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id) on delete cascade,
  admin_id uuid not null references public.profiles (id) on delete cascade,
  active boolean not null default true,
  assigned_at timestamptz not null default now(),
  constraint uq_client_admin unique (client_id, admin_id),
  constraint chk_distinct_users check (client_id <> admin_id)
);

-- 2.3 Uploaded Financial Documents (metadata for private bucket `financial-documents`)
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id) on delete cascade,
  uploaded_by uuid not null references public.profiles (id) on delete restrict,
  file_name text not null check (char_length(trim(file_name)) > 0),
  storage_path text not null unique check (
    storage_path like client_id::text || '/%'
    and char_length(storage_path) > char_length(client_id::text) + 1
    and position('..' in storage_path) = 0
    and position(chr(92) in storage_path) = 0
  ),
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

-- 2.5 AI Document Extractions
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

-- 2.6 Appointments (atomic GiST exclusion prevents overlapping Confirmed intervals)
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
  constraint excl_confirmed_admin_overlap exclude using gist (
    admin_id with =,
    tsrange(
      appointment_date + start_time,
      (appointment_date + start_time) + make_interval(mins => duration_minutes),
      '[)'
    ) with &&
  ) where (status = 'Confirmed')
);

-- 2.7 Penny AI Chat History (private per user; assistant rows backend-only)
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

-- 2.9 Audit Logs (immutable, trigger/backend-generated trail)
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

create index if not exists idx_assignments_admin on public.client_admin_assignments (admin_id) where active = true;
create index if not exists idx_assignments_client on public.client_admin_assignments (client_id) where active = true;
create index if not exists idx_transactions_client_date on public.transactions (client_id, transaction_date desc);
create index if not exists idx_transactions_client_status on public.transactions (client_id, status);
create index if not exists idx_transactions_receipt_doc on public.transactions (receipt_document_id) where receipt_document_id is not null;
create index if not exists idx_documents_client_status on public.documents (client_id, status);
create index if not exists idx_extractions_client on public.document_extractions (client_id);
create index if not exists idx_extractions_confirmed_tx on public.document_extractions (confirmed_transaction_id) where confirmed_transaction_id is not null;
create index if not exists idx_appointments_client on public.appointments (client_id, appointment_date asc);
create index if not exists idx_appointments_admin on public.appointments (admin_id, appointment_date asc);
create index if not exists idx_chat_messages_user on public.chat_messages (user_id, created_at asc);
create index if not exists idx_notifications_recipient on public.notifications (recipient_id, created_at desc);
create index if not exists idx_audit_logs_actor on public.audit_logs (actor_id, created_at desc);
create index if not exists idx_audit_logs_target on public.audit_logs (target_client_id, created_at desc);

-- ==============================================================================
-- 4. SECURITY HELPER FUNCTIONS & EXECUTE GRANTS (ZERO SESSION GUC TRUST)
-- ==============================================================================

-- 4.1 Direct backend-only check (postgres / service_role / supabase_admin / supabase_auth_admin
-- with NO end-user JWT). Cannot be satisfied even inside a SECURITY DEFINER RPC called by a user.
create or replace function public.is_direct_service_or_db_admin()
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select
    current_user in ('postgres', 'service_role', 'supabase_admin', 'supabase_auth_admin')
    and coalesce(
      nullif(current_setting('request.jwt.claim.role', true), ''),
      nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
      ''
    ) in ('', 'service_role')
    and auth.uid() is null;
$$;

-- 4.2 Unforgeable PostgreSQL role-context check (SECURITY INVOKER).
-- True for direct DBA/service_role AND strictly during execution of vetted SECURITY DEFINER
-- functions owned by postgres; PostgreSQL restores `authenticated` immediately upon exit.
create or replace function public.is_privileged_db_context()
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select current_user in ('postgres', 'service_role', 'supabase_admin', 'supabase_auth_admin');
$$;

-- 4.3 Non-recursive profile lookups for RLS
create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select role from public.profiles where id = auth.uid();
$$;

create or replace function public.current_user_email()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select email from public.profiles where id = auth.uid();
$$;

-- 4.4 Active assigned administrator check
create or replace function public.is_assigned_admin(target_client uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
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

-- 4.5 UUID-safe Storage folder check (`<client_uuid>/<file>`)
create or replace function public.is_assigned_admin_for_folder(folder_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if folder_name is null or folder_name !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return public.is_assigned_admin(folder_name::uuid);
end;
$$;

-- 4.6 Protected document check: TRUE if Confirmed, linked to ANY verified transaction
-- (even when status <> 'Confirmed'), or linked to a reviewed/confirmed AI extraction.
-- Scoped to owner/assigned admin/direct service to prevent cross-tenant existence probing.
create or replace function public.is_protected_document(p_document_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.documents d
    where d.id = p_document_id
      and (public.is_direct_service_or_db_admin() or d.client_id = auth.uid() or public.is_assigned_admin(d.client_id))
      and (
        d.status = 'Confirmed'
        or exists (select 1 from public.transactions t where t.receipt_document_id = d.id and t.status = 'verified')
        or exists (
          select 1 from public.document_extractions e
          where e.document_id = d.id and (e.reviewed_at is not null or e.confirmed_transaction_id is not null)
        )
      )
  );
$$;

-- 4.7 Protected storage path check (for Storage RLS): TRUE if storage_path belongs to a
-- Confirmed document, a document referenced by a verified transaction, or a reviewed extraction.
create or replace function public.is_protected_storage_document(p_storage_path text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.documents d
    where d.storage_path = p_storage_path
      and (public.is_direct_service_or_db_admin() or d.client_id = auth.uid() or public.is_assigned_admin(d.client_id))
      and (
        d.status = 'Confirmed'
        or exists (select 1 from public.transactions t where t.receipt_document_id = d.id and t.status = 'verified')
        or exists (
          select 1 from public.document_extractions e
          where e.document_id = d.id and (e.reviewed_at is not null or e.confirmed_transaction_id is not null)
        )
      )
  );
$$;

-- 4.8 Registered storage path check: TRUE if ANY active `public.documents` row references
-- p_storage_path. Prevents in-place file replacement and out-of-order storage deletion.
create or replace function public.is_registered_storage_document(p_storage_path text)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.documents d
    where d.storage_path = p_storage_path
      and (public.is_direct_service_or_db_admin() or d.client_id = auth.uid() or public.is_assigned_admin(d.client_id))
  );
$$;

revoke all on function public.is_direct_service_or_db_admin() from public, anon;
grant execute on function public.is_direct_service_or_db_admin() to authenticated, service_role;

revoke all on function public.is_privileged_db_context() from public, anon;
grant execute on function public.is_privileged_db_context() to authenticated, service_role;

revoke all on function public.current_user_role() from public, anon;
grant execute on function public.current_user_role() to authenticated, service_role;

revoke all on function public.current_user_email() from public, anon;
grant execute on function public.current_user_email() to authenticated, service_role;

revoke all on function public.is_assigned_admin(uuid) from public, anon;
grant execute on function public.is_assigned_admin(uuid) to authenticated, service_role;

revoke all on function public.is_assigned_admin_for_folder(text) from public, anon;
grant execute on function public.is_assigned_admin_for_folder(text) to authenticated, service_role;

revoke all on function public.is_protected_document(uuid) from public, anon;
grant execute on function public.is_protected_document(uuid) to authenticated, service_role;

revoke all on function public.is_protected_storage_document(text) from public, anon;
grant execute on function public.is_protected_storage_document(text) to authenticated, service_role;

revoke all on function public.is_registered_storage_document(text) from public, anon;
grant execute on function public.is_registered_storage_document(text) to authenticated, service_role;

-- ==============================================================================
-- 5. INTERNAL AUDIT LOGGER & INTEGRITY / SYNC / AUDIT TRIGGERS
-- ==============================================================================

-- 5.1 Controlled Internal Audit Writer (revoked from public/anon/authenticated)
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
set search_path = public, pg_temp
as $$
begin
  if pg_trigger_depth() = 0 and not public.is_direct_service_or_db_admin() then
    raise exception 'record_audit_event may only be invoked by database triggers or trusted backend services.';
  end if;

  if p_actor_id is null or not exists (select 1 from public.profiles where id = p_actor_id) then
    return;
  end if;

  insert into public.audit_logs (actor_id, target_client_id, action, entity_type, entity_id, metadata)
  values (p_actor_id, p_target_client_id, p_action, p_entity_type, p_entity_id, coalesce(p_metadata, '{}'::jsonb));
end;
$$;

revoke all on function public.record_audit_event(uuid, uuid, text, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.record_audit_event(uuid, uuid, text, text, uuid, jsonb) to service_role;

-- 5.2 Audit Logs Guard (SECURITY INVOKER)
create or replace function public.guard_audit_logs()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if not public.is_privileged_db_context() then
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

-- 5.3 Auth -> Profiles Sync Triggers (SECURITY DEFINER)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), ''),
    'client'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.handle_auth_user_email_sync()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.email is not null and new.email is distinct from old.email then
    update public.profiles
      set email = new.email, updated_at = now()
    where id = new.id and email is distinct from new.email;
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_email_updated on auth.users;
create trigger on_auth_user_email_updated
  after update of email on auth.users
  for each row execute function public.handle_auth_user_email_sync();

-- 5.4 Profiles Guard (SECURITY INVOKER) & Role-Change Audit Trigger
create or replace function public.guard_profile_changes()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.role is distinct from old.role and not public.is_direct_service_or_db_admin() then
    raise exception 'Role changes are strictly restricted to database administrators.';
  end if;

  if new.email is distinct from old.email and not public.is_privileged_db_context() then
    raise exception 'Profile email is managed by Supabase Auth and cannot be edited directly.';
  end if;

  if not public.is_direct_service_or_db_admin() then
    new.created_at := old.created_at;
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
set search_path = public, pg_temp
as $$
begin
  if new.role is distinct from old.role then
    perform public.record_audit_event(
      coalesce(auth.uid(), new.id),
      case when new.role = 'client' or old.role = 'client' then new.id else null end,
      'profile_role_changed',
      'profile',
      new.id,
      jsonb_build_object('old_role', old.role, 'new_role', new.role, 'changed_by_db_admin', (auth.uid() is null))
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_audit_profile_role_change on public.profiles;
create trigger trg_audit_profile_role_change
  after update of role on public.profiles
  for each row execute function public.audit_profile_role_change();

-- 5.5 Assignment Role Integrity (SECURITY INVOKER) & Audit Trigger
create or replace function public.validate_client_admin_assignment()
returns trigger
language plpgsql
set search_path = public, pg_temp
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
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    perform public.record_audit_event(coalesce(auth.uid(), new.admin_id), new.client_id, 'client_admin_assigned', 'client_admin_assignment', new.id, jsonb_build_object('admin_id', new.admin_id, 'active', new.active, 'automated_backend', (auth.uid() is null)));
    return new;
  elsif tg_op = 'UPDATE' then
    perform public.record_audit_event(coalesce(auth.uid(), new.admin_id), new.client_id, 'client_admin_assignment_updated', 'client_admin_assignment', new.id, jsonb_build_object('admin_id', new.admin_id, 'active', new.active, 'automated_backend', (auth.uid() is null)));
    return new;
  else
    perform public.record_audit_event(coalesce(auth.uid(), old.admin_id), old.client_id, 'client_admin_assignment_removed', 'client_admin_assignment', old.id, jsonb_build_object('admin_id', old.admin_id, 'automated_backend', (auth.uid() is null)));
    return old;
  end if;
end;
$$;

drop trigger if exists trg_audit_assignment_change on public.client_admin_assignments;
create trigger trg_audit_assignment_change
  after insert or update or delete on public.client_admin_assignments
  for each row execute function public.audit_assignment_change();

-- 5.6 Documents Integrity Guard (SECURITY INVOKER) & Audit Trigger
create or replace function public.guard_document_integrity()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_privileged boolean := public.is_privileged_db_context();
  v_is_admin boolean := public.is_assigned_admin(coalesce(new.client_id, old.client_id));
begin
  if tg_op = 'INSERT' then
    if not v_privileged then
      if new.status <> 'Uploaded' then
        raise exception 'New client document uploads must start with status = Uploaded.';
      end if;
      if not exists (
        select 1 from storage.objects o
        where o.bucket_id = 'financial-documents'
          and o.name = new.storage_path
          and (storage.foldername(o.name))[1] = new.client_id::text
      ) then
        raise exception 'Private storage object (%) must exist in client folder before creating document metadata.', new.storage_path;
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if not v_privileged then
      if new.client_id <> old.client_id or new.uploaded_by <> old.uploaded_by
         or new.storage_path <> old.storage_path or new.mime_type <> old.mime_type
         or new.file_size_bytes <> old.file_size_bytes then
        raise exception 'Document ownership and storage file binding fields are immutable.';
      end if;

      if old.status = 'Confirmed' and new.status <> 'Confirmed' then
        raise exception 'Confirmed financial documents cannot be reverted to an unconfirmed status.';
      end if;

      if v_is_admin then
        if new.status = 'Confirmed' and old.status <> 'Confirmed' then
          if not exists (
            select 1 from storage.objects o
            where o.bucket_id = 'financial-documents' and o.name = new.storage_path
          ) then
            raise exception 'Cannot confirm document because storage object (%) is missing.', new.storage_path;
          end if;
        end if;
      else
        if public.is_protected_document(old.id) then
          raise exception 'Confirmed or verified-transaction-linked documents cannot be modified by clients.';
        end if;
        if new.status is distinct from old.status then
          raise exception 'Clients cannot manually change document review status.';
        end if;
      end if;

      new.created_at := old.created_at;
    end if;
    new.updated_at := now();
    return new;
  end if;

  if tg_op = 'DELETE' then
    if not v_privileged then
      if old.status = 'Confirmed' then
        raise exception 'Confirmed financial documents cannot be deleted.';
      end if;
      if exists (select 1 from public.transactions t where t.receipt_document_id = old.id and t.status = 'verified') then
        raise exception 'Documents referenced by verified transactions cannot be deleted.';
      end if;
      if exists (select 1 from public.document_extractions e where e.document_id = old.id and (e.reviewed_at is not null or e.confirmed_transaction_id is not null)) then
        raise exception 'Documents linked to reviewed AI extractions cannot be deleted.';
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
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    perform public.record_audit_event(coalesce(auth.uid(), new.uploaded_by), new.client_id, 'document_uploaded', 'document', new.id, jsonb_build_object('file_name', new.file_name, 'document_type', new.document_type, 'automated_backend', (auth.uid() is null)));
    return new;
  elsif tg_op = 'UPDATE' and new.status is distinct from old.status then
    perform public.record_audit_event(coalesce(auth.uid(), new.uploaded_by), new.client_id, 'document_status_changed', 'document', new.id, jsonb_build_object('file_name', new.file_name, 'old_status', old.status, 'new_status', new.status, 'automated_backend', (auth.uid() is null)));
    return new;
  elsif tg_op = 'DELETE' then
    perform public.record_audit_event(coalesce(auth.uid(), old.uploaded_by), old.client_id, 'document_deleted', 'document', old.id, jsonb_build_object('file_name', old.file_name, 'previous_status', old.status, 'automated_backend', (auth.uid() is null)));
    return old;
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_audit_document_events on public.documents;
create trigger trg_audit_document_events
  after insert or update or delete on public.documents
  for each row execute function public.audit_document_events();

-- 5.7 Transactions Verification Guard (SECURITY INVOKER) & Audit Trigger
create or replace function public.guard_transaction_integrity()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_privileged boolean := public.is_privileged_db_context();
  v_is_admin boolean := public.is_assigned_admin(coalesce(new.client_id, old.client_id));
begin
  if tg_op in ('INSERT', 'UPDATE') and new.receipt_document_id is not null then
    if not exists (select 1 from public.documents d where d.id = new.receipt_document_id and d.client_id = new.client_id) then
      raise exception 'receipt_document_id must reference a document belonging to the same client.';
    end if;
  end if;

  if tg_op = 'INSERT' then
    if not v_privileged then
      if v_is_admin then
        if new.status = 'verified' then
          if new.verified_by is not null and new.verified_by <> auth.uid() then
            raise exception 'Administrators cannot attribute transaction verification to another user.';
          end if;
          new.verified_by := auth.uid();
          new.verified_at := now();
        else
          new.verified_by := null;
          new.verified_at := null;
        end if;
      elsif new.status <> 'recorded' or new.verified_by is not null or new.verified_at is not null then
        raise exception 'Clients cannot create pre-verified transactions.';
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if not v_privileged then
      if new.client_id <> old.client_id or new.created_by <> old.created_by then
        raise exception 'Transaction ownership fields (client_id, created_by) are immutable.';
      end if;

      if v_is_admin then
        if new.status = 'verified' and old.status = 'recorded' then
          if new.verified_by is not null and new.verified_by <> auth.uid() then
            raise exception 'Administrators cannot attribute transaction verification to another user.';
          end if;
          new.verified_by := auth.uid();
          new.verified_at := now();
        elsif new.status = 'verified' and old.status = 'verified' then
          if new.verified_by is distinct from old.verified_by then
            raise exception 'Administrators cannot alter verified_by on an already-verified transaction.';
          end if;
          new.verified_at := old.verified_at;
        elsif new.status = 'recorded' then
          new.verified_by := null;
          new.verified_at := null;
        end if;
      else
        if old.status = 'verified' then
          raise exception 'Verified financial transactions cannot be modified by clients.';
        end if;
        if new.status is distinct from old.status or new.verified_by is distinct from old.verified_by or new.verified_at is distinct from old.verified_at then
          raise exception 'Clients cannot change transaction verification status, verified_by, or verified_at.';
        end if;
      end if;

      new.created_at := old.created_at;
    end if;
    new.updated_at := now();
    return new;
  end if;

  if tg_op = 'DELETE' then
    if not v_privileged then
      if old.status = 'verified' then
        raise exception 'Verified financial transactions cannot be deleted.';
      end if;
      if exists (select 1 from public.document_extractions e where e.confirmed_transaction_id = old.id) then
        raise exception 'Transactions linked to confirmed AI extractions cannot be deleted.';
      end if;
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
set search_path = public, pg_temp
as $$
begin
  if (tg_op = 'INSERT' and new.status = 'verified')
     or (tg_op = 'UPDATE' and new.status = 'verified' and old.status is distinct from 'verified') then
    perform public.record_audit_event(coalesce(auth.uid(), new.verified_by, new.created_by), new.client_id, 'transaction_verified', 'transaction', new.id, jsonb_build_object('merchant', new.merchant, 'type', new.type, 'amount', new.amount, 'verified_by', new.verified_by, 'automated_backend', (auth.uid() is null)));
  elsif tg_op = 'UPDATE' and old.status = 'verified' and new.status = 'recorded' then
    perform public.record_audit_event(coalesce(auth.uid(), old.verified_by, new.created_by), new.client_id, 'transaction_unverified', 'transaction', new.id, jsonb_build_object('merchant', new.merchant, 'type', new.type, 'amount', new.amount, 'previous_verified_by', old.verified_by, 'automated_backend', (auth.uid() is null)));
  end if;
  return new;
end;
$$;

drop trigger if exists trg_audit_transaction_verification on public.transactions;
create trigger trg_audit_transaction_verification
  after insert or update on public.transactions
  for each row execute function public.audit_transaction_verification();

-- 5.8 AI Document Extractions Guard (SECURITY INVOKER) & Audit Trigger
create or replace function public.guard_document_extraction_integrity()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_doc_client_id uuid;
  v_doc_status text;
  v_privileged boolean := public.is_privileged_db_context();
  v_is_admin boolean := public.is_assigned_admin(new.client_id);
begin
  select client_id, status into v_doc_client_id, v_doc_status from public.documents where id = new.document_id;
  if v_doc_client_id is null or v_doc_client_id <> new.client_id then
    raise exception 'document_extractions.client_id must match documents.client_id.';
  end if;

  if new.confirmed_transaction_id is not null then
    if not exists (
      select 1 from public.transactions t
      where t.id = new.confirmed_transaction_id
        and t.client_id = new.client_id
        and t.status = 'verified'
        and (t.receipt_document_id is null or t.receipt_document_id = new.document_id)
    ) then
      raise exception 'confirmed_transaction_id must reference a verified transaction for the same client and document.';
    end if;
  end if;

  if tg_op = 'INSERT' then
    if not v_privileged then
      if not v_is_admin then
        raise exception 'Clients cannot directly insert AI extraction review records.';
      end if;
      if new.reviewed_by is not null or new.reviewed_at is not null or new.confirmed_transaction_id is not null then
        if new.reviewed_by is not null and new.reviewed_by <> auth.uid() then
          raise exception 'Administrators cannot attribute extraction review to another user.';
        end if;
        new.reviewed_by := auth.uid();
        new.reviewed_at := now();
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if not v_privileged then
      if new.document_id <> old.document_id or new.client_id <> old.client_id then
        raise exception 'Extraction ownership fields (document_id, client_id) are immutable.';
      end if;
      if new.raw_ai_payload is distinct from old.raw_ai_payload then
        raise exception 'raw_ai_payload is immutable after AI extraction.';
      end if;

      if v_is_admin then
        if old.reviewed_at is not null and v_doc_status = 'Confirmed' then
          raise exception 'Reviewed AI extractions for Confirmed documents are locked.';
        end if;
        if new.reviewed_by is not null or new.reviewed_at is not null or new.confirmed_transaction_id is not null then
          if new.reviewed_by is not null and new.reviewed_by <> auth.uid() then
            raise exception 'Administrators cannot attribute extraction review to another user.';
          end if;
          new.reviewed_by := auth.uid();
          new.reviewed_at := case when old.reviewed_at is null then now() else old.reviewed_at end;
        end if;
      else
        if old.reviewed_at is not null or v_doc_status = 'Confirmed' then
          raise exception 'Reviewed or confirmed AI extractions cannot be modified by clients.';
        end if;
        if new.reviewed_by is distinct from old.reviewed_by or new.reviewed_at is distinct from old.reviewed_at or new.confirmed_transaction_id is distinct from old.confirmed_transaction_id then
          raise exception 'Clients cannot mark AI extraction results as reviewed or approved.';
        end if;
      end if;

      new.created_at := old.created_at;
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
set search_path = public, pg_temp
as $$
begin
  if new.reviewed_at is not null
     and (tg_op = 'INSERT' or old.reviewed_at is null or new.confirmed_transaction_id is distinct from old.confirmed_transaction_id) then
    perform public.record_audit_event(coalesce(auth.uid(), new.reviewed_by, new.client_id), new.client_id, 'document_extraction_reviewed', 'document_extraction', new.id, jsonb_build_object('document_id', new.document_id, 'reviewed_by', new.reviewed_by, 'confirmed_transaction_id', new.confirmed_transaction_id, 'automated_backend', (auth.uid() is null)));
  end if;
  return new;
end;
$$;

drop trigger if exists trg_audit_extraction_review on public.document_extractions;
create trigger trg_audit_extraction_review
  after insert or update on public.document_extractions
  for each row execute function public.audit_extraction_review();

-- 5.9 Appointments Integrity (SECURITY INVOKER) & Audit Trigger
create or replace function public.guard_appointment_integrity()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_privileged boolean := public.is_privileged_db_context();
  v_is_admin boolean := (auth.uid() = new.admin_id and public.is_assigned_admin(new.client_id));
begin
  if tg_op = 'INSERT' then
    if not exists (
      select 1 from public.client_admin_assignments a
      join public.profiles p_admin on p_admin.id = a.admin_id
      join public.profiles p_client on p_client.id = a.client_id
      where a.client_id = new.client_id and a.admin_id = new.admin_id
        and a.active = true and p_admin.role = 'admin' and p_client.role = 'client'
    ) then
      raise exception 'Appointments require an active assignment between a client and an administrator.';
    end if;

    if not v_privileged and not v_is_admin then
      if new.status <> 'Pending' or new.admin_notes is not null then
        raise exception 'Client appointment requests must start with status = Pending and no admin_notes.';
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if not v_privileged then
      if new.client_id <> old.client_id or new.admin_id <> old.admin_id then
        raise exception 'Appointment ownership fields (client_id, admin_id) are immutable.';
      end if;
      if not v_is_admin then
        if new.status <> 'Cancelled' or new.appointment_date <> old.appointment_date
           or new.start_time <> old.start_time or new.duration_minutes <> old.duration_minutes
           or new.reason <> old.reason or new.admin_notes is distinct from old.admin_notes then
          raise exception 'Clients may only cancel their own appointment without modifying schedule details or admin notes.';
        end if;
      end if;
      new.created_at := old.created_at;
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
set search_path = public, pg_temp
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
      jsonb_build_object('appointment_date', new.appointment_date, 'start_time', new.start_time, 'duration_minutes', new.duration_minutes, 'old_status', old.status, 'new_status', new.status, 'automated_backend', (auth.uid() is null))
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_audit_appointment_events on public.appointments;
create trigger trg_audit_appointment_events
  after update on public.appointments
  for each row execute function public.audit_appointment_events();

-- 5.10 Chat Messages Integrity Guard (SECURITY INVOKER — Fix 1)
create or replace function public.guard_chat_message_integrity()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if not public.is_direct_service_or_db_admin() then
      if new.role <> 'user' then
        raise exception 'Assistant chat messages may only be created by authorized backend processing (service_role).';
      end if;
      if new.citations <> '[]'::jsonb then
        raise exception 'User chat messages cannot include forged AI citations.';
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if not public.is_direct_service_or_db_admin() then
      raise exception 'Chat messages are immutable and cannot be updated.';
    end if;
    return new;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_chat_message_integrity on public.chat_messages;
create trigger trg_guard_chat_message_integrity
  before insert or update on public.chat_messages
  for each row execute function public.guard_chat_message_integrity();

-- 5.11 Notifications Integrity Guard (SECURITY INVOKER — Fix 2) & Audit Trigger
create or replace function public.guard_notification_integrity()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if not public.is_direct_service_or_db_admin() then
      if new.email_delivery_status <> 'skipped' then
        raise exception 'Only trusted backend operations may set email_delivery_status.';
      end if;
      if new.is_read <> false then
        raise exception 'New notifications must start with is_read = false.';
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if not public.is_direct_service_or_db_admin() then
      if new.recipient_id <> old.recipient_id or new.sender_id is distinct from old.sender_id
         or new.type <> old.type or new.title <> old.title or new.message <> old.message
         or new.email_delivery_status <> old.email_delivery_status or new.created_at <> old.created_at then
        raise exception 'Notification content, ownership, and email_delivery_status are immutable; only is_read may be updated by recipients.';
      end if;
    end if;
    return new;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_notification_update on public.notifications;
drop trigger if exists trg_guard_notification_integrity on public.notifications;
create trigger trg_guard_notification_integrity
  before insert or update on public.notifications
  for each row execute function public.guard_notification_integrity();

create or replace function public.audit_notification_events()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' and new.type = 'missing_document_request' then
    perform public.record_audit_event(coalesce(auth.uid(), new.sender_id, new.recipient_id), new.recipient_id, 'missing_document_requested', 'notification', new.id, jsonb_build_object('title', new.title, 'email_delivery_status', new.email_delivery_status, 'automated_backend', (auth.uid() is null)));
  elsif tg_op = 'UPDATE' and new.email_delivery_status is distinct from old.email_delivery_status and new.email_delivery_status in ('sent', 'failed') then
    perform public.record_audit_event(coalesce(new.sender_id, new.recipient_id), new.recipient_id, case when new.email_delivery_status = 'sent' then 'notification_email_sent' else 'notification_email_failed' end, 'notification', new.id, jsonb_build_object('type', new.type, 'old_status', old.email_delivery_status, 'new_status', new.email_delivery_status, 'automated_backend', true));
  end if;
  return new;
end;
$$;

drop trigger if exists trg_audit_notification_created on public.notifications;
drop trigger if exists trg_audit_notification_events on public.notifications;
create trigger trg_audit_notification_events
  after insert or update on public.notifications
  for each row execute function public.audit_notification_events();

revoke all on function
  public.guard_audit_logs(),
  public.handle_new_user(),
  public.handle_auth_user_email_sync(),
  public.guard_profile_changes(),
  public.audit_profile_role_change(),
  public.validate_client_admin_assignment(),
  public.audit_assignment_change(),
  public.guard_document_integrity(),
  public.audit_document_events(),
  public.guard_transaction_integrity(),
  public.audit_transaction_verification(),
  public.guard_document_extraction_integrity(),
  public.audit_extraction_review(),
  public.guard_appointment_integrity(),
  public.audit_appointment_events(),
  public.guard_chat_message_integrity(),
  public.guard_notification_integrity(),
  public.audit_notification_events()
from public, anon, authenticated;

-- ==============================================================================
-- 6. CONTROLLED VERIFICATION WORKFLOW RPC (ASSIGNED ADMINISTRATORS ONLY)
-- ==============================================================================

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
set search_path = public, pg_temp
as $$
declare
  v_doc public.documents%rowtype;
  v_tx_id uuid := null;
  v_ext_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;

  if p_create_verified_transaction then
    if p_type not in ('income', 'expense') then raise exception 'Invalid transaction type.'; end if;
    if p_date is null then raise exception 'Transaction date is required.'; end if;
    if p_amount is null or p_amount <= 0 then raise exception 'Transaction amount must be > 0.'; end if;
    if char_length(trim(coalesce(p_category, ''))) = 0 then raise exception 'Transaction category is required.'; end if;
  else
    if p_type is not null and p_type not in ('income', 'expense') then raise exception 'Invalid transaction type.'; end if;
    if p_amount is not null and p_amount < 0 then raise exception 'Suggested amount cannot be negative.'; end if;
  end if;

  if (p_income is not null and p_income < 0) or (p_tax_deducted is not null and p_tax_deducted < 0) then
    raise exception 'Suggested income and tax deducted values cannot be negative.';
  end if;

  select * into v_doc from public.documents where id = p_document_id for update;
  if not found then
    raise exception 'Document not found.';
  end if;

  if not public.is_assigned_admin(v_doc.client_id) then
    raise exception 'Only an assigned tax administrator may approve AI extractions and confirm documents.';
  end if;

  if v_doc.status = 'Confirmed' then
    raise exception 'Document is already Confirmed and locked for tax record integrity.';
  end if;

  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'financial-documents' and o.name = v_doc.storage_path
  ) then
    raise exception 'Cannot confirm document because storage object (%) is missing.', v_doc.storage_path;
  end if;

  if p_create_verified_transaction then
    insert into public.transactions (
      client_id, created_by, type, amount, category, merchant, description,
      transaction_date, status, receipt_document_id, verified_by, verified_at
    ) values (
      v_doc.client_id, auth.uid(), p_type, p_amount, trim(p_category),
      coalesce(trim(p_merchant), ''), 'Confirmed from ' || v_doc.file_name,
      p_date, 'verified', v_doc.id, auth.uid(), now()
    ) returning id into v_tx_id;
  end if;

  insert into public.document_extractions (
    document_id, client_id, suggested_transaction_type, suggested_date, suggested_amount,
    suggested_merchant, suggested_category, suggested_income, suggested_tax_deducted,
    reviewed_by, reviewed_at, confirmed_transaction_id
  ) values (
    v_doc.id, v_doc.client_id, p_type, p_date, p_amount,
    coalesce(trim(p_merchant), ''), trim(p_category), p_income, p_tax_deducted,
    auth.uid(), now(), v_tx_id
  )
  on conflict (document_id) do update set
    suggested_transaction_type = excluded.suggested_transaction_type,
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

  update public.documents set status = 'Confirmed', updated_at = now() where id = v_doc.id;

  return jsonb_build_object(
    'document_id', v_doc.id,
    'extraction_id', v_ext_id,
    'confirmed_transaction_id', v_tx_id,
    'status', 'Confirmed'
  );
end;
$$;

revoke all on function public.approve_document_extraction(uuid, text, date, numeric, text, text, numeric, numeric, boolean) from public, anon;
grant execute on function public.approve_document_extraction(uuid, text, date, numeric, text, text, numeric, numeric, boolean) to authenticated, service_role;

-- ==============================================================================
-- 7. LEAST-PRIVILEGE TABLE GRANTS & ROW LEVEL SECURITY (RLS)
-- ==============================================================================

revoke all on table
  public.profiles, public.client_admin_assignments, public.documents,
  public.transactions, public.document_extractions, public.appointments,
  public.chat_messages, public.notifications, public.audit_logs
from public, anon, authenticated;

grant select, update on table public.profiles to authenticated;
grant select on table public.client_admin_assignments to authenticated;
grant select, insert, update, delete on table public.documents to authenticated;
grant select, insert, update, delete on table public.transactions to authenticated;
grant select, insert, update on table public.document_extractions to authenticated;
grant select, insert, update on table public.appointments to authenticated;
grant select, insert, delete on table public.chat_messages to authenticated;
grant select, insert, update on table public.notifications to authenticated;
grant select on table public.audit_logs to authenticated;

grant all on table
  public.profiles, public.client_admin_assignments, public.documents,
  public.transactions, public.document_extractions, public.appointments,
  public.chat_messages, public.notifications, public.audit_logs
to service_role;

alter table public.profiles enable row level security;
alter table public.client_admin_assignments enable row level security;
alter table public.documents enable row level security;
alter table public.transactions enable row level security;
alter table public.document_extractions enable row level security;
alter table public.appointments enable row level security;
alter table public.chat_messages enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;

-- 7.1 public.profiles
drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile"
  on public.profiles for select to authenticated using (auth.uid() = id);

drop policy if exists "Assigned admins can view assigned client profiles" on public.profiles;
create policy "Assigned admins can view assigned client profiles"
  on public.profiles for select to authenticated using (public.is_assigned_admin(id));

drop policy if exists "Clients can view their assigned administrator basic profile" on public.profiles;
create policy "Clients can view their assigned administrator basic profile"
  on public.profiles for select to authenticated using (
    exists (
      select 1 from public.client_admin_assignments a
      where a.client_id = auth.uid() and a.admin_id = profiles.id and a.active = true
    )
  );

drop policy if exists "Users can update own profile fields" on public.profiles;
create policy "Users can update own profile fields"
  on public.profiles for update to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id and role = public.current_user_role() and email = public.current_user_email());

-- 7.2 public.client_admin_assignments
drop policy if exists "Clients and admins can view their own assignments" on public.client_admin_assignments;
create policy "Clients and admins can view their own assignments"
  on public.client_admin_assignments for select to authenticated
  using (auth.uid() = client_id or auth.uid() = admin_id);

-- 7.3 public.transactions
drop policy if exists "Clients and assigned admins can view transactions" on public.transactions;
create policy "Clients and assigned admins can view transactions"
  on public.transactions for select to authenticated
  using (auth.uid() = client_id or public.is_assigned_admin(client_id));

drop policy if exists "Clients can insert own recorded transactions" on public.transactions;
drop policy if exists "Clients can insert own transactions" on public.transactions;
create policy "Clients can insert own recorded transactions"
  on public.transactions for insert to authenticated
  with check (auth.uid() = client_id and auth.uid() = created_by and status = 'recorded' and verified_by is null and verified_at is null);

drop policy if exists "Assigned admins can insert transactions for assigned clients" on public.transactions;
drop policy if exists "Assigned admins can insert verified transactions for assigned clients" on public.transactions;
create policy "Assigned admins can insert transactions for assigned clients"
  on public.transactions for insert to authenticated
  with check (
    public.is_assigned_admin(client_id) and auth.uid() = created_by
    and ((status = 'recorded' and verified_by is null and verified_at is null)
      or (status = 'verified' and verified_by = auth.uid() and verified_at is not null))
  );

drop policy if exists "Clients can update own unverified transactions" on public.transactions;
drop policy if exists "Clients can update own transactions" on public.transactions;
create policy "Clients can update own unverified transactions"
  on public.transactions for update to authenticated
  using (auth.uid() = client_id and status = 'recorded')
  with check (auth.uid() = client_id and status = 'recorded' and verified_by is null and verified_at is null);

drop policy if exists "Assigned admins can update assigned client transactions" on public.transactions;
create policy "Assigned admins can update assigned client transactions"
  on public.transactions for update to authenticated
  using (public.is_assigned_admin(client_id))
  with check (
    public.is_assigned_admin(client_id)
    and ((status = 'recorded' and verified_by is null and verified_at is null)
      or (status = 'verified' and verified_by is not null and verified_at is not null))
  );

drop policy if exists "Clients can delete own unverified transactions" on public.transactions;
drop policy if exists "Clients can delete own transactions" on public.transactions;
create policy "Clients can delete own unverified transactions"
  on public.transactions for delete to authenticated
  using (auth.uid() = client_id and status = 'recorded');

-- 7.4 public.documents
drop policy if exists "Clients and assigned admins can view documents" on public.documents;
create policy "Clients and assigned admins can view documents"
  on public.documents for select to authenticated
  using (auth.uid() = client_id or public.is_assigned_admin(client_id));

drop policy if exists "Clients can upload own documents" on public.documents;
create policy "Clients can upload own documents"
  on public.documents for insert to authenticated
  with check (auth.uid() = client_id and auth.uid() = uploaded_by and status = 'Uploaded' and storage_path like auth.uid()::text || '/%');

drop policy if exists "Clients can update own unconfirmed document metadata" on public.documents;
drop policy if exists "Clients and assigned admins can update permitted documents" on public.documents;
create policy "Clients can update own unconfirmed document metadata"
  on public.documents for update to authenticated
  using (auth.uid() = client_id and not public.is_protected_document(id))
  with check (auth.uid() = client_id and status <> 'Confirmed');

drop policy if exists "Assigned admins can update assigned client documents" on public.documents;
create policy "Assigned admins can update assigned client documents"
  on public.documents for update to authenticated
  using (public.is_assigned_admin(client_id))
  with check (public.is_assigned_admin(client_id));

drop policy if exists "Clients can delete own unconfirmed documents" on public.documents;
drop policy if exists "Clients can delete own unprotected documents" on public.documents;
create policy "Clients can delete own unprotected documents"
  on public.documents for delete to authenticated
  using (auth.uid() = client_id and not public.is_protected_document(id));

-- 7.5 public.document_extractions
drop policy if exists "Clients and assigned admins can view extractions" on public.document_extractions;
create policy "Clients and assigned admins can view extractions"
  on public.document_extractions for select to authenticated
  using (auth.uid() = client_id or public.is_assigned_admin(client_id));

drop policy if exists "Assigned admins can insert extractions during review" on public.document_extractions;
drop policy if exists "Clients and assigned admins can insert extractions during review" on public.document_extractions;
create policy "Assigned admins can insert extractions during review"
  on public.document_extractions for insert to authenticated
  with check (
    public.is_assigned_admin(client_id)
    and exists (select 1 from public.documents d where d.id = document_extractions.document_id and d.client_id = document_extractions.client_id)
  );

drop policy if exists "Clients can edit unreviewed extraction draft suggestions" on public.document_extractions;
drop policy if exists "Clients and assigned admins can update extractions during review" on public.document_extractions;
create policy "Clients can edit unreviewed extraction draft suggestions"
  on public.document_extractions for update to authenticated
  using (auth.uid() = client_id and reviewed_at is null)
  with check (auth.uid() = client_id and reviewed_by is null and reviewed_at is null and confirmed_transaction_id is null);

drop policy if exists "Assigned admins can review and approve extractions" on public.document_extractions;
create policy "Assigned admins can review and approve extractions"
  on public.document_extractions for update to authenticated
  using (public.is_assigned_admin(client_id))
  with check (public.is_assigned_admin(client_id) and (reviewed_by is null or reviewed_by = auth.uid()));

-- 7.6 public.appointments
drop policy if exists "Clients and assigned admins can view appointments" on public.appointments;
create policy "Clients and assigned admins can view appointments"
  on public.appointments for select to authenticated
  using (auth.uid() = client_id or (auth.uid() = admin_id and public.is_assigned_admin(client_id)));

drop policy if exists "Clients can request appointments with their assigned admin" on public.appointments;
create policy "Clients can request appointments with their assigned admin"
  on public.appointments for insert to authenticated
  with check (
    auth.uid() = client_id and status = 'Pending' and admin_notes is null
    and exists (
      select 1 from public.client_admin_assignments a
      where a.client_id = auth.uid() and a.admin_id = appointments.admin_id and a.active = true
    )
  );

drop policy if exists "Clients can cancel own appointments" on public.appointments;
create policy "Clients can cancel own appointments"
  on public.appointments for update to authenticated
  using (auth.uid() = client_id and status <> 'Cancelled')
  with check (auth.uid() = client_id and status = 'Cancelled');

drop policy if exists "Assigned admins can manage appointments" on public.appointments;
create policy "Assigned admins can manage appointments"
  on public.appointments for update to authenticated
  using (auth.uid() = admin_id and public.is_assigned_admin(client_id))
  with check (auth.uid() = admin_id and public.is_assigned_admin(client_id));

-- 7.7 public.chat_messages (private per user; ONLY role = 'user' allowed for authenticated inserts)
drop policy if exists "Users can view own chat messages" on public.chat_messages;
create policy "Users can view own chat messages"
  on public.chat_messages for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own chat messages" on public.chat_messages;
drop policy if exists "Users can insert own user chat messages" on public.chat_messages;
create policy "Users can insert own user chat messages"
  on public.chat_messages for insert to authenticated
  with check (auth.uid() = user_id and role = 'user' and citations = '[]'::jsonb);

drop policy if exists "Users can delete own chat messages" on public.chat_messages;
create policy "Users can delete own chat messages"
  on public.chat_messages for delete to authenticated
  using (auth.uid() = user_id);

-- 7.8 public.notifications (email_delivery_status controlled strictly by trusted backend)
drop policy if exists "Recipients and senders can view notifications" on public.notifications;
create policy "Recipients and senders can view notifications"
  on public.notifications for select to authenticated
  using (auth.uid() = recipient_id or (auth.uid() = sender_id and public.is_assigned_admin(recipient_id)));

drop policy if exists "Assigned admins can create notifications for assigned clients" on public.notifications;
create policy "Assigned admins can create notifications for assigned clients"
  on public.notifications for insert to authenticated
  with check (
    auth.uid() = sender_id
    and public.is_assigned_admin(recipient_id)
    and email_delivery_status = 'skipped'
    and is_read = false
  );

drop policy if exists "Recipients can mark notifications read" on public.notifications;
create policy "Recipients can mark notifications read"
  on public.notifications for update to authenticated
  using (auth.uid() = recipient_id)
  with check (auth.uid() = recipient_id);

-- 7.9 public.audit_logs (READ-ONLY for authenticated users)
drop policy if exists "Authenticated users can append own audit events" on public.audit_logs;
drop policy if exists "Users can view audit logs they performed or that belong to their assigned clients" on public.audit_logs;
create policy "Users can view audit logs they performed or that belong to their assigned clients"
  on public.audit_logs for select to authenticated
  using (
    auth.uid() = target_client_id
    or (target_client_id is not null and public.is_assigned_admin(target_client_id))
    or (auth.uid() = actor_id and target_client_id is null)
  );

-- ==============================================================================
-- 8. PRIVATE STORAGE BUCKET & STORAGE OBJECT POLICIES
-- ==============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('financial-documents', 'financial-documents', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Clients can upload to their own private folder" on storage.objects;
create policy "Clients can upload to their own private folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'financial-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
    and position('..' in name) = 0
    and position(chr(92) in name) = 0
    and not public.is_protected_storage_document(name)
    and not public.is_registered_storage_document(name)
  );

drop policy if exists "Clients and assigned admins can read permitted financial documents" on storage.objects;
create policy "Clients and assigned admins can read permitted financial documents"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'financial-documents'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_assigned_admin_for_folder((storage.foldername(name))[1]))
  );

drop policy if exists "Clients can update their own private documents" on storage.objects;
drop policy if exists "Clients can update their own unconfirmed private documents" on storage.objects;
drop policy if exists "Clients can update only unregistered temporary uploads" on storage.objects;
create policy "Clients can update only unregistered temporary uploads"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'financial-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not public.is_protected_storage_document(name)
    and not public.is_registered_storage_document(name)
  )
  with check (
    bucket_id = 'financial-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
    and position('..' in name) = 0
    and position(chr(92) in name) = 0
    and not public.is_protected_storage_document(name)
    and not public.is_registered_storage_document(name)
  );

drop policy if exists "Clients can delete their own private documents" on storage.objects;
drop policy if exists "Clients can delete their own unconfirmed private documents" on storage.objects;
drop policy if exists "Clients can delete only unlinked private storage files" on storage.objects;
create policy "Clients can delete only unlinked private storage files"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'financial-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
    and not public.is_protected_storage_document(name)
    and not public.is_registered_storage_document(name)
  );

-- ==============================================================================
-- 9. CLEANUP OF DEPRECATED v2 FUNCTIONS (NO-OP ON FRESH PROJECTS)
-- ==============================================================================

drop function if exists public.is_trusted_backend_context();
drop function if exists public.is_service_or_db_admin();
drop function if exists public.is_confirmed_storage_document(text);
drop function if exists public.guard_notification_update();
drop function if exists public.audit_notification_created();

-- ==============================================================================
-- 10. SAFE IDEMPOTENT BACKFILL FOR ANY PRE-EXISTING `auth.users` ACCOUNTS
-- ==============================================================================

insert into public.profiles (id, email, full_name, role)
select u.id, u.email, coalesce(nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), ''), 'client'
from auth.users u
on conflict (id) do nothing;

-- ==============================================================================
-- 11. VERIFICATION QUERIES & 4-ROLE AUTOMATED SECURITY TESTS (COMMENTED OUT)
-- ==============================================================================

/*
-- SECTION A: STRUCTURAL & PERMISSION VERIFICATION (Run as postgres)
select tablename, rowsecurity from pg_tables where schemaname = 'public' order by tablename;

select table_name, grantee, string_agg(privilege_type, ', ' order by privilege_type) as privileges
from information_schema.role_table_grants
where table_schema = 'public' and grantee in ('anon', 'authenticated')
group by table_name, grantee order by table_name, grantee;

select id, name, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'financial-documents';

select policyname, cmd from pg_policies where schemaname = 'storage' and tablename = 'objects' order by cmd;

select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.appointments'::regclass and contype = 'x';

select policyname, cmd from pg_policies where schemaname = 'public' and tablename = 'audit_logs';

select
  has_function_privilege('anon', 'public.record_audit_event(uuid,uuid,text,text,uuid,jsonb)', 'execute') as anon_exec,
  has_function_privilege('authenticated', 'public.record_audit_event(uuid,uuid,text,text,uuid,jsonb)', 'execute') as auth_exec,
  has_function_privilege('service_role', 'public.record_audit_event(uuid,uuid,text,text,uuid,jsonb)', 'execute') as service_exec;

select proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and pg_get_functiondef(p.oid) ilike '%trusted_workflow%'; -- Expected: 0 rows

select p.proname, p.prosecdef, p.proconfig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef = true order by p.proname; -- Expected: search_path=public, pg_temp

-- SECTION B: 4-ROLE AUTOMATED NEGATIVE & ISOLATION TESTS (Rolls back cleanly)
-- Register 4 test users via Supabase Auth first and substitute their UUIDs below.
begin;
do $$
declare
  v_client_a         uuid := '<CLIENT_A_UUID>'::uuid;
  v_client_b         uuid := '<CLIENT_B_UUID>'::uuid;
  v_assigned_admin   uuid := '<ASSIGNED_ADMIN_UUID>'::uuid;
  v_unassigned_admin uuid := '<UNASSIGNED_ADMIN_UUID>'::uuid;
  v_path_a_confirmed text := v_client_a::text || '/t_confirmed.pdf';
  v_path_a_linked    text := v_client_a::text || '/t_verified_tx_unconfirmed_doc.pdf';
  v_path_a_review    text := v_client_a::text || '/t_review.pdf';
  v_path_b_doc       text := v_client_b::text || '/t_client_b.pdf';
  v_doc_a_confirmed  uuid;
  v_doc_a_linked     uuid;
  v_doc_a_review     uuid;
  v_doc_b            uuid;
  v_tx_a_verified    uuid;
  v_tx_a_recorded    uuid;
  v_ext_a_review     uuid;
  v_apt_a_2          uuid;
  v_notif_a          uuid;
  v_blocked          boolean;
  v_rowcount         integer;
  v_rpc              jsonb;
begin
  -- Fixture setup (postgres)
  update public.profiles set role = 'admin' where id in (v_assigned_admin, v_unassigned_admin);
  update public.profiles set role = 'client' where id in (v_client_a, v_client_b);
  delete from public.client_admin_assignments where client_id in (v_client_a, v_client_b);
  insert into public.client_admin_assignments (client_id, admin_id, active) values (v_client_a, v_assigned_admin, true);

  insert into storage.objects (bucket_id, name, owner) values
    ('financial-documents', v_path_a_confirmed, v_client_a),
    ('financial-documents', v_path_a_linked,    v_client_a),
    ('financial-documents', v_path_a_review,    v_client_a),
    ('financial-documents', v_path_b_doc,       v_client_b);

  insert into public.documents (client_id, uploaded_by, file_name, storage_path, mime_type, file_size_bytes, document_type, status)
  values (v_client_a, v_client_a, 'confirmed.pdf', v_path_a_confirmed, 'application/pdf', 2048, 'receipt', 'Confirmed') returning id into v_doc_a_confirmed;
  insert into public.documents (client_id, uploaded_by, file_name, storage_path, mime_type, file_size_bytes, document_type, status)
  values (v_client_a, v_client_a, 'unconfirmed_linked.pdf', v_path_a_linked, 'application/pdf', 2048, 'receipt', 'Uploaded') returning id into v_doc_a_linked;
  insert into public.documents (client_id, uploaded_by, file_name, storage_path, mime_type, file_size_bytes, document_type, status)
  values (v_client_a, v_client_a, 'review.pdf', v_path_a_review, 'application/pdf', 2048, 'receipt', 'Review Required') returning id into v_doc_a_review;
  insert into public.documents (client_id, uploaded_by, file_name, storage_path, mime_type, file_size_bytes, document_type, status)
  values (v_client_b, v_client_b, 'client_b.pdf', v_path_b_doc, 'application/pdf', 2048, 'receipt', 'Uploaded') returning id into v_doc_b;

  insert into public.transactions (client_id, created_by, type, amount, category, merchant, transaction_date, status, receipt_document_id, verified_by, verified_at)
  values (v_client_a, v_assigned_admin, 'expense', 250.00, 'Office', 'Staples', current_date, 'verified', v_doc_a_linked, v_assigned_admin, now()) returning id into v_tx_a_verified;
  insert into public.transactions (client_id, created_by, type, amount, category, merchant, transaction_date, status)
  values (v_client_a, v_client_a, 'expense', 40.00, 'Software', 'SaaS', current_date, 'recorded') returning id into v_tx_a_recorded;

  insert into public.document_extractions (document_id, client_id, suggested_transaction_type, suggested_date, suggested_amount, suggested_merchant, suggested_category, raw_ai_payload)
  values (v_doc_a_review, v_client_a, 'expense', current_date, 99.50, 'Hydro', 'Utilities', '{"ok":true}'::jsonb) returning id into v_ext_a_review;

  insert into public.appointments (client_id, admin_id, appointment_date, start_time, duration_minutes, reason, status)
  values (v_client_a, v_assigned_admin, current_date + 7, '10:00'::time, 45, 'T1 Review', 'Confirmed');
  insert into public.appointments (client_id, admin_id, appointment_date, start_time, duration_minutes, reason, status)
  values (v_client_a, v_assigned_admin, current_date + 7, '10:30'::time, 30, 'Overlap', 'Pending') returning id into v_apt_a_2;

  insert into public.chat_messages (user_id, role, content, citations) values
    (v_client_a, 'user', 'When is T1 due?', '[]'::jsonb),
    (v_client_a, 'assistant', 'April 30 for most individuals.', '[{"id":"cra-deadlines"}]'::jsonb);

  insert into public.notifications (recipient_id, sender_id, type, title, message, email_delivery_status)
  values (v_client_a, v_assigned_admin, 'missing_document_request', 'Missing T4', 'Upload T4', 'skipped') returning id into v_notif_a;

  -- Positive trusted backend test: direct backend marks email sent + triggers audit
  update public.notifications set email_delivery_status = 'sent' where id = v_notif_a;
  if not exists (select 1 from public.audit_logs where entity_id = v_notif_a and action = 'notification_email_sent') then
    raise exception 'FAIL BACKEND: notification_email_sent audit log missing';
  end if;
  update public.notifications set email_delivery_status = 'skipped' where id = v_notif_a;

  -- === CLIENT A TESTS ===
  set local role authenticated;
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', v_client_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('role','authenticated','sub',v_client_a::text)::text, true);

  v_blocked := false; begin update public.profiles set role = 'admin' where id = v_client_a; exception when others then v_blocked := true; end;
  if not v_blocked then raise exception 'FAIL T01: Client A self-promotion'; end if;

  v_blocked := false; begin update public.profiles set email = 'spoof@example.ca' where id = v_client_a; exception when others then v_blocked := true; end;
  if not v_blocked then raise exception 'FAIL T02: Client A email spoof'; end if;

  -- GUC spoofing MUST fail
  perform set_config('app.trusted_workflow', 'true', true);
  v_blocked := false; begin insert into public.audit_logs (actor_id, target_client_id, action, entity_type) values (v_client_a, v_client_a, 'forged', 'tx'); exception when others then v_blocked := true; end;
  if not v_blocked then raise exception 'FAIL T03: GUC spoof bypassed audit_logs'; end if;

  v_blocked := false; begin perform public.record_audit_event(v_client_a, v_client_a, 'forged', 'tx', null, '{}'::jsonb); exception when others then v_blocked := true; end;
  if not v_blocked then raise exception 'FAIL T04: Client A called record_audit_event'; end if;

  -- Fake assistant message & forged citations MUST fail
  v_blocked := false; begin insert into public.chat_messages (user_id, role, content) values (v_client_a, 'assistant', 'Fake advice'); exception when others then v_blocked := true; end;
  if not v_blocked then raise exception 'FAIL T05: Client A created fake assistant message'; end if;

  v_blocked := false; begin insert into public.chat_messages (user_id, role, content, citations) values (v_client_a, 'user', 'Hi', '[{"fake":true}]'::jsonb); exception when others then v_blocked := true; end;
  if not v_blocked then raise exception 'FAIL T06: Client A forged citations'; end if;

  -- Fake email_delivery_status = 'sent' MUST fail
  v_blocked := false; begin update public.notifications set email_delivery_status = 'sent' where id = v_notif_a; exception when others then v_blocked := true; end;
  if not v_blocked then raise exception 'FAIL T07: Client A marked email sent'; end if;

  -- Verified transaction & extraction tampering MUST fail
  v_blocked := false; begin insert into public.transactions (client_id, created_by, type, amount, category, merchant, transaction_date, status, verified_by, verified_at) values (v_client_a, v_client_a, 'income', 100, 'Salary', 'X', current_date, 'verified', v_client_a, now()); exception when others then v_blocked := true; end;
  if not v_blocked then raise exception 'FAIL T08: Client A created verified tx'; end if;

  update public.transactions set amount = 999 where id = v_tx_a_verified; get diagnostics v_rowcount = row_count;
  if v_rowcount <> 0 then raise exception 'FAIL T09: Client A modified verified tx'; end if;

  v_blocked := false; begin update public.document_extractions set reviewed_by = v_client_a, reviewed_at = now() where id = v_ext_a_review; exception when others then v_blocked := true; end;
  if not v_blocked then raise exception 'FAIL T10: Client A approved extraction'; end if;

  -- Storage & metadata protection for BOTH Confirmed doc AND unconfirmed doc linked to verified tx
  delete from public.documents where id in (v_doc_a_confirmed, v_doc_a_linked); get diagnostics v_rowcount = row_count;
  if v_rowcount <> 0 then raise exception 'FAIL T11a: Client A deleted confirmed or verified-tx-linked doc metadata'; end if;

  delete from storage.objects where bucket_id = 'financial-documents' and name in (v_path_a_confirmed, v_path_a_linked); get diagnostics v_rowcount = row_count;
  if v_rowcount <> 0 then raise exception 'FAIL T11b: Client A deleted confirmed or verified-tx-linked storage file'; end if;

  update storage.objects set metadata = '{"tampered":true}'::jsonb where bucket_id = 'financial-documents' and name in (v_path_a_confirmed, v_path_a_linked); get diagnostics v_rowcount = row_count;
  if v_rowcount <> 0 then raise exception 'FAIL T11c: Client A replaced confirmed or verified-tx-linked storage file'; end if;

  v_blocked := false; begin insert into storage.objects (bucket_id, name, owner) values ('financial-documents', v_path_a_linked, v_client_a); exception when others then v_blocked := true; end;
  if not v_blocked then raise exception 'FAIL T11d: Client A overwrote verified-tx-linked storage path via INSERT'; end if;

  v_blocked := false; begin insert into public.transactions (client_id, created_by, type, amount, category, merchant, transaction_date, receipt_document_id) values (v_client_a, v_client_a, 'expense', 20, 'Meals', 'Cafe', current_date, v_doc_b); exception when others then v_blocked := true; end;
  if not v_blocked then raise exception 'FAIL T12: Cross-client receipt_document_id allowed'; end if;

  -- === CLIENT B ISOLATION ===
  perform set_config('request.jwt.claim.sub', v_client_b::text, true);
  perform set_config('request.jwt.claims', json_build_object('role','authenticated','sub',v_client_b::text)::text, true);
  if (select count(*) from public.profiles where id = v_client_a) <> 0
     or (select count(*) from public.transactions where client_id = v_client_a) <> 0
     or (select count(*) from public.documents where client_id = v_client_a) <> 0
     or (select count(*) from public.chat_messages where user_id = v_client_a) <> 0
     or (select count(*) from public.audit_logs where target_client_id = v_client_a) <> 0
     or (select count(*) from storage.objects where bucket_id = 'financial-documents' and name = v_path_a_linked) <> 0 then
    raise exception 'FAIL T13: Client B accessed Client A data/storage';
  end if;

  -- === ASSIGNED ADMINISTRATOR (Client A ONLY) ===
  perform set_config('request.jwt.claim.sub', v_assigned_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('role','authenticated','sub',v_assigned_admin::text)::text, true);

  if (select count(*) from public.chat_messages where user_id = v_client_a) <> 0
     or (select count(*) from public.documents where client_id = v_client_b) <> 0 then
    raise exception 'FAIL T14: Assigned Admin accessed private chat or Client B';
  end if;

  -- Admin CANNOT forge assistant messages or email_delivery_status = 'sent'
  v_blocked := false; begin insert into public.chat_messages (user_id, role, content) values (v_assigned_admin, 'assistant', 'Fake admin assistant'); exception when others then v_blocked := true; end;
  if not v_blocked then raise exception 'FAIL T15: Admin created fake assistant message'; end if;

  v_blocked := false; begin insert into public.notifications (recipient_id, sender_id, type, title, message, email_delivery_status) values (v_client_a, v_assigned_admin, 'missing_document_request', 'Fake', 'Body', 'sent'); exception when others then v_blocked := true; end;
  if not v_blocked then raise exception 'FAIL T16a: Admin inserted notification with email_delivery_status = sent'; end if;

  update public.notifications set email_delivery_status = 'sent' where id = v_notif_a; get diagnostics v_rowcount = row_count;
  if v_rowcount <> 0 then raise exception 'FAIL T16b: Admin updated email_delivery_status to sent'; end if;

  -- Overlapping confirmed appointment MUST fail (23P01)
  v_blocked := false; begin update public.appointments set status = 'Confirmed' where id = v_apt_a_2; exception when exclusion_violation then v_blocked := true; end;
  if not v_blocked then raise exception 'FAIL T17: Overlapping confirmed appointment allowed'; end if;

  -- Authorized RPC succeeds and does NOT leak privileges afterward in the same transaction
  v_rpc := public.approve_document_extraction(v_doc_a_review, 'expense', current_date, 99.50, 'Hydro', 'Utilities', null, null, true);
  if (v_rpc ->> 'status') <> 'Confirmed' then raise exception 'FAIL T18a: approve_document_extraction failed'; end if;

  v_blocked := false; begin insert into public.audit_logs (actor_id, target_client_id, action, entity_type) values (v_assigned_admin, v_client_a, 'post_rpc_forge', 'doc'); exception when others then v_blocked := true; end;
  if not v_blocked then raise exception 'FAIL T18b: Privilege leaked after SECURITY DEFINER RPC'; end if;

  -- === UNASSIGNED ADMINISTRATOR ===
  perform set_config('request.jwt.claim.sub', v_unassigned_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('role','authenticated','sub',v_unassigned_admin::text)::text, true);

  if (select count(*) from public.profiles where id in (v_client_a, v_client_b)) <> 0
     or (select count(*) from public.transactions where client_id in (v_client_a, v_client_b)) <> 0
     or (select count(*) from public.documents where client_id in (v_client_a, v_client_b)) <> 0
     or (select count(*) from public.audit_logs where target_client_id in (v_client_a, v_client_b)) <> 0
     or (select count(*) from storage.objects where bucket_id = 'financial-documents' and name in (v_path_a_confirmed, v_path_b_doc)) <> 0 then
    raise exception 'FAIL T19: Unassigned Admin viewed unassigned client records/storage';
  end if;

  v_blocked := false; begin perform public.approve_document_extraction(v_doc_a_linked, 'expense', current_date, 50, 'X', 'Office'); exception when others then v_blocked := true; end;
  if not v_blocked then raise exception 'FAIL T20: Unassigned Admin approved extraction'; end if;

  reset role;
  raise notice 'ALL 20 SECURITY TESTS PASSED — rolling back cleanly.';
end $$;
rollback;
*/
