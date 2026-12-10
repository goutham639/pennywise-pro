-- ==============================================================================
-- PennyWise Pro — Additive Migration: Secure Document Actions, Controlled
-- Client Editing & Atomic Document Deletion with Recoverable Storage Cleanup
-- File: supabase/migrations/20261121_document_actions_and_deletion.sql
--
-- Target Capabilities:
--   1. Atomic, server-validated client document deletion via
--      `public.delete_client_document(p_document_id, p_linked_tx_action)`:
--        * Allows owning clients to delete non-professionally-verified documents
--          (including `Uploaded`, `Failed`, `Review Required`, and `Client Confirmed`
--          documents with NO CPA verification and NO `verified` linked transactions).
--        * Supports two explicit options for linked `recorded` transactions:
--            - `'unlink_keep'`           : retains the recorded transaction(s) in
--                                          the ledger with `receipt_document_id = NULL`.
--            - `'delete_linked_recorded'`: deletes the linked unverified `recorded`
--                                          transaction(s) together with the document.
--        * Strictly BLOCKS deleting or altering CPA-`Confirmed` documents,
--          CPA-reviewed extractions (`reviewed_at` / `confirmed_transaction_id`),
--          or ANY document linked to a professionally `verified` transaction.
--        * Preserves immutable audit logs (`trg_audit_document_events` logs
--          `document_deleted`, and linked-tx disposition is logged separately
--          without duplicating `document_deleted`).
--        * Enqueues the private Storage path in `public.storage_cleanup_queue`
--          inside the same transaction so the frontend removes the Storage object
--          ONLY AFTER database validation & deletion commit (preventing orphaned
--          document rows and allowing safe recovery if Storage cleanup fails).
--   2. Controlled client record correction for `Client Confirmed` documents via
--      `public.update_client_confirmed_document(...)`:
--        * Allows owning clients to edit confirmed details (including correcting
--          merchant, date, category, line items, taxes, invoice fields, or
--          document_type) WITHOUT reverting status or altering CPA verification.
--        * Strictly BLOCKS CPA-`Confirmed` documents, CPA-reviewed extractions,
--          and CPA-`verified` transactions.
--        * Preserves immutable `raw_ai_payload`, `storage_path`, and audit logs.
--
-- Security & Compatibility:
--   - Additive and idempotent on top of `pennywise_schema_v3.sql`,
--     `20261120_itemized_extractions.sql`, `20261121_client_document_confirmation.sql`,
--     and `20261121_invoice_processing.sql`.
--   - Preserves `public.is_privileged_db_context()`, existing RLS policies,
--     `guard_document_integrity()`, `guard_document_extraction_integrity()`,
--     `guard_transaction_integrity()`, `guard_audit_logs()`, private Storage
--     policies (`is_registered_storage_document` + `is_protected_storage_document`),
--     and existing confirmation/verification RPCs.
--   - Review carefully before running in Supabase SQL Editor. Do NOT auto-execute.
-- ==============================================================================

begin;

