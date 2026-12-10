-- ==============================================================================
-- PennyWise Pro — Additive Migration: Client Document Confirmation Workflow
-- File: supabase/migrations/20261121_client_document_confirmation.sql
--
-- Target Workflow:
--   Client uploads -> AI extracts ('Review Required') -> Client reviews ->
--   Confirm & Save -> 'Client Confirmed' (1 'recorded' ledger transaction).
--   Administrator tax verification ('Confirmed' + 'verified' transaction) remains
--   optional and separate.
--
-- Design & Compatibility:
--   - Additive and idempotent on top of `pennywise_schema_v3.sql` (and compatible
--     with `20261120_itemized_extractions.sql`).
--   - Preserves `public.is_privileged_db_context()`, existing triggers, RLS
--     policies, private Storage protections, immutable `raw_ai_payload`, and
--     existing administrator verification functions (`approve_document_extraction`).
--   - Enforces at most ONE ledger transaction per receipt via both a partial
--     unique index (`uq_transactions_receipt_document_id`) and transactional
--     row locking (`FOR UPDATE`). Pre-existing duplicates abort the migration
--     with a clear error without modifying or deleting any existing records.
--   - Blocks reverting `'Client Confirmed'` documents to `'Review Required'`,
--     `'Uploaded'`, `'Processing'`, or `'Failed'` via direct updates (including
--     by assigned administrators); allows only the authorized transition to
--     `'Confirmed'`.
--   - Review carefully before running in Supabase SQL Editor. Do NOT auto-execute.
-- ==============================================================================

begin;

-- ==============================================================================
-- 1. Extend `public.documents.status` CHECK constraint with `'Client Confirmed'`
-- ==============================================================================
do $$
declare
  v_conname text;
begin
  for v_conname in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.documents'::regclass
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%status%'
      and pg_get_constraintdef(c.oid) ilike '%Review Required%'
  loop
    execute format('alter table public.documents drop constraint %I', v_conname);
  end loop;

  alter table public.documents
    add constraint chk_documents_status_valid
    check (
      status in (
        'Uploaded',
        'Processing',
        'Review Required',
        'Client Confirmed',
        'Confirmed',
        'Failed'
      )
    );
end
$$;

-- ==============================================================================
-- 2. Partial Unique Index: Enforce At Most One Transaction Per Receipt Document
--    - Allows unlimited manual transactions where `receipt_document_id IS NULL`.
--    - Never modifies or unlinks existing records: detects any pre-existing
--      duplicates, reports affected document IDs, and stops the migration with
--      a clear error. Creates the unique index only when existing data is clean.
-- ==============================================================================
do $$
declare
  v_dup_doc_count integer := 0;
  v_dup_summary text := '';
begin
  if not exists (
    select 1
    from pg_indexes
    where schemaname = 'public'
      and tablename = 'transactions'
      and indexname = 'uq_transactions_receipt_document_id'
  ) then
    with dups as (
      select
        receipt_document_id,
        count(*) as tx_count
      from public.transactions
      where receipt_document_id is not null
      group by receipt_document_id
      having count(*) > 1
    ),
    sample_dups as (
      select receipt_document_id, tx_count
      from dups
      order by tx_count desc, receipt_document_id asc
      limit 10
    )
    select
      (select count(*) from dups),
      coalesce(
        (select string_agg(receipt_document_id::text || ' (' || tx_count || ' rows)', ', ') from sample_dups),
        ''
      )
    into v_dup_doc_count, v_dup_summary;

    if v_dup_doc_count > 0 then
      raise exception
        'Migration aborted: found % receipt_document_id value(s) with duplicate rows in public.transactions [up to 10 shown: %]. Resolve duplicate transactions manually without modifying verified records, then re-run this migration. Inspect with: SELECT receipt_document_id, count(*) FROM public.transactions WHERE receipt_document_id IS NOT NULL GROUP BY receipt_document_id HAVING count(*) > 1;',
        v_dup_doc_count,
        v_dup_summary;
    end if;

    create unique index uq_transactions_receipt_document_id
      on public.transactions (receipt_document_id)
      where receipt_document_id is not null;
  end if;
end
$$;

-- ==============================================================================
-- 3. Minimal Updates to Existing Integrity Helpers & Triggers
--    Preserves `public.is_privileged_db_context()`, existing trigger bindings,
--    Storage protections, and admin verification workflows.
-- ==============================================================================

