-- ==============================================================================
-- PennyWise Pro — Superadmin Role, Client Assignment History & Hardened RLS
-- Migration: 20261206_superadmin_role.sql
--
-- DO NOT AUTO-APPLY: Review and execute manually in Supabase SQL Editor or via
-- `supabase db push`.
--
-- Summary of changes:
--   1. Expand `public.profiles.role` to ('client', 'admin', 'superadmin').
--   2. Add `public.profiles.assigned_admin_id` (backfilled from active rows in
--      `public.client_admin_assignments`).
--   3. Create append-only `public.assignment_history` table.
--   4. Add `SECURITY DEFINER` functions `public.set_user_role(user_id, role)`
--      and `public.assign_client(client_id, admin_id)` restricted strictly to
--      authenticated `superadmin` callers.
--   5. Harden `public.profiles` RLS, column-level UPDATE privileges, and
--      BEFORE UPDATE guard trigger so users cannot modify `role` or
--      `assigned_admin_id` directly; superadmin reads all profiles, admins
--      read only their assigned clients (+ own profile), clients read only
--      themselves.
-- ==============================================================================

begin;

-- ==============================================================================
-- 1. EXPAND `public.profiles` ROLE VALUES & ADD `assigned_admin_id`
-- ==============================================================================

-- 1.1 Drop any existing CHECK constraint on `public.profiles.role` (regardless of auto-generated name)
do $$
declare
  v_conname text;
begin
  for v_conname in
    select c.conname
    from pg_constraint c
    join pg_attribute a
      on a.attrelid = c.conrelid
     and a.attnum = any (c.conkey)
    where c.conrelid = 'public.profiles'::regclass
      and c.contype = 'c'
      and a.attname = 'role'
  loop
    execute format('alter table public.profiles drop constraint if exists %I', v_conname);
  end loop;
end;
$$;

alter table public.profiles
  add constraint chk_profiles_role
  check (role in ('client', 'admin', 'superadmin'));

-- 1.2 Add `assigned_admin_id` column on `public.profiles`
alter table public.profiles
  add column if not exists assigned_admin_id uuid
  references public.profiles (id) on delete set null;

alter table public.profiles
  drop constraint if exists chk_profiles_not_self_assigned;

alter table public.profiles
  add constraint chk_profiles_not_self_assigned
  check (assigned_admin_id is null or assigned_admin_id <> id);

create index if not exists idx_profiles_assigned_admin_id
  on public.profiles (assigned_admin_id)
  where assigned_admin_id is not null;

-- ==============================================================================
-- 2. CREATE `public.assignment_history` TABLE
-- ==============================================================================

create table if not exists public.assignment_history (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles (id) on delete cascade,
  old_admin_id uuid references public.profiles (id) on delete set null,
  new_admin_id uuid references public.profiles (id) on delete set null,
  changed_by uuid not null references public.profiles (id) on delete restrict,
  changed_at timestamptz not null default now()
);

create index if not exists idx_assignment_history_client_changed_at
  on public.assignment_history (client_id, changed_at desc);

create index if not exists idx_assignment_history_changed_by
  on public.assignment_history (changed_by, changed_at desc);

-- ==============================================================================
-- 3. SECURITY HELPER FUNCTIONS
-- ==============================================================================

-- Unforgeable PostgreSQL execution-role check (SECURITY INVOKER).
-- True ONLY for direct DBA / service_role sessions OR while executing inside a
-- vetted SECURITY DEFINER function owned by postgres.
create or replace function public.is_privileged_db_context()
returns boolean
language sql
stable
set search_path = public, pg_temp
as $$
  select current_user in ('postgres', 'service_role', 'supabase_admin', 'supabase_auth_admin');
$$;

create or replace function public.current_user_role()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.role from public.profiles p where p.id = auth.uid();
$$;

create or replace function public.current_user_email()
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.email from public.profiles p where p.id = auth.uid();
$$;

create or replace function public.current_user_assigned_admin_id()
returns uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p.assigned_admin_id from public.profiles p where p.id = auth.uid();
$$;

create or replace function public.is_superadmin()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'superadmin'
  );
$$;

-- Active assigned-admin check: caller must have role = 'admin' and target must
-- be a client assigned to auth.uid() (via profiles.assigned_admin_id or active
-- client_admin_assignments row).
create or replace function public.is_assigned_admin(target_client uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.profiles admin_p
    join public.profiles client_p on client_p.id = target_client
    where admin_p.id = auth.uid()
      and admin_p.role = 'admin'
      and client_p.role = 'client'
      and (
        client_p.assigned_admin_id = auth.uid()
        or exists (
          select 1
          from public.client_admin_assignments a
          where a.client_id = target_client
            and a.admin_id = auth.uid()
            and a.active = true
        )
      )
  );