-- ==============================================================================
-- 1. Recoverable Storage Cleanup Queue (prevents orphaned private Storage files
--    if a client disconnects after atomic DB deletion commits)
-- ==============================================================================
create table if not exists public.storage_cleanup_queue (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null,
  document_id uuid not null,
  storage_path text not null,
  status text not null default 'pending'
    check (status in ('pending', 'completed', 'failed')),
  error_message text,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create index if not exists idx_storage_cleanup_queue_status
  on public.storage_cleanup_queue (status, created_at);

create index if not exists idx_storage_cleanup_queue_client
  on public.storage_cleanup_queue (client_id, created_at desc);

alter table public.storage_cleanup_queue enable row level security;

revoke all on table public.storage_cleanup_queue from public, anon;
grant select on table public.storage_cleanup_queue to authenticated;
grant all on table public.storage_cleanup_queue to service_role;

drop policy if exists "Clients and assigned admins can view storage cleanup queue" on public.storage_cleanup_queue;
create policy "Clients and assigned admins can view storage cleanup queue"
  on public.storage_cleanup_queue for select to authenticated
  using (
    auth.uid() = client_id
    or public.is_assigned_admin(client_id)
  );

-- ==============================================================================
-- 2. Controlled Atomic Client Document Deletion RPC (`SECURITY DEFINER`)
--    - Enforces ownership (`auth.uid() = documents.client_id`).
--    - Blocks CPA-verified documents (`status = 'Confirmed'`), in-flight
--      extractions (`status = 'Processing'`), CPA-reviewed extractions, and any
--      document linked to a professionally `verified` transaction.
--    - Handles linked `recorded` transactions atomically (`unlink_keep` or
--      `delete_linked_recorded`).
--    - Preserves immutable audit logs without duplicating `document_deleted`.
--    - Enqueues `storage_path` for post-commit Storage removal so files are
--      NEVER deleted from Storage before database validation succeeds.
-- ==============================================================================
create or replace function public.delete_client_document(
  p_document_id uuid,
  p_linked_tx_action text default 'unlink_keep'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_doc public.documents%rowtype;
  v_has_reviewed_ext boolean := false;
  v_has_verified_tx boolean := false;
  v_recorded_tx_ids uuid[] := array[]::uuid[];
  v_recorded_tx_count integer := 0;
  v_cleanup_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;

  if p_linked_tx_action not in ('unlink_keep', 'delete_linked_recorded') then
    raise exception 'Invalid linked transaction action (%). Use unlink_keep or delete_linked_recorded.', p_linked_tx_action;
  end if;

  -- Lock document row to serialize concurrent delete/edit/verification operations
  select * into v_doc
  from public.documents
  where id = p_document_id
  for update;

  if not found then
    raise exception 'Document not found.';
  end if;

  if v_doc.client_id <> auth.uid() then
    raise exception 'You are not authorized to delete this document.';
  end if;

  if v_doc.status = 'Confirmed' then
    raise exception 'Professionally verified (Confirmed) documents cannot be deleted by clients.';
  end if;

  if v_doc.status = 'Processing' then
    raise exception 'This document is currently being processed by AI extraction. Wait for processing to finish before deleting.';
  end if;

  -- Lock all extraction records for this document and block if CPA-reviewed
  perform 1
  from public.document_extractions e
  where e.document_id = v_doc.id
  for update;

  select exists (
    select 1
    from public.document_extractions e
    where e.document_id = v_doc.id
      and (e.reviewed_at is not null or e.confirmed_transaction_id is not null)
  ) into v_has_reviewed_ext;

  if v_has_reviewed_ext then
    raise exception 'Documents linked to CPA-reviewed extractions cannot be deleted by clients.';
  end if;

  -- Lock all linked transactions and strictly block if ANY is professionally verified
  perform 1
  from public.transactions t
  where t.receipt_document_id = v_doc.id
  for update;

  select exists (
    select 1
    from public.transactions t
    where t.receipt_document_id = v_doc.id
      and t.status = 'verified'
  ) into v_has_verified_tx;

  if v_has_verified_tx then
    raise exception 'This document is linked to a professionally verified transaction and cannot be deleted or unlinked by clients.';
  end if;

  -- Capture linked unverified `recorded` transactions for audit & disposition
  select
    coalesce(array_agg(t.id order by t.created_at asc), array[]::uuid[]),
    count(*)
  into v_recorded_tx_ids, v_recorded_tx_count
  from public.transactions t
  where t.receipt_document_id = v_doc.id
    and t.client_id = v_doc.client_id
    and t.status = 'recorded';

  if v_recorded_tx_count > 0 then
    if p_linked_tx_action = 'delete_linked_recorded' then
      delete from public.transactions
      where id = any(v_recorded_tx_ids)
        and client_id = v_doc.client_id
        and status = 'recorded';
    else
      update public.transactions
      set
        receipt_document_id = null,
        updated_at = now()
      where id = any(v_recorded_tx_ids)
        and client_id = v_doc.client_id
        and status = 'recorded';
    end if;

    -- Log linked transaction disposition separately so `trg_audit_document_events`
    -- logs the single `document_deleted` event without duplicate audit entries.
    insert into public.audit_logs (
      actor_id, target_client_id, action, entity_type, entity_id, metadata
    ) values (
      auth.uid(),
      v_doc.client_id,
      'document_linked_transactions_disposed',
      'document',
      v_doc.id,
      jsonb_build_object(
        'file_name', v_doc.file_name,
        'document_type', v_doc.document_type,
        'previous_status', v_doc.status,
        'linked_tx_action', p_linked_tx_action,
        'affected_transaction_ids', v_recorded_tx_ids,
        'affected_transaction_count', v_recorded_tx_count
      )
    );
  end if;

  -- Enqueue private Storage path for post-commit removal (prevents orphaned rows
  -- and tracks any transient Storage deletion failure for safe recovery)
  insert into public.storage_cleanup_queue (client_id, document_id, storage_path, status)
  values (v_doc.client_id, v_doc.id, v_doc.storage_path, 'pending')
  returning id into v_cleanup_id;

  -- Remove extraction records and document metadata atomically.
  -- `trg_audit_document_events` automatically writes the immutable `document_deleted`
  -- audit log entry on DELETE of `public.documents`.
  delete from public.document_extractions
  where document_id = v_doc.id
    and client_id = v_doc.client_id;

  delete from public.documents
  where id = v_doc.id
    and client_id = v_doc.client_id;

  return jsonb_build_object(
    'deleted', true,
    'document_id', v_doc.id,
    'file_name', v_doc.file_name,
    'storage_path', v_doc.storage_path,
    'cleanup_id', v_cleanup_id,
    'linked_tx_action', p_linked_tx_action,
    'affected_transaction_count', v_recorded_tx_count
  );
end;
$$;

revoke all on function public.delete_client_document(uuid, text) from public, anon;
grant execute on function public.delete_client_document(uuid, text) to authenticated, service_role;

-- ==============================================================================
-- 3. Post-Commit Storage Cleanup Finalizer RPC (`SECURITY DEFINER`)
--    Called by the owning client after `supabase.storage.remove([storage_path])`
--    completes (or reports a transient Storage error for later recovery).
-- ==============================================================================
create or replace function public.mark_storage_cleanup_completed(
  p_cleanup_id uuid,
  p_error_message text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row public.storage_cleanup_queue%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;

  select * into v_row
  from public.storage_cleanup_queue
  where id = p_cleanup_id
  for update;

  if not found then
    raise exception 'Storage cleanup record not found.';
  end if;

  if v_row.client_id <> auth.uid() then
    raise exception 'You are not authorized to update this storage cleanup record.';
  end if;

  if nullif(trim(coalesce(p_error_message, '')), '') is null then
    update public.storage_cleanup_queue
    set
      status = 'completed',
      error_message = null,
      completed_at = now()
    where id = v_row.id;

    return jsonb_build_object('cleanup_id', v_row.id, 'status', 'completed');
  else
    update public.storage_cleanup_queue
    set
      status = 'failed',
      error_message = left(trim(p_error_message), 500)
    where id = v_row.id;

    return jsonb_build_object('cleanup_id', v_row.id, 'status', 'failed');
  end if;
end;
$$;

revoke all on function public.mark_storage_cleanup_completed(uuid, text) from public, anon;
grant execute on function public.mark_storage_cleanup_completed(uuid, text) to authenticated, service_role;

-- ==============================================================================
-- 4. Controlled Edit Details / Correct Record RPC for Client Confirmed Documents
--    (`SECURITY DEFINER`)
--    - Owning client ONLY (`auth.uid() = documents.client_id`).
--    - Allowed ONLY when `documents.status = 'Client Confirmed'` (strictly blocks
--      CPA-`Confirmed` documents, CPA-reviewed extractions, and `verified` txs).
--    - Never reverts `documents.status` and never escalates to `'Confirmed'`.
--    - Preserves immutable `raw_ai_payload`, `storage_path`, and CPA fields.
--    - Keeps any existing linked `recorded` transaction synchronized cleanly per
--      `p_linked_tx_action` (`'sync_update'`, `'unlink_keep'`, or
--      `'remove_recorded_unpaid'` when corrected to an unpaid invoice).
--    - Records an immutable `document_details_corrected` entry in `audit_logs`.
-- ==============================================================================
create or replace function public.update_client_confirmed_document(
  p_document_id uuid,
  p_document_type text,
  p_type text,
  p_date date,
  p_amount numeric(12, 2),
  p_merchant text,
  p_category text,
  p_income numeric(12, 2) default null,
  p_tax_deducted numeric(12, 2) default null,
  p_subtotal numeric(12, 2) default null,
  p_tax_amount numeric(12, 2) default null,
  p_tax_breakdown jsonb default null,
  p_currency text default null,
  p_line_items jsonb default null,
  p_invoice_number text default null,
  p_customer_name text default null,
  p_issue_date date default null,
  p_due_date date default null,
  p_payment_status text default null,
  p_amount_paid numeric(12, 2) default null,
  p_balance_due numeric(12, 2) default null,
  p_linked_tx_action text default 'sync_update'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_doc public.documents%rowtype;
  v_ext public.document_extractions%rowtype;
  v_linked_tx public.transactions%rowtype;
  v_has_linked_tx boolean := false;
  v_effective_doc_type text;
  v_payment_status text := null;
  v_amount_paid numeric(12, 2) := null;
  v_balance_due numeric(12, 2) := null;
  v_effective_date date;
  v_has_itemized_cols boolean := false;
  v_has_invoice_cols boolean := false;
  v_item_count integer := 0;
  v_tx_description text;
  v_tx_result text := 'none';
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;

  if p_document_type not in ('receipt', 'invoice', 't4', 'statement', 'other') then
    raise exception 'Invalid document type (%).', p_document_type;
  end if;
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
    raise exception 'Merchant, vendor, or employer name is required.';
  end if;
  if char_length(trim(coalesce(p_category, ''))) = 0 then
    raise exception 'Category is required.';
  end if;
  if p_linked_tx_action not in ('sync_update', 'unlink_keep', 'remove_recorded_unpaid') then
    raise exception 'Invalid linked transaction action (%).', p_linked_tx_action;
  end if;

  if (p_income is not null and p_income < 0)
     or (p_tax_deducted is not null and p_tax_deducted < 0)
     or (p_subtotal is not null and p_subtotal < 0)
     or (p_tax_amount is not null and p_tax_amount < 0)
     or (p_amount_paid is not null and p_amount_paid < 0)
     or (p_balance_due is not null and p_balance_due < 0) then
    raise exception 'Monetary values cannot be negative.';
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

  if p_payment_status is not null
     and trim(p_payment_status) <> ''
     and trim(p_payment_status) not in ('unpaid', 'partially_paid', 'paid', 'unknown') then
    raise exception 'Invalid invoice payment status (%).', p_payment_status;
  end if;

  -- Lock document row
  select * into v_doc from public.documents where id = p_document_id for update;
  if not found then
    raise exception 'Document not found.';
  end if;

  if v_doc.client_id <> auth.uid() then
    raise exception 'You are not authorized to edit this document.';
  end if;

  if v_doc.status = 'Confirmed' then
    raise exception 'CPA-verified (Confirmed) documents are locked and cannot be edited by clients.';
  end if;

  if v_doc.status <> 'Client Confirmed' then
    raise exception 'Use the extraction review form before confirming this document (current status: %).', v_doc.status;
  end if;

  -- Lock extraction row & block any CPA-reviewed extraction
  select * into v_ext
  from public.document_extractions
  where document_id = v_doc.id and client_id = v_doc.client_id
  for update;

  if not found then
    raise exception 'No extraction record exists for this document.';
  end if;

  if v_ext.reviewed_at is not null or v_ext.confirmed_transaction_id is not null then
    raise exception 'This extraction has been reviewed by a CPA and is locked.';
  end if;

  -- Lock any linked transaction & strictly block modifying CPA-verified transactions
  select * into v_linked_tx
  from public.transactions t
  where t.receipt_document_id = v_doc.id
    and t.client_id = v_doc.client_id
  order by (t.status = 'verified') desc, t.created_at asc
  limit 1
  for update;
  v_has_linked_tx := found;

  if v_has_linked_tx and v_linked_tx.status = 'verified' then
    raise exception 'This document is linked to a CPA-verified transaction and cannot be edited by clients.';
  end if;

  v_effective_doc_type := p_document_type;
  v_effective_date := case
    when v_effective_doc_type = 'invoice' then coalesce(p_issue_date, p_date)
    else p_date
  end;

  if v_effective_doc_type = 'invoice' then
    v_payment_status := coalesce(nullif(trim(p_payment_status), ''), 'unknown');
    if v_payment_status = 'paid' then
      v_amount_paid := coalesce(p_amount_paid, p_amount);
      v_balance_due := coalesce(p_balance_due, 0);
    elsif v_payment_status = 'unpaid' then
      v_amount_paid := 0;
      v_balance_due := coalesce(p_balance_due, p_amount);
    elsif v_payment_status = 'partially_paid' then
      v_amount_paid := coalesce(p_amount_paid, 0);
      if v_amount_paid > p_amount then
        raise exception 'Amount paid cannot exceed the invoice total.';
      end if;
      v_balance_due := coalesce(p_balance_due, greatest(p_amount - v_amount_paid, 0));
    else
      v_amount_paid := p_amount_paid;
      v_balance_due := coalesce(p_balance_due, p_amount);
    end if;
  end if;

  if p_linked_tx_action = 'remove_recorded_unpaid'
     and not (v_effective_doc_type = 'invoice' and v_payment_status = 'unpaid') then
    raise exception 'Removing a linked recorded transaction during correction is only permitted when correcting a document to an unpaid invoice.';
  end if;

  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'document_extractions' and column_name = 'line_items'
  ) into v_has_itemized_cols;

  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'document_extractions' and column_name = 'payment_status'
  ) into v_has_invoice_cols;

  -- Update extraction details while preserving immutable raw_ai_payload & keeping CPA fields NULL
  update public.document_extractions
  set
    suggested_transaction_type = p_type,
    suggested_date = v_effective_date,
    suggested_amount = p_amount,
    suggested_merchant = trim(p_merchant),
    suggested_category = trim(p_category),
    suggested_income = p_income,
    suggested_tax_deducted = p_tax_deducted,
    updated_at = now()
  where id = v_ext.id
    and reviewed_at is null
    and confirmed_transaction_id is null;

  if v_has_itemized_cols then
    execute $q$
      update public.document_extractions
      set
        suggested_subtotal = coalesce($1, suggested_subtotal),
        suggested_tax_amount = coalesce($2, suggested_tax_amount),
        suggested_tax_breakdown = coalesce($3, suggested_tax_breakdown),
        suggested_currency = coalesce($4, suggested_currency),
        line_items = coalesce($5, line_items),
        updated_at = now()
      where id = $6
        and reviewed_at is null
        and confirmed_transaction_id is null
      returning coalesce(jsonb_array_length(line_items), 0)
    $q$
    into v_item_count
    using p_subtotal, p_tax_amount, p_tax_breakdown, p_currency, p_line_items, v_ext.id;
  elsif p_line_items is not null then
    v_item_count := jsonb_array_length(p_line_items);
  end if;

  if v_has_invoice_cols then
    if v_effective_doc_type = 'invoice' then
      execute $q$
        update public.document_extractions
        set
          invoice_number = nullif(trim($1), ''),
          customer_name = nullif(trim($2), ''),
          issue_date = $3,
          due_date = $4,
          payment_status = $5,
          amount_paid = $6,
          balance_due = $7,
          payment_recorded_at = case when $5 = 'unpaid' then null else payment_recorded_at end,
          updated_at = now()
        where id = $8
          and reviewed_at is null
          and confirmed_transaction_id is null
      $q$
      using
        p_invoice_number, p_customer_name, v_effective_date, p_due_date,
        v_payment_status, v_amount_paid, v_balance_due, v_ext.id;
    else
      execute $q$
        update public.document_extractions
        set
          invoice_number = null,
          customer_name = null,
          issue_date = null,
          due_date = null,
          payment_status = null,
          amount_paid = null,
          balance_due = null,
          payment_recorded_at = null,
          updated_at = now()
        where id = $1
          and reviewed_at is null
          and confirmed_transaction_id is null
      $q$
      using v_ext.id;
    end if;
  end if;

  -- Update `document_type` while keeping `status = 'Client Confirmed'` unchanged
  update public.documents
  set
    document_type = v_effective_doc_type,
    updated_at = now()
  where id = v_doc.id;

  -- Handle existing linked `recorded` transaction safely (never modifies `verified` tx,
  -- never creates duplicate transactions, never auto-creates tx for unpaid invoices)
  if v_has_linked_tx then
    if p_linked_tx_action = 'remove_recorded_unpaid' then
      delete from public.transactions
      where id = v_linked_tx.id
        and client_id = v_doc.client_id
        and status = 'recorded';
      v_tx_result := 'removed_recorded_transaction';
    elsif p_linked_tx_action = 'unlink_keep' then
      update public.transactions
      set
        receipt_document_id = null,
        updated_at = now()
      where id = v_linked_tx.id
        and client_id = v_doc.client_id
        and status = 'recorded';
      v_tx_result := 'unlinked_kept_transaction';
    else
      if v_effective_doc_type = 'invoice' then
        v_tx_description := case
          when nullif(trim(p_invoice_number), '') is not null then
            'Invoice #' || trim(p_invoice_number) || ' payment (' || v_doc.file_name || ')'
          else
            'Invoice payment (' || v_doc.file_name || ')'
        end;
      else
        v_tx_description := case
          when v_item_count > 0 then 'Confirmed from ' || v_doc.file_name || ' (' || v_item_count || ' line items)'
          else 'Confirmed from ' || v_doc.file_name
        end;
      end if;

      update public.transactions
      set
        type = p_type,
        amount = case
          when v_effective_doc_type = 'invoice' and v_payment_status = 'partially_paid' and coalesce(v_amount_paid, 0) > 0
            then v_amount_paid
          else p_amount
        end,
        category = trim(p_category),
        merchant = trim(p_merchant),
        description = v_tx_description,
        transaction_date = v_effective_date,
        updated_at = now()
      where id = v_linked_tx.id
        and client_id = v_doc.client_id
        and status = 'recorded';
      v_tx_result := 'updated_recorded_transaction';
    end if;
  end if;

  insert into public.audit_logs (
    actor_id, target_client_id, action, entity_type, entity_id, metadata
  ) values (
    auth.uid(),
    v_doc.client_id,
    'document_details_corrected',
    'document',
    v_doc.id,
    jsonb_build_object(
      'file_name', v_doc.file_name,
      'previous_document_type', v_doc.document_type,
      'new_document_type', v_effective_doc_type,
      'previous_amount', v_ext.suggested_amount,
      'new_amount', p_amount,
      'payment_status', v_payment_status,
      'linked_transaction_result', v_tx_result
    )
  );

  return jsonb_build_object(
    'document_id', v_doc.id,
    'document_type', v_effective_doc_type,
    'status', v_doc.status,
    'payment_status', v_payment_status,
    'linked_transaction_result', v_tx_result
  );
end;
$$;

revoke all on function public.update_client_confirmed_document(
  uuid, text, text, date, numeric, text, text, numeric, numeric,
  numeric, numeric, jsonb, text, jsonb,
  text, text, date, date, text, numeric, numeric, text
) from public, anon;

grant execute on function public.update_client_confirmed_document(
  uuid, text, text, date, numeric, text, text, numeric, numeric,
  numeric, numeric, jsonb, text, jsonb,
  text, text, date, date, text, numeric, numeric, text
) to authenticated, service_role;

commit;

-- ==============================================================================
-- VERIFICATION & NEGATIVE SECURITY TESTS (DOCUMENT ACTIONS, EDIT & DELETION)
-- Run manually in Supabase SQL Editor inside a rollback block (commits nothing).
-- ==============================================================================
/*
begin;
do $$
declare
  v_client_a uuid := gen_random_uuid();
  v_client_b uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();
  v_doc_unlink uuid;
  v_doc_del_both uuid;
  v_doc_cpa_verified uuid;
  v_doc_verified_tx uuid;
  v_doc_edit uuid;
  v_tx_unlink uuid;
  v_tx_del_both uuid;
  v_res jsonb;
  v_blocked boolean;
  v_cnt integer;
  v_cleanup_id uuid;
begin
  insert into auth.users (id, email, raw_user_meta_data, aud, role) values
    (v_client_a, 'client_act_a@test.ca', '{"full_name":"Client A"}', 'authenticated', 'authenticated'),
    (v_client_b, 'client_act_b@test.ca', '{"full_name":"Client B"}', 'authenticated', 'authenticated'),
    (v_admin, 'admin_act@test.ca', '{"full_name":"CPA Admin"}', 'authenticated', 'authenticated');
  update public.profiles set role = 'admin' where id = v_admin;
  insert into public.client_admin_assignments (client_id, admin_id, active) values (v_client_a, v_admin, true);

  insert into storage.objects (bucket_id, name, owner) values
    ('financial-documents', v_client_a::text || '/del_unlink.pdf', v_client_a),
    ('financial-documents', v_client_a::text || '/del_both.pdf', v_client_a),
    ('financial-documents', v_client_a::text || '/cpa_confirmed.pdf', v_client_a),
    ('financial-documents', v_client_a::text || '/verified_tx_doc.pdf', v_client_a),
    ('financial-documents', v_client_a::text || '/edit_doc.pdf', v_client_a);

  -- Doc 1: Client Confirmed receipt (delete doc, retain tx)
  insert into public.documents (client_id, uploaded_by, file_name, storage_path, mime_type, file_size_bytes, document_type, status)
  values (v_client_a, v_client_a, 'del_unlink.pdf', v_client_a::text || '/del_unlink.pdf', 'application/pdf', 1024, 'receipt', 'Client Confirmed')
  returning id into v_doc_unlink;
  insert into public.document_extractions (document_id, client_id, suggested_transaction_type, suggested_date, suggested_amount, suggested_merchant, suggested_category)
  values (v_doc_unlink, v_client_a, 'expense', current_date, 42.00, 'Staples', 'Office Supplies');
  insert into public.transactions (client_id, created_by, type, amount, category, merchant, description, transaction_date, status, receipt_document_id)
  values (v_client_a, v_client_a, 'expense', 42.00, 'Office Supplies', 'Staples', 'Confirmed receipt', current_date, 'recorded', v_doc_unlink)
  returning id into v_tx_unlink;

  -- Doc 2: Client Confirmed receipt (delete both doc and linked recorded tx)
  insert into public.documents (client_id, uploaded_by, file_name, storage_path, mime_type, file_size_bytes, document_type, status)
  values (v_client_a, v_client_a, 'del_both.pdf', v_client_a::text || '/del_both.pdf', 'application/pdf', 1024, 'receipt', 'Client Confirmed')
  returning id into v_doc_del_both;
  insert into public.document_extractions (document_id, client_id, suggested_transaction_type, suggested_date, suggested_amount, suggested_merchant, suggested_category)
  values (v_doc_del_both, v_client_a, 'expense', current_date, 88.00, 'Best Buy', 'Equipment & Hardware');
  insert into public.transactions (client_id, created_by, type, amount, category, merchant, description, transaction_date, status, receipt_document_id)
  values (v_client_a, v_client_a, 'expense', 88.00, 'Equipment & Hardware', 'Best Buy', 'Confirmed receipt', current_date, 'recorded', v_doc_del_both)
  returning id into v_tx_del_both;

  -- Doc 3: CPA Confirmed document (MUST block delete & edit)
  insert into public.documents (client_id, uploaded_by, file_name, storage_path, mime_type, file_size_bytes, document_type, status)
  values (v_client_a, v_client_a, 'cpa_confirmed.pdf', v_client_a::text || '/cpa_confirmed.pdf', 'application/pdf', 1024, 'receipt', 'Confirmed')
  returning id into v_doc_cpa_verified;
  insert into public.document_extractions (document_id, client_id, suggested_transaction_type, suggested_date, suggested_amount, suggested_merchant, suggested_category, reviewed_by, reviewed_at)
  values (v_doc_cpa_verified, v_client_a, 'expense', current_date, 120.00, 'Bell', 'Home Office & Utilities', v_admin, now());

  -- Doc 4: Client Confirmed doc with a professionally `verified` tx (MUST block delete & edit)
  insert into public.documents (client_id, uploaded_by, file_name, storage_path, mime_type, file_size_bytes, document_type, status)
  values (v_client_a, v_client_a, 'verified_tx_doc.pdf', v_client_a::text || '/verified_tx_doc.pdf', 'application/pdf', 1024, 'receipt', 'Client Confirmed')
  returning id into v_doc_verified_tx;
  insert into public.document_extractions (document_id, client_id, suggested_transaction_type, suggested_date, suggested_amount, suggested_merchant, suggested_category)
  values (v_doc_verified_tx, v_client_a, 'expense', current_date, 250.00, 'Rogers', 'Home Office & Utilities');
  insert into public.transactions (client_id, created_by, type, amount, category, merchant, description, transaction_date, status, receipt_document_id, verified_by, verified_at)
  values (v_client_a, v_admin, 'expense', 250.00, 'Home Office & Utilities', 'Rogers', 'CPA Verified', current_date, 'verified', v_doc_verified_tx, v_admin, now());

  -- Doc 5: Client Confirmed receipt for controlled Edit Details
  insert into public.documents (client_id, uploaded_by, file_name, storage_path, mime_type, file_size_bytes, document_type, status)
  values (v_client_a, v_client_a, 'edit_doc.pdf', v_client_a::text || '/edit_doc.pdf', 'application/pdf', 1024, 'receipt', 'Client Confirmed')
  returning id into v_doc_edit;
  insert into public.document_extractions (document_id, client_id, suggested_transaction_type, suggested_date, suggested_amount, suggested_merchant, suggested_category, raw_ai_payload)
  values (v_doc_edit, v_client_a, 'expense', current_date, 50.00, 'Original Vendor', 'Office Supplies', '{"immutable":true}'::jsonb);
  insert into public.transactions (client_id, created_by, type, amount, category, merchant, description, transaction_date, status, receipt_document_id)
  values (v_client_a, v_client_a, 'expense', 50.00, 'Office Supplies', 'Original Vendor', 'Initial', current_date, 'recorded', v_doc_edit);

  set local role authenticated;
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', v_client_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('role','authenticated','sub',v_client_a::text)::text, true);

  -- T1: Delete doc + unlink/keep recorded transaction (preserves tx & audit logs, queues storage cleanup)
  v_res := public.delete_client_document(v_doc_unlink, 'unlink_keep');
  v_cleanup_id := (v_res ->> 'cleanup_id')::uuid;
  if exists (select 1 from public.documents where id = v_doc_unlink) then raise exception 'FAIL T1a: Doc still exists'; end if;
  if not exists (select 1 from public.transactions where id = v_tx_unlink and receipt_document_id is null and status = 'recorded') then
    raise exception 'FAIL T1b: Retained transaction was not unlinked properly';
  end if;
  if not exists (select 1 from public.audit_logs where entity_id = v_doc_unlink and action = 'document_deleted') then
    raise exception 'FAIL T1c: document_deleted audit log missing';
  end if;
  perform public.mark_storage_cleanup_completed(v_cleanup_id, null);
  if not exists (select 1 from public.storage_cleanup_queue where id = v_cleanup_id and status = 'completed') then
    raise exception 'FAIL T1d: Storage cleanup completion failed';
  end if;

  -- T2: Delete both doc and linked recorded transaction
  v_res := public.delete_client_document(v_doc_del_both, 'delete_linked_recorded');
  if exists (select 1 from public.documents where id = v_doc_del_both)
     or exists (select 1 from public.transactions where id = v_tx_del_both) then
    raise exception 'FAIL T2: Doc or linked recorded tx was not deleted';
  end if;

  -- T3: CPA-Confirmed doc CANNOT be deleted
  v_blocked := false;
  begin
    perform public.delete_client_document(v_doc_cpa_verified, 'unlink_keep');
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T3: CPA-Confirmed doc was deleted'; end if;

  -- T4: Doc linked to professionally verified tx CANNOT be deleted (either option)
  v_blocked := false;
  begin
    perform public.delete_client_document(v_doc_verified_tx, 'delete_linked_recorded');
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T4a: Verified tx doc was deleted (delete_linked_recorded)'; end if;

  v_blocked := false;
  begin
    perform public.delete_client_document(v_doc_verified_tx, 'unlink_keep');
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T4b: Verified tx doc was deleted (unlink_keep)'; end if;

  -- T5: Controlled Edit Details updates Client Confirmed doc & syncs recorded tx without altering raw_ai_payload or status
  v_res := public.update_client_confirmed_document(
    v_doc_edit, 'receipt', 'expense', current_date, 55.25, 'Corrected Vendor', 'Software & Subscriptions',
    null, null, 48.89, 6.36, '[]'::jsonb, 'CAD', '[]'::jsonb,
    null, null, null, null, null, null, null, 'sync_update'
  );
  select count(*) into v_cnt from public.transactions where receipt_document_id = v_doc_edit and amount = 55.25 and status = 'recorded' and verified_by is null;
  if v_cnt <> 1 then raise exception 'FAIL T5a: Recorded tx did not sync cleanly'; end if;
  if exists (select 1 from public.document_extractions where document_id = v_doc_edit and (raw_ai_payload <> '{"immutable":true}'::jsonb or reviewed_at is not null)) then
    raise exception 'FAIL T5b: Edit mutated raw_ai_payload or CPA fields';
  end if;

  -- T6: Controlled Edit Details BLOCKS CPA-Confirmed doc & verified-tx doc
  v_blocked := false;
  begin
    perform public.update_client_confirmed_document(
      v_doc_cpa_verified, 'receipt', 'expense', current_date, 10.00, 'Tamper', 'Office Supplies'
    );
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T6a: Client edited CPA-Confirmed doc'; end if;

  v_blocked := false;
  begin
    perform public.update_client_confirmed_document(
      v_doc_verified_tx, 'receipt', 'expense', current_date, 10.00, 'Tamper', 'Office Supplies'
    );
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T6b: Client edited verified-tx doc'; end if;

  -- T7: Client B CANNOT delete or edit Client A's document
  perform set_config('request.jwt.claim.sub', v_client_b::text, true);
  perform set_config('request.jwt.claims', json_build_object('role','authenticated','sub',v_client_b::text)::text, true);
  v_blocked := false;
  begin
    perform public.delete_client_document(v_doc_edit, 'unlink_keep');
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T7a: Client B deleted Client A doc'; end if;

  v_blocked := false;
  begin
    perform public.update_client_confirmed_document(
      v_doc_edit, 'receipt', 'expense', current_date, 10.00, 'Hijack', 'Office Supplies'
    );
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T7b: Client B edited Client A doc'; end if;

  reset role;
  raise notice 'ALL 7 DOCUMENT ACTIONS, EDIT & DELETION SECURITY TESTS PASSED — rolling back cleanly.';
end $$;
rollback;
*/
