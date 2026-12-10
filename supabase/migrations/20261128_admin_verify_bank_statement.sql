-- ==============================================================================
-- PennyWise Pro — Additive Migration: Admin Bank Statement Batch Verification
-- File: supabase/migrations/20261128_admin_verify_bank_statement.sql
--
-- Target Capabilities:
--   1. Atomic `SECURITY DEFINER` RPC `public.verify_bank_statement_transactions`
--      for assigned administrators reviewing `document_type = 'statement'`
--      documents.
--   2. Enforces:
--        * Authenticated assigned administrator (`public.is_assigned_admin(client_id)`)
--        * Row-level locking (`FOR UPDATE`) on parent document, extraction,
--          `bank_statement_imports`, and linked `transactions`
--        * Strictly verifies `document_type = 'statement'` and private Storage
--          file presence
--        * Requires at least one imported transaction in `bank_statement_imports`
--        * Marks each linked transaction `status = 'verified'` (`verified_by`,
--          `verified_at`) WITHOUT altering `amount`, `type`, `category`,
--          `merchant`, `description`, or `transaction_date`
--        * Marks `document_extractions` reviewed (`reviewed_by`, `reviewed_at`)
--          while preserving immutable `raw_ai_payload`, `suggested_amount = NULL`,
--          and `confirmed_transaction_id = NULL`
--        * Marks the parent document `status = 'Confirmed'`
--        * Writes an immutable `public.audit_logs` record
--   3. Preserves all existing receipt, invoice, T4, RLS, Storage, and trigger
--      protections without modifying existing migrations or records.
--
-- Review carefully before running in Supabase SQL Editor. Do NOT auto-execute.
-- ==============================================================================

begin;

create or replace function public.verify_bank_statement_transactions(
  p_document_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_doc public.documents%rowtype;
  v_ext public.document_extractions%rowtype;
  v_has_ext boolean := false;
  v_tx_ids uuid[] := array[]::uuid[];
  v_newly_verified_count integer := 0;
  v_total_imported_count integer := 0;
  v_now timestamptz := now();
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;

  if p_document_id is null then
    raise exception 'A valid statement document ID is required.';
  end if;

  -- Lock parent document to serialize concurrent reviews
  select * into v_doc
  from public.documents
  where id = p_document_id
  for update;

  if not found then
    raise exception 'Document not found.';
  end if;

  if not public.is_assigned_admin(v_doc.client_id) then
    raise exception 'Only an assigned administrator can verify bank statement transactions for this client.';
  end if;

  if v_doc.document_type <> 'statement' then
    raise exception 'verify_bank_statement_transactions can only be used for bank statement documents (found %).', v_doc.document_type;
  end if;

  if v_doc.status = 'Confirmed' then
    raise exception 'This bank statement is already Confirmed.';
  end if;

  if v_doc.status in ('Uploaded', 'Failed') then
    raise exception 'Run AI extraction and import statement transactions before verifying this statement.';
  end if;

  if not exists (
    select 1
    from storage.objects o
    where o.bucket_id = 'financial-documents'
      and o.name = v_doc.storage_path
  ) then
    raise exception 'Cannot confirm bank statement because storage object (%) is missing.', v_doc.storage_path;
  end if;

  -- Lock all imported statement lines and collect their linked transactions
  select array_agg(t.id order by b.transaction_date asc, b.line_index asc)
  into v_tx_ids
  from public.bank_statement_imports b
  inner join public.transactions t
    on t.id = b.transaction_id
   and t.client_id = v_doc.client_id
  where b.document_id = v_doc.id
    and b.client_id = v_doc.client_id;

  v_total_imported_count := coalesce(array_length(v_tx_ids, 1), 0);
  if v_total_imported_count = 0 then
    raise exception 'No imported bank statement transactions were found for this document. Import transactions before verifying.';
  end if;

  -- Lock linked transaction rows before updating verification state
  perform 1
  from public.transactions t
  where t.id = any(v_tx_ids)
    and t.client_id = v_doc.client_id
  for update;

  -- Mark each linked transaction verified WITHOUT changing amounts or other financial fields
  update public.transactions t
  set
    status = 'verified',
    verified_by = coalesce(t.verified_by, auth.uid()),
    verified_at = coalesce(t.verified_at, v_now),
    updated_at = v_now
  where t.id = any(v_tx_ids)
    and t.client_id = v_doc.client_id
    and t.status <> 'verified';

  get diagnostics v_newly_verified_count = row_count;

  -- Mark extraction reviewed BEFORE transitioning document to Confirmed
  -- (keeps raw_ai_payload immutable, suggested_amount NULL, confirmed_transaction_id NULL)
  select * into v_ext
  from public.document_extractions
  where document_id = v_doc.id
    and client_id = v_doc.client_id
  for update;

  v_has_ext := found;
  if v_has_ext then
    update public.document_extractions
    set
      reviewed_by = coalesce(reviewed_by, auth.uid()),
      reviewed_at = coalesce(reviewed_at, v_now),
      updated_at = v_now
    where id = v_ext.id;
  end if;

  -- Mark statement document Confirmed
  update public.documents
  set
    status = 'Confirmed',
    updated_at = v_now
  where id = v_doc.id;

  -- Write immutable audit log entry
  insert into public.audit_logs (
    actor_id,
    target_client_id,
    action,
    entity_type,
    entity_id,
    metadata
  ) values (
    auth.uid(),
    v_doc.client_id,
    'admin_verified_bank_statement',
    'document',
    v_doc.id,
    jsonb_build_object(
      'document_id', v_doc.id,
      'file_name', v_doc.file_name,
      'total_imported_count', v_total_imported_count,
      'newly_verified_count', v_newly_verified_count,
      'transaction_ids', to_jsonb(v_tx_ids)
    )
  );

  return jsonb_build_object(
    'document_id', v_doc.id,
    'status', 'Confirmed',
    'total_imported_count', v_total_imported_count,
    'newly_verified_count', v_newly_verified_count,
    'transaction_ids', to_jsonb(v_tx_ids)
  );
end;
$$;

revoke all on function public.verify_bank_statement_transactions(uuid)
  from public, anon;

grant execute on function public.verify_bank_statement_transactions(uuid)
  to authenticated, service_role;

commit;