-- 3.1 Extend `public.is_protected_document(uuid)` to include `'Client Confirmed'`
--     so both document and private Storage guards protect client-confirmed files.
create or replace function public.is_protected_document(p_doc_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    exists (
      select 1
      from public.documents d
      where d.id = p_doc_id
        and d.status in ('Confirmed', 'Client Confirmed')
    )
    or exists (
      select 1
      from public.transactions t
      where t.receipt_document_id = p_doc_id
        and t.status = 'verified'
    )
    or exists (
      select 1
      from public.document_extractions e
      where e.document_id = p_doc_id
        and (e.reviewed_at is not null or e.confirmed_transaction_id is not null)
    );
$$;

revoke all on function public.is_protected_document(uuid) from public;
grant execute on function public.is_protected_document(uuid) to authenticated, service_role;

-- 3.2 Minimal update to `public.guard_document_integrity()`:
--     Preserves `public.is_privileged_db_context()` verbatim; extends client
--     write/delete protection to `'Client Confirmed'` alongside `'Confirmed'`.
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

      if old.status = 'Client Confirmed' and new.status not in ('Client Confirmed', 'Confirmed') then
        raise exception 'Client Confirmed financial documents cannot be reverted to %; only authorized verification to Confirmed is permitted.', new.status;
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
        if old.status in ('Confirmed', 'Client Confirmed') or public.is_protected_document(old.id) then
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
      if old.status in ('Confirmed', 'Client Confirmed') then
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

-- 3.3 Minimal update to `public.guard_document_extraction_integrity()`:
--     Preserves `public.is_privileged_db_context()` verbatim; locks client edits
--     once the parent document is `'Client Confirmed'` or `'Confirmed'`.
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
        if old.reviewed_at is not null or v_doc_status in ('Confirmed', 'Client Confirmed') then
          raise exception 'Reviewed or confirmed AI extractions cannot be modified by clients.';
        end if;
        if new.reviewed_by is distinct from old.reviewed_by
           or new.reviewed_at is distinct from old.reviewed_at
           or new.confirmed_transaction_id is distinct from old.confirmed_transaction_id then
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

-- ==============================================================================
-- 4. Controlled Client Confirmation RPC (`SECURITY DEFINER`)
--    - Owning client ONLY (`auth.uid() = documents.client_id`).
--    - Requires document status = `'Review Required'` and an unreviewed AI
--      extraction record, plus an existing private Storage file.
--    - Preserves `raw_ai_payload` immutably and keeps admin verification fields
--      (`reviewed_by`, `reviewed_at`, `confirmed_transaction_id`) strictly NULL.
--    - Supports itemized extraction columns when present without wiping stored
--      arrays when optional arguments are omitted (NULL).
--    - Creates or updates AT MOST ONE `'recorded'` transaction (never `'verified'`,
--      never modifies an existing `'verified'` transaction).
--    - Transitions `documents.status` -> `'Client Confirmed'` atomically.
-- ==============================================================================
create or replace function public.confirm_client_document_extraction(
  p_document_id uuid,
  p_type text,
  p_date date,
  p_amount numeric(12, 2),
  p_merchant text,
  p_category text,
  p_income numeric(12, 2) default null,
  p_tax_deducted numeric(12, 2) default null,
  p_create_recorded_transaction boolean default true,
  p_subtotal numeric(12, 2) default null,
  p_tax_amount numeric(12, 2) default null,
  p_tax_breakdown jsonb default null,
  p_currency text default null,
  p_line_items jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_doc public.documents%rowtype;
  v_ext public.document_extractions%rowtype;
  v_tx_id uuid := null;
  v_tx_status text := null;
  v_created_tx boolean := false;
  v_updated_tx boolean := false;
  v_item_count integer := 0;
  v_tx_description text;
  v_has_itemized_cols boolean := false;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;

  -- Input validation
  if p_type not in ('income', 'expense') then
    raise exception 'Invalid transaction type.';
  end if;
  if p_date is null then
    raise exception 'Document date is required.';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Total amount must be greater than zero.';
  end if;
  if char_length(trim(coalesce(p_merchant, ''))) = 0 then
    raise exception 'Merchant or employer name is required.';
  end if;
  if char_length(trim(coalesce(p_category, ''))) = 0 then
    raise exception 'Category is required.';
  end if;

  if (p_income is not null and p_income < 0)
     or (p_tax_deducted is not null and p_tax_deducted < 0)
     or (p_subtotal is not null and p_subtotal < 0)
     or (p_tax_amount is not null and p_tax_amount < 0) then
    raise exception 'Monetary extraction values cannot be negative.';
  end if;

  if p_currency is not null and p_currency !~ '^[A-Z]{3}$' then
    raise exception 'Currency must be a 3-letter uppercase ISO code.';
  end if;

  if p_line_items is not null and jsonb_typeof(p_line_items) <> 'array' then
    raise exception 'line_items must be a JSON array.';
  end if;

  if p_tax_breakdown is not null and jsonb_typeof(p_tax_breakdown) <> 'array' then
    raise exception 'tax_breakdown must be a JSON array.';
  end if;

  -- Serialize concurrent confirmations for the same document
  select * into v_doc from public.documents where id = p_document_id for update;
  if not found then
    raise exception 'Document not found.';
  end if;

  -- Strict ownership check: clients may confirm ONLY their own documents
  if v_doc.client_id <> auth.uid() then
    raise exception 'You are not authorized to confirm this document.';
  end if;

  if v_doc.status = 'Confirmed' then
    raise exception 'This document is already Confirmed and professionally verified.';
  end if;

  if v_doc.status = 'Client Confirmed' then
    raise exception 'This document is already Client Confirmed.';
  end if;

  if v_doc.status <> 'Review Required' then
    raise exception 'Run AI extraction before confirming this document (current status: %).', v_doc.status;
  end if;

  -- Ensure private Storage object exists before confirming
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'financial-documents' and o.name = v_doc.storage_path
  ) then
    raise exception 'Cannot confirm document because storage object (%) is missing.', v_doc.storage_path;
  end if;

  -- Lock extraction row and block overwriting any administrator review
  select * into v_ext
  from public.document_extractions
  where document_id = v_doc.id and client_id = v_doc.client_id
  for update;

  if not found then
    raise exception 'No AI extraction record exists for this document. Run AI extraction first.';
  end if;

  if v_ext.reviewed_at is not null or v_ext.confirmed_transaction_id is not null then
    raise exception 'This extraction has already been verified by an administrator and is locked.';
  end if;

  -- Check whether optional itemized columns from 20261120_itemized_extractions.sql exist
  select exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'document_extractions'
      and column_name = 'line_items'
  ) into v_has_itemized_cols;

  -- Save client-edited details while preserving raw_ai_payload & keeping admin fields NULL.
  -- When optional itemized arguments are omitted (NULL), preserve existing stored values.
  if v_has_itemized_cols then
    execute $q$
      update public.document_extractions
      set
        suggested_transaction_type = $1,
        suggested_date = $2,
        suggested_amount = $3,
        suggested_merchant = $4,
        suggested_category = $5,
        suggested_income = $6,
        suggested_tax_deducted = $7,
        suggested_subtotal = coalesce($8, suggested_subtotal),
        suggested_tax_amount = coalesce($9, suggested_tax_amount),
        suggested_tax_breakdown = coalesce($10, suggested_tax_breakdown),
        suggested_currency = coalesce($11, suggested_currency),
        line_items = coalesce($12, line_items),
        updated_at = now()
      where id = $13
        and reviewed_at is null
        and confirmed_transaction_id is null
      returning coalesce(jsonb_array_length(line_items), 0)
    $q$
    into v_item_count
    using
      p_type,
      p_date,
      p_amount,
      trim(p_merchant),
      trim(p_category),
      p_income,
      p_tax_deducted,
      p_subtotal,
      p_tax_amount,
      p_tax_breakdown,
      p_currency,
      p_line_items,
      v_ext.id;
  else
    update public.document_extractions
    set
      suggested_transaction_type = p_type,
      suggested_date = p_date,
      suggested_amount = p_amount,
      suggested_merchant = trim(p_merchant),
      suggested_category = trim(p_category),
      suggested_income = p_income,
      suggested_tax_deducted = p_tax_deducted,
      updated_at = now()
    where id = v_ext.id
      and reviewed_at is null
      and confirmed_transaction_id is null;

    if p_line_items is not null then
      v_item_count := jsonb_array_length(p_line_items);
    end if;
  end if;

  v_tx_description := case
    when v_item_count > 0 then 'Confirmed from ' || v_doc.file_name || ' (' || v_item_count || ' line items)'
    else 'Confirmed from ' || v_doc.file_name
  end;

  -- Enforce strictly ONE transaction for the receipt total:
  -- Prioritize any existing `verified` transaction so it is NEVER modified or duplicated.
  select t.id, t.status into v_tx_id, v_tx_status
  from public.transactions t
  where t.receipt_document_id = v_doc.id
    and t.client_id = v_doc.client_id
  order by (t.status = 'verified') desc, t.created_at asc
  limit 1
  for update;

  if v_tx_id is not null then
    -- Existing verified transaction: reuse untouched (never overwrite CPA verification)
    if v_tx_status = 'recorded' and p_create_recorded_transaction then
      update public.transactions
      set
        type = p_type,
        amount = p_amount,
        category = trim(p_category),
        merchant = trim(p_merchant),
        description = v_tx_description,
        transaction_date = p_date,
        updated_at = now()
      where id = v_tx_id
        and status = 'recorded';
      v_updated_tx := true;
    end if;
  elsif p_create_recorded_transaction then
    insert into public.transactions (
      client_id, created_by, type, amount, category, merchant, description,
      transaction_date, status, receipt_document_id, verified_by, verified_at
    ) values (
      v_doc.client_id, auth.uid(), p_type, p_amount, trim(p_category),
      trim(p_merchant), v_tx_description,
      p_date, 'recorded', v_doc.id, null, null
    ) returning id into v_tx_id;
    v_created_tx := true;
  end if;

  -- Transition document status atomically to `'Client Confirmed'`
  update public.documents
  set status = 'Client Confirmed', updated_at = now()
  where id = v_doc.id;

  return jsonb_build_object(
    'document_id', v_doc.id,
    'extraction_id', v_ext.id,
    'linked_transaction_id', v_tx_id,
    'created_transaction', v_created_tx,
    'updated_transaction', v_updated_tx,
    'status', 'Client Confirmed'
  );