$$;

revoke all on function public.is_privileged_db_context() from public, anon;
grant execute on function public.is_privileged_db_context() to authenticated, service_role;

revoke all on function public.current_user_role() from public, anon;
grant execute on function public.current_user_role() to authenticated, service_role;

revoke all on function public.current_user_email() from public, anon;
grant execute on function public.current_user_email() to authenticated, service_role;

revoke all on function public.current_user_assigned_admin_id() from public, anon;
grant execute on function public.current_user_assigned_admin_id() to authenticated, service_role;

revoke all on function public.is_superadmin() from public, anon;
grant execute on function public.is_superadmin() to authenticated, service_role;

revoke all on function public.is_assigned_admin(uuid) from public, anon;
grant execute on function public.is_assigned_admin(uuid) to authenticated, service_role;

-- ==============================================================================
-- 4. GUARD TRIGGERS (BLOCK DIRECT EDITS TO `role` & `assigned_admin_id`)
-- ==============================================================================

-- Replace legacy trigger(s) so direct `authenticated`/`anon` updates to `role`
-- or `assigned_admin_id` always fail, while vetted `SECURITY DEFINER` RPCs
-- (`set_user_role`, `assign_client`) owned by `postgres` are permitted.
create or replace function public.guard_profile_changes()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.role is distinct from old.role and not public.is_privileged_db_context() then
    raise exception 'Role changes are restricted to superadmin via set_user_role().'
      using errcode = '42501';
  end if;

  if new.assigned_admin_id is distinct from old.assigned_admin_id and not public.is_privileged_db_context() then
    raise exception 'Assigned admin changes are restricted to superadmin via assign_client().'
      using errcode = '42501';
  end if;

  if new.email is distinct from old.email and not public.is_privileged_db_context() then
    raise exception 'Profile email is managed by Supabase Auth and cannot be edited directly.'
      using errcode = '42501';
  end if;

  if not public.is_privileged_db_context() then
    new.created_at := old.created_at;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_prevent_role_escalation on public.profiles;
drop trigger if exists trg_guard_profile_changes on public.profiles;
create trigger trg_guard_profile_changes
  before update on public.profiles
  for each row execute function public.guard_profile_changes();

-- Enforce append-only immutability on `public.assignment_history`
create or replace function public.guard_assignment_history()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if not public.is_privileged_db_context() then
      raise exception 'Direct writes to assignment_history are prohibited. Use assign_client().'
        using errcode = '42501';
    end if;
    return new;
  end if;

  raise exception 'assignment_history records are immutable and cannot be updated or deleted.'
    using errcode = '42501';
end;
$$;

drop trigger if exists trg_guard_assignment_history on public.assignment_history;
create trigger trg_guard_assignment_history
  before insert or update or delete on public.assignment_history
  for each row execute function public.guard_assignment_history();

-- Backfill `public.profiles.assigned_admin_id` from existing active rows in
-- `public.client_admin_assignments` (runs as migration owner / postgres)
update public.profiles p
set assigned_admin_id = latest.admin_id
from (
  select distinct on (a.client_id)
    a.client_id,
    a.admin_id
  from public.client_admin_assignments a
  join public.profiles ap on ap.id = a.admin_id and ap.role = 'admin'
  where a.active = true
  order by a.client_id, a.assigned_at desc
) latest
where p.id = latest.client_id
  and p.role = 'client'
  and p.assigned_admin_id is null;

-- ==============================================================================
-- 5. SECURITY DEFINER SUPERADMIN FUNCTIONS
-- ==============================================================================

-- 5.1 set_user_role(user_id, role)
create or replace function public.set_user_role(user_id uuid, role text)
returns public.profiles
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller_id uuid := auth.uid();
  v_caller_role text;
  v_old_role text;
  v_other_superadmins integer;
  v_updated public.profiles;
  v_affected_client record;
begin
  -- Strict superadmin authorization check
  if v_caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select p.role into v_caller_role
  from public.profiles p
  where p.id = v_caller_id;

  if v_caller_role is distinct from 'superadmin' then
    raise exception 'Permission denied: only a superadmin can change user roles.'
      using errcode = '42501';
  end if;

  -- Validate inputs
  if set_user_role.user_id is null then
    raise exception 'user_id is required.' using errcode = '22023';
  end if;

  if set_user_role.role is null or set_user_role.role not in ('client', 'admin', 'superadmin') then
    raise exception 'Invalid role "%". Allowed values: client, admin, superadmin.', coalesce(set_user_role.role, 'NULL')
      using errcode = '22023';
  end if;

  -- Lock target profile row
  select p.role into v_old_role
  from public.profiles p
  where p.id = set_user_role.user_id
  for update;

  if not found then
    raise exception 'Target user profile not found.' using errcode = 'P0002';
  end if;

  -- Prevent removing the last remaining superadmin
  if v_old_role = 'superadmin' and set_user_role.role <> 'superadmin' then
    select count(*) into v_other_superadmins
    from public.profiles p
    where p.role = 'superadmin'
      and p.id <> set_user_role.user_id;

    if v_other_superadmins = 0 then
      raise exception 'Cannot demote the last remaining superadmin.' using errcode = '22023';
    end if;
  end if;

  -- Update role (clear assigned_admin_id if target is no longer a client)
  update public.profiles p
  set role = set_user_role.role,
      assigned_admin_id = case when set_user_role.role = 'client' then p.assigned_admin_id else null end,
      updated_at = now()
  where p.id = set_user_role.user_id
  returning * into v_updated;

  -- Keep client_admin_assignments and assignment_history consistent on role transitions
  if v_old_role = 'client' and set_user_role.role <> 'client' then
    update public.client_admin_assignments a
    set active = false
    where a.client_id = set_user_role.user_id
      and a.active = true;
  end if;

  if v_old_role = 'admin' and set_user_role.role <> 'admin' then
    for v_affected_client in
      select p.id as client_id, p.assigned_admin_id as old_admin_id
      from public.profiles p
      where p.assigned_admin_id = set_user_role.user_id
      for update
    loop
      update public.profiles p
      set assigned_admin_id = null,
          updated_at = now()
      where p.id = v_affected_client.client_id;

      insert into public.assignment_history (client_id, old_admin_id, new_admin_id, changed_by, changed_at)
      values (v_affected_client.client_id, v_affected_client.old_admin_id, null, v_caller_id, now());
    end loop;

    update public.client_admin_assignments a
    set active = false
    where a.admin_id = set_user_role.user_id
      and a.active = true;
  end if;

  -- Audit log
  insert into public.audit_logs (actor_id, target_client_id, action, entity_type, entity_id, metadata)
  values (
    v_caller_id,
    case when v_old_role = 'client' or set_user_role.role = 'client' then set_user_role.user_id else null end,
    'user_role_updated',
    'profile',
    set_user_role.user_id,
    jsonb_build_object('old_role', v_old_role, 'new_role', set_user_role.role)
  );

  return v_updated;
end;
$$;

-- 5.2 assign_client(client_id, admin_id)
create or replace function public.assign_client(client_id uuid, admin_id uuid)
returns public.assignment_history
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_caller_id uuid := auth.uid();
  v_caller_role text;
  v_client_role text;
  v_admin_role text;
  v_old_admin_id uuid;
  v_history public.assignment_history;
begin
  -- Strict superadmin authorization check
  if v_caller_id is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;

  select p.role into v_caller_role
  from public.profiles p
  where p.id = v_caller_id;

  if v_caller_role is distinct from 'superadmin' then
    raise exception 'Permission denied: only a superadmin can assign clients.'
      using errcode = '42501';
  end if;

  -- Validate inputs
  if assign_client.client_id is null or assign_client.admin_id is null then
    raise exception 'Both client_id and admin_id are required.' using errcode = '22023';
  end if;

  if assign_client.client_id = assign_client.admin_id then
    raise exception 'client_id and admin_id must be distinct users.' using errcode = '22023';
  end if;

  -- Lock & verify client profile
  select p.role, p.assigned_admin_id
  into v_client_role, v_old_admin_id
  from public.profiles p
  where p.id = assign_client.client_id
  for update;

  if not found then
    raise exception 'Target client profile not found.' using errcode = 'P0002';
  end if;

  if v_client_role is distinct from 'client' then
    raise exception 'Target client_id must reference a profile with role = client.'
      using errcode = '22023';
  end if;

  -- Verify target admin_id is an admin
  select p.role into v_admin_role
  from public.profiles p
  where p.id = assign_client.admin_id;

  if not found then
    raise exception 'Target admin profile not found.' using errcode = 'P0002';
  end if;

  if v_admin_role is distinct from 'admin' then
    raise exception 'Target admin_id must reference a profile with role = admin.'
      using errcode = '22023';
  end if;

  -- Fallback lookup in client_admin_assignments if profiles.assigned_admin_id was null
  if v_old_admin_id is null then
    select a.admin_id into v_old_admin_id
    from public.client_admin_assignments a
    where a.client_id = assign_client.client_id
      and a.active = true
    order by a.assigned_at desc
    limit 1;
  end if;

  -- Update assigned_admin_id column on public.profiles
  update public.profiles p
  set assigned_admin_id = assign_client.admin_id,
      updated_at = now()
  where p.id = assign_client.client_id;

  -- Sync public.client_admin_assignments (single active admin per client)
  update public.client_admin_assignments a
  set active = false
  where a.client_id = assign_client.client_id
    and a.admin_id <> assign_client.admin_id
    and a.active = true;

  insert into public.client_admin_assignments (client_id, admin_id, active, assigned_at)
  values (assign_client.client_id, assign_client.admin_id, true, now())
  on conflict (client_id, admin_id) do update
    set active = true,
        assigned_at = now();

  -- Record assignment history
  insert into public.assignment_history (client_id, old_admin_id, new_admin_id, changed_by, changed_at)
  values (assign_client.client_id, v_old_admin_id, assign_client.admin_id, v_caller_id, now())
  returning * into v_history;

  -- Audit log
  insert into public.audit_logs (actor_id, target_client_id, action, entity_type, entity_id, metadata)
  values (
    v_caller_id,
    assign_client.client_id,
    'client_assigned',
    'assignment_history',
    v_history.id,
    jsonb_build_object(
      'old_admin_id', v_old_admin_id,
      'new_admin_id', assign_client.admin_id
    )
  );

  return v_history;