end;
$$;

revoke all on function public.confirm_client_document_extraction(
  uuid, text, date, numeric, text, text, numeric, numeric, boolean,
  numeric, numeric, jsonb, text, jsonb
) from public, anon;

grant execute on function public.confirm_client_document_extraction(
  uuid, text, date, numeric, text, text, numeric, numeric, boolean,
  numeric, numeric, jsonb, text, jsonb
) to authenticated, service_role;

commit;

-- ==============================================================================
-- VERIFICATION & NEGATIVE SECURITY TESTS
-- Run manually in Supabase SQL Editor inside a rollback block (commits nothing).
-- ==============================================================================
/*
begin;
do $$
declare
  v_client_a uuid := gen_random_uuid();
  v_client_b uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_doc_id uuid;
  v_doc_linked_id uuid;
  v_doc_verified_tx_id uuid;
  v_path_a text := v_client_a::text || '/test_receipt_a.pdf';
  v_path_b text := v_client_a::text || '/test_receipt_b.pdf';
  v_path_c text := v_client_a::text || '/test_receipt_c.pdf';
  v_res jsonb;
  v_tx_count integer;
  v_tx_amount numeric(12,2);
  v_tx_status text;
  v_blocked boolean;
begin
  insert into auth.users (id, email, raw_user_meta_data, aud, role) values
    (v_client_a, 'client_a_confirm@test.ca', '{"full_name":"Client A"}', 'authenticated', 'authenticated'),
    (v_client_b, 'client_b_confirm@test.ca', '{"full_name":"Client B"}', 'authenticated', 'authenticated'),
    (v_admin, 'admin_confirm@test.ca', '{"full_name":"CPA Admin"}', 'authenticated', 'authenticated');
  update public.profiles set role = 'admin' where id = v_admin;
  insert into public.client_admin_assignments (client_id, admin_id, active) values (v_client_a, v_admin, true);

  insert into storage.objects (bucket_id, name, owner) values
    ('financial-documents', v_path_a, v_client_a),
    ('financial-documents', v_path_b, v_client_a),
    ('financial-documents', v_path_c, v_client_a);

  -- Doc 1: Fresh AI-extracted receipt
  insert into public.documents (client_id, uploaded_by, file_name, storage_path, mime_type, file_size_bytes, document_type, status)
  values (v_client_a, v_client_a, 'test_receipt_a.pdf', v_path_a, 'application/pdf', 1024, 'receipt', 'Review Required')
  returning id into v_doc_id;
  insert into public.document_extractions (document_id, client_id, suggested_transaction_type, suggested_date, suggested_amount, suggested_merchant, suggested_category, raw_ai_payload)
  values (v_doc_id, v_client_a, 'expense', current_date, 56.50, 'Staples', 'Office Supplies', '{"original":true}'::jsonb);

  -- Doc 2: Receipt with an existing linked `recorded` transaction
  insert into public.documents (client_id, uploaded_by, file_name, storage_path, mime_type, file_size_bytes, document_type, status)
  values (v_client_a, v_client_a, 'test_receipt_b.pdf', v_path_b, 'application/pdf', 1024, 'receipt', 'Review Required')
  returning id into v_doc_linked_id;
  insert into public.document_extractions (document_id, client_id, suggested_transaction_type, suggested_date, suggested_amount, suggested_merchant, suggested_category)
  values (v_doc_linked_id, v_client_a, 'expense', current_date, 99.00, 'Costco', 'Office Supplies');
  insert into public.transactions (client_id, created_by, type, amount, category, merchant, description, transaction_date, status, receipt_document_id)
  values (v_client_a, v_client_a, 'expense', 95.00, 'Office Supplies', 'Costco', 'Initial draft', current_date, 'recorded', v_doc_linked_id);

  -- Doc 3: Receipt already linked to a CPA `verified` transaction
  insert into public.documents (client_id, uploaded_by, file_name, storage_path, mime_type, file_size_bytes, document_type, status)
  values (v_client_a, v_client_a, 'test_receipt_c.pdf', v_path_c, 'application/pdf', 1024, 'receipt', 'Review Required')
  returning id into v_doc_verified_tx_id;
  insert into public.document_extractions (document_id, client_id, suggested_transaction_type, suggested_date, suggested_amount, suggested_merchant, suggested_category)
  values (v_doc_verified_tx_id, v_client_a, 'expense', current_date, 250.00, 'Bell Canada', 'Internet & Phone');
  insert into public.transactions (client_id, created_by, type, amount, category, merchant, description, transaction_date, status, receipt_document_id, verified_by, verified_at)
  values (v_client_a, v_admin, 'expense', 250.00, 'Internet & Phone', 'Bell Canada', 'CPA verified', current_date, 'verified', v_doc_verified_tx_id, v_admin, now());

  set local role authenticated;

  -- Test 1: Client B CANNOT confirm Client A's document
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', v_client_b::text, true);
  perform set_config('request.jwt.claims', json_build_object('role','authenticated','sub',v_client_b::text)::text, true);
  v_blocked := false;
  begin
    perform public.confirm_client_document_extraction(v_doc_id, 'expense', current_date, 56.50, 'Staples', 'Office Supplies', null, null, true);
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T1: Client B confirmed Client A document'; end if;

  -- Test 2: Client A CANNOT directly UPDATE documents.status
  perform set_config('request.jwt.claim.sub', v_client_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('role','authenticated','sub',v_client_a::text)::text, true);
  v_blocked := false;
  begin
    update public.documents set status = 'Client Confirmed' where id = v_doc_id;
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T2a: Client A bypassed direct status guard (Client Confirmed)'; end if;

  v_blocked := false;
  begin
    update public.documents set status = 'Confirmed' where id = v_doc_id;
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T2b: Client A bypassed direct status guard (Confirmed)'; end if;

  -- Test 3: Client A confirms Doc 1 via RPC -> Client Confirmed, 1 'recorded' tx, raw_ai_payload intact, reviewed_at NULL
  v_res := public.confirm_client_document_extraction(v_doc_id, 'expense', current_date, 56.50, 'Staples', 'Office Supplies', null, null, true);
  if (v_res ->> 'status') <> 'Client Confirmed' then raise exception 'FAIL T3a: Unexpected status %', v_res; end if;
  select count(*) into v_tx_count from public.transactions where receipt_document_id = v_doc_id and status = 'recorded' and verified_by is null;
  if v_tx_count <> 1 then raise exception 'FAIL T3b: Expected 1 recorded unverified tx, found %', v_tx_count; end if;
  if exists (select 1 from public.document_extractions where document_id = v_doc_id and (reviewed_at is not null or raw_ai_payload <> '{"original":true}'::jsonb)) then
    raise exception 'FAIL T3c: Client confirmation mutated admin review fields or raw_ai_payload';
  end if;

  -- Test 4: Client A CANNOT revert or delete Client Confirmed doc
  v_blocked := false;
  begin
    update public.documents set notes = 'tamper' where id = v_doc_id;
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T4a: Client A modified Client Confirmed doc directly'; end if;

  v_blocked := false;
  begin
    delete from public.documents where id = v_doc_id;
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T4b: Client A deleted Client Confirmed doc'; end if;

  -- Test 5: Doc 2 updates existing linked `recorded` tx in place (zero duplicates, stays recorded)
  v_res := public.confirm_client_document_extraction(v_doc_linked_id, 'expense', current_date, 101.70, 'Costco Business', 'Office Supplies', null, null, true);
  if (v_res ->> 'updated_transaction')::boolean is not true then raise exception 'FAIL T5a: Expected updated_transaction=true, got %', v_res; end if;
  select count(*), max(amount) into v_tx_count, v_tx_amount from public.transactions where receipt_document_id = v_doc_linked_id and status = 'recorded';
  if v_tx_count <> 1 or v_tx_amount <> 101.70 then
    raise exception 'FAIL T5b: Expected 1 updated recorded tx at 101.70, got count=% amount=%', v_tx_count, v_tx_amount;
  end if;

  -- Test 6: Doc 3 with existing `verified` tx preserves verified tx untouched (no overwrite, no duplicate)
  v_res := public.confirm_client_document_extraction(v_doc_verified_tx_id, 'expense', current_date, 199.00, 'Bell Edited', 'Internet & Phone', null, null, true);
  select count(*), max(amount), max(status) into v_tx_count, v_tx_amount, v_tx_status from public.transactions where receipt_document_id = v_doc_verified_tx_id;
  if v_tx_count <> 1 or v_tx_amount <> 250.00 or v_tx_status <> 'verified' then
    raise exception 'FAIL T6: Verified transaction was modified or duplicated (count=%, amount=%, status=%)', v_tx_count, v_tx_amount, v_tx_status;
  end if;

  -- Test 7: Partial unique index blocks duplicate receipt_document_id insert directly
  v_blocked := false;
  begin
    insert into public.transactions (client_id, created_by, type, amount, category, merchant, description, transaction_date, status, receipt_document_id)
    values (v_client_a, v_client_a, 'expense', 56.50, 'Office Supplies', 'Staples', 'Dup', current_date, 'recorded', v_doc_id);
  exception when unique_violation then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T7: Unique index did not prevent duplicate receipt_document_id'; end if;

  -- Test 8: Assigned admin CANNOT revert Client Confirmed to Review Required / Uploaded / Failed
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('role','authenticated','sub',v_admin::text)::text, true);
  v_blocked := false;
  begin
    update public.documents set status = 'Review Required' where id = v_doc_id;
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T8a: Assigned admin reverted Client Confirmed doc to Review Required'; end if;

  v_blocked := false;
  begin
    update public.documents set status = 'Uploaded' where id = v_doc_id;
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T8b: Assigned admin reverted Client Confirmed doc to Uploaded'; end if;

  v_blocked := false;
  begin
    update public.documents set status = 'Failed' where id = v_doc_id;
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T8c: Assigned admin reverted Client Confirmed doc to Failed'; end if;

  -- Test 9: Optional CPA verification promotes Client Confirmed -> Confirmed and upgrades SAME tx to verified
  v_res := public.approve_document_extraction(v_doc_id, 'expense', current_date, 56.50, 'Staples', 'Office Supplies', null, null, true);
  if (v_res ->> 'status') <> 'Confirmed' then raise exception 'FAIL T9a: Optional admin approval failed'; end if;
  select count(*) into v_tx_count from public.transactions where receipt_document_id = v_doc_id and status = 'verified';
  if v_tx_count <> 1 then raise exception 'FAIL T9b: Expected 1 verified tx after admin approval, got %', v_tx_count; end if;

  reset role;
  raise notice 'ALL 9 CLIENT CONFIRMATION SECURITY TESTS PASSED — rolling back cleanly.';
end $$;
rollback;
*/