end;
$$;

revoke all on function public.set_user_role(uuid, text) from public, anon;
grant execute on function public.set_user_role(uuid, text) to authenticated, service_role;

revoke all on function public.assign_client(uuid, uuid) from public, anon;
grant execute on function public.assign_client(uuid, uuid) to authenticated, service_role;

-- ==============================================================================
-- 6. LEAST-PRIVILEGE GRANTS & ROW LEVEL SECURITY (RLS)
-- ==============================================================================

-- 6.1 public.profiles: column-level UPDATE restriction + strict SELECT/UPDATE RLS
alter table public.profiles enable row level security;

revoke all on table public.profiles from public, anon, authenticated;
grant select on table public.profiles to authenticated;
grant update (full_name, phone, province, preferred_tax_year) on table public.profiles to authenticated;
grant all on table public.profiles to service_role;

drop policy if exists "Users can view own profile" on public.profiles;
drop policy if exists "Assigned admins can view assigned client profiles" on public.profiles;
drop policy if exists "Clients can view their assigned administrator basic profile" on public.profiles;
drop policy if exists "Superadmins can view all profiles" on public.profiles;
drop policy if exists "Users can update own profile fields" on public.profiles;
drop policy if exists "Users can update own non-privileged profile fields" on public.profiles;

-- Clients read only themselves; admins also read their own profile
create policy "Users can view own profile"
  on public.profiles for select
  to authenticated
  using (auth.uid() = id);

-- Admins read only their assigned clients
create policy "Assigned admins can view assigned client profiles"
  on public.profiles for select
  to authenticated
  using (public.is_assigned_admin(id));

-- Superadmins read all profiles
create policy "Superadmins can view all profiles"
  on public.profiles for select
  to authenticated
  using (public.is_superadmin());

-- Users may update only their own non-privileged columns (never role, assigned_admin_id, or email)
create policy "Users can update own non-privileged profile fields"
  on public.profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (
    auth.uid() = id
    and role = public.current_user_role()
    and assigned_admin_id is not distinct from public.current_user_assigned_admin_id()
    and email = public.current_user_email()
  );

-- 6.2 public.client_admin_assignments: read-only to authenticated; writable only via assign_client()
alter table public.client_admin_assignments enable row level security;

revoke all on table public.client_admin_assignments from public, anon, authenticated;
grant select on table public.client_admin_assignments to authenticated;
grant all on table public.client_admin_assignments to service_role;

drop policy if exists "Clients and admins can view their own assignments" on public.client_admin_assignments;
create policy "Clients and admins can view their own assignments"
  on public.client_admin_assignments for select
  to authenticated
  using (
    auth.uid() = client_id
    or auth.uid() = admin_id
    or public.is_superadmin()
  );

-- 6.3 public.assignment_history: superadmin read-only; writable only via assign_client()
alter table public.assignment_history enable row level security;

revoke all on table public.assignment_history from public, anon, authenticated;
grant select on table public.assignment_history to authenticated;
grant all on table public.assignment_history to service_role;

drop policy if exists "Superadmins can view assignment history" on public.assignment_history;
create policy "Superadmins can view assignment history"
  on public.assignment_history for select
  to authenticated
  using (public.is_superadmin());

commit;

-- ==============================================================================
-- OPTIONAL DIAGNOSTIC: Run after applying to inspect any unexpected policies on
-- `public.profiles` in your live Supabase project:
--   select policyname, cmd, roles, qual, with_check
--   from pg_policies
--   where schemaname = 'public' and tablename = 'profiles';
--
-- BOOTSTRAP YOUR FIRST SUPERADMIN (run manually in Supabase SQL Editor as postgres):
--   update public.profiles set role = 'superadmin' where email = 'you@example.com';
-- ==============================================================================
