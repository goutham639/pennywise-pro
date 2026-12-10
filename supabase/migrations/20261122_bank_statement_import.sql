-- ==============================================================================
-- PennyWise Pro — Additive Migration: Safe Bank Statement Multi-Transaction Import
-- File: supabase/migrations/20261122_bank_statement_import.sql
--
-- Target Capabilities:
--   1. Dedicated `public.bank_statement_imports` table linking each imported
--      bank statement line item 1-to-1 to its created `'recorded'` ledger
--      transaction in `public.transactions`, with per-document line-fingerprint
--      uniqueness and batch idempotency support.
--   2. Additive nullable `statement_import_id` column on `public.transactions`
--      with unique partial index `uq_transactions_statement_import_id`.
--   3. Preserves strictly at most ONE transaction per receipt document
--      (`uq_transactions_receipt_document_id` scoped to non-invoice-payment,
--      non-statement-import rows) without modifying any existing rows or
--      existing invoice confirmation / payment RPCs.
--   4. Atomic `SECURITY DEFINER` RPC `public.import_bank_statement_transactions`
--      enforcing:
--        * Authenticated client ownership (`auth.uid() = documents.client_id`)
--        * Row-level locking (`FOR UPDATE`) against concurrent duplicate imports
--        * Protection of CPA-`Confirmed` documents, CPA-reviewed extractions,
--          and CPA-`verified` transactions
--        * Server-side rejection of opening/closing balance summary rows
--        * Per-batch idempotency replay and per-line duplicate prevention
--        * All-or-nothing transactional atomicity (zero partial saves)
--        * Immutable `audit_logs` trail
--        * Keeps `document_extractions.suggested_amount = NULL` so closing
--          balances are never treated as a transaction amount.
--   5. Preserves `public.is_privileged_db_context()`, RLS policies, private
--      Storage protections, immutable `raw_ai_payload`, and all existing
--      receipt, invoice, and administrator verification workflows.
--
-- Review carefully before running in Supabase SQL Editor. Do NOT auto-execute.
-- ==============================================================================

begin;

-- ==============================================================================
-- 1. Dedicated `public.bank_statement_imports` Table
-- ==============================================================================
create table if not exists public.bank_statement_imports (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  client_id uuid not null references public.profiles(id) on delete cascade,
  transaction_id uuid not null unique references public.transactions(id) on delete cascade,
  import_batch_key text not null check (char_length(trim(import_batch_key)) between 8 and 160),
  line_index integer not null check (line_index >= 0),
  line_fingerprint text not null check (char_length(trim(line_fingerprint)) between 8 and 200),
  transaction_date date not null,
  description text not null check (char_length(trim(description)) > 0),
  direction text not null check (direction in ('credit', 'debit')),
  transaction_type text not null check (transaction_type in ('income', 'expense')),
  amount numeric(12, 2) not null check (amount > 0),
  category text not null check (char_length(trim(category)) > 0),
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint uq_bank_statement_imports_doc_fingerprint unique (document_id, line_fingerprint)
);

create index if not exists idx_bank_statement_imports_doc_date
  on public.bank_statement_imports (document_id, transaction_date asc, line_index asc);

create index if not exists idx_bank_statement_imports_client_date
  on public.bank_statement_imports (client_id, transaction_date desc);

create index if not exists idx_bank_statement_imports_doc_batch
  on public.bank_statement_imports (document_id, import_batch_key);

alter table public.bank_statement_imports enable row level security;

revoke all on table public.bank_statement_imports from public, anon, authenticated;
grant select on table public.bank_statement_imports to authenticated;
grant all on table public.bank_statement_imports to service_role;

drop policy if exists "Clients and assigned admins can view bank statement imports" on public.bank_statement_imports;
create policy "Clients and assigned admins can view bank statement imports"
  on public.bank_statement_imports for select to authenticated
  using (
    auth.uid() = client_id
    or public.is_assigned_admin(client_id)
  );

-- ==============================================================================
-- 2. Additive `statement_import_id` Link on `public.transactions` &
--    Safe Scope Refinement of `uq_transactions_receipt_document_id`
--    - Adds nullable `statement_import_id` (existing rows stay NULL, untouched).
--    - Preserves single-transaction receipt constraint and multi-payment
--      invoice constraint (compatible whether or not `invoice_payment_id` exists).
--    - Never alters or unlinks existing rows; aborts cleanly if pre-existing
--      duplicate receipt rows exist.
-- ==============================================================================
alter table public.transactions
  add column if not exists statement_import_id uuid
  references public.bank_statement_imports(id) on delete set null;

create unique index if not exists uq_transactions_statement_import_id
  on public.transactions (statement_import_id)
  where statement_import_id is not null;

do $$
declare
  v_existing_def text;
  v_has_invoice_payment_col boolean := false;
  v_dup_doc_count integer := 0;
  v_dup_summary text := '';
begin
  select exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'transactions'
      and column_name = 'invoice_payment_id'
  ) into v_has_invoice_payment_col;

  select indexdef into v_existing_def
  from pg_indexes
  where schemaname = 'public'
    and tablename = 'transactions'
    and indexname = 'uq_transactions_receipt_document_id';

  if v_existing_def is null
     or v_existing_def not ilike '%statement_import_id is null%' then
    if v_has_invoice_payment_col then
      execute $chk$
        with dups as (
          select receipt_document_id, count(*) as tx_count
          from public.transactions
          where receipt_document_id is not null
            and invoice_payment_id is null
            and statement_import_id is null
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
      $chk$
      into v_dup_doc_count, v_dup_summary;
    else
      with dups as (
        select receipt_document_id, count(*) as tx_count
        from public.transactions
        where receipt_document_id is not null
          and statement_import_id is null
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
    end if;

    if v_dup_doc_count > 0 then
      raise exception
        'Migration aborted: found % receipt_document_id value(s) with duplicate receipt rows in public.transactions [up to 10 shown: %]. Resolve duplicates manually without modifying verified records, then re-run.',
        v_dup_doc_count,
        v_dup_summary;
    end if;

    drop index if exists public.uq_transactions_receipt_document_id;
    if v_has_invoice_payment_col then
      execute 'create unique index uq_transactions_receipt_document_id on public.transactions (receipt_document_id) where receipt_document_id is not null and invoice_payment_id is null and statement_import_id is null';
    else
      execute 'create unique index uq_transactions_receipt_document_id on public.transactions (receipt_document_id) where receipt_document_id is not null and statement_import_id is null';
    end if;
  end if;
end
$$;

-- ==============================================================================
-- 3. Defense-in-Depth Integrity Triggers (Preserves `is_privileged_db_context()`)
-- ==============================================================================
create or replace function public.guard_bank_statement_import_integrity()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_privileged boolean := public.is_privileged_db_context();
  v_doc public.documents%rowtype;
begin
  if not v_privileged then
    raise exception 'Bank statement imports can only be created through controlled server-side workflows.';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if new.document_id <> old.document_id
       or new.client_id <> old.client_id
       or new.transaction_id <> old.transaction_id
       or new.import_batch_key <> old.import_batch_key
       or new.line_fingerprint <> old.line_fingerprint
       or new.amount <> old.amount
       or new.transaction_date <> old.transaction_date
       or new.created_by <> old.created_by
       or new.created_at <> old.created_at then
      raise exception 'Recorded bank statement import links and financial fields are immutable.';
    end if;
    return new;
  end if;

  select * into v_doc from public.documents where id = new.document_id;
  if not found or v_doc.client_id <> new.client_id then
    raise exception 'bank_statement_imports.client_id must match documents.client_id.';
  end if;

  if v_doc.document_type <> 'statement' then
    raise exception 'Bank statement imports can only be linked to statement documents.';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_bank_statement_import_integrity on public.bank_statement_imports;
create trigger trg_guard_bank_statement_import_integrity
  before insert or update or delete on public.bank_statement_imports
  for each row execute function public.guard_bank_statement_import_integrity();

create or replace function public.guard_transaction_statement_import_link()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_privileged boolean := public.is_privileged_db_context();
begin
  if not v_privileged then
    if tg_op = 'INSERT' and new.statement_import_id is not null then
      raise exception 'Clients cannot manually bind transactions to bank_statement_imports.';
    end if;
    if tg_op = 'UPDATE' and new.statement_import_id is distinct from old.statement_import_id then
      raise exception 'statement_import_id cannot be modified directly.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_guard_transaction_statement_import_link on public.transactions;
create trigger trg_guard_transaction_statement_import_link
  before insert or update on public.transactions
  for each row execute function public.guard_transaction_statement_import_link();

-- ==============================================================================
-- 4. Atomic Client Bank Statement Import RPC (`SECURITY DEFINER`)
--    - Owning client ONLY (`auth.uid() = documents.client_id`).
--    - Locks parent document and extraction rows (`FOR UPDATE`).
--    - Prevents duplicate imports via both batch idempotency key and per-line
--      `(document_id, line_fingerprint)` uniqueness.
--    - Rejects opening/closing balance summary rows server-side.
--    - Imports ONLY explicitly selected transactions as `status = 'recorded'`
--      (never `'verified'`, never modifies CPA-verified records).
--    - Transitions document to `document_type = 'statement'` and
--      `status = 'Client Confirmed'` atomically; any error rolls back all rows.
-- ==============================================================================
create or replace function public.import_bank_statement_transactions(
  p_document_id uuid,
  p_batch_idempotency_key text,
  p_statement_metadata jsonb default '{}'::jsonb,
  p_selected_items jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_doc public.documents%rowtype;
  v_ext public.document_extractions%rowtype;
  v_batch_key text := trim(coalesce(p_batch_idempotency_key, ''));
  v_existing_tx_ids uuid[];
  v_item jsonb;
  v_idx integer := 0;
  v_item_count integer := 0;
  v_tx_date date;
  v_desc text;
  v_desc_norm text;
  v_type text;
  v_direction text;
  v_amount numeric(12, 2);
  v_category text;
  v_fingerprint text;
  v_line_index integer;
  v_seen_fingerprints text[] := array[]::text[];
  v_new_tx_id uuid;
  v_new_import_id uuid;
  v_created_tx_ids uuid[] := array[]::uuid[];
  v_total_deposits numeric(12, 2) := 0;
  v_total_withdrawals numeric(12, 2) := 0;
  v_institution text;
  v_summary_note text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;

  if char_length(v_batch_key) < 8 or char_length(v_batch_key) > 160 then
    raise exception 'A valid import idempotency key (8-160 characters) is required.';
  end if;

  if p_selected_items is null or jsonb_typeof(p_selected_items) <> 'array' then
    raise exception 'selected_items must be a non-empty JSON array.';
  end if;

  v_item_count := jsonb_array_length(p_selected_items);
  if v_item_count = 0 then
    raise exception 'Select at least one bank statement transaction to import.';
  end if;
  if v_item_count > 500 then
    raise exception 'A single import batch cannot exceed 500 bank statement transactions.';
  end if;

  -- Serialize concurrent imports on the same statement document
  select * into v_doc
  from public.documents
  where id = p_document_id
  for update;

  if not found then
    raise exception 'Document not found.';
  end if;

  if v_doc.client_id <> auth.uid() then
    raise exception 'You are not authorized to import transactions from this document.';
  end if;

  if v_doc.status = 'Confirmed' then
    raise exception 'This bank statement is already Confirmed and professionally verified.';
  end if;

  if v_doc.status not in ('Review Required', 'Client Confirmed') then
    raise exception 'Run AI extraction before importing transactions from this statement (current status: %).', v_doc.status;
  end if;

  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'financial-documents' and o.name = v_doc.storage_path
  ) then
    raise exception 'Cannot import transactions because storage object (%) is missing.', v_doc.storage_path;
  end if;

  -- Lock extraction row and block modifying any CPA-verified extraction
  select * into v_ext
  from public.document_extractions
  where document_id = v_doc.id and client_id = v_doc.client_id
  for update;

  if not found then
    raise exception 'No AI extraction record exists for this bank statement. Run AI extraction first.';
  end if;

  if v_ext.reviewed_at is not null or v_ext.confirmed_transaction_id is not null then
    raise exception 'This extraction has already been verified by an administrator and is locked.';
  end if;

  if exists (
    select 1 from public.transactions t
    where t.receipt_document_id = v_doc.id
      and t.status = 'verified'
  ) then
    raise exception 'This document has professionally verified transactions and cannot be modified by clients.';
  end if;

  -- Idempotent replay check for identical batch key on this document
  select array_agg(b.transaction_id order by b.line_index asc)
  into v_existing_tx_ids
  from public.bank_statement_imports b
  where b.document_id = v_doc.id
    and b.import_batch_key = v_batch_key;

  if v_existing_tx_ids is not null and array_length(v_existing_tx_ids, 1) > 0 then
    return jsonb_build_object(
      'document_id', v_doc.id,
      'extraction_id', v_ext.id,
      'imported_count', array_length(v_existing_tx_ids, 1),
      'transaction_ids', to_jsonb(v_existing_tx_ids),
      'status', v_doc.status,
      'idempotent_replay', true
    );
  end if;

  -- Block importing into a statement that already has an unlinked legacy single transaction
  -- (e.g., if a user previously confirmed a closing balance as a single receipt)
  if exists (
    select 1 from public.transactions t
    where t.receipt_document_id = v_doc.id
      and t.statement_import_id is null
  ) then
    raise exception 'This document already has a non-statement ledger transaction linked to it. Remove or unlink that transaction before importing individual bank statement transactions.';
  end if;

  -- Ensure document_type is 'statement' BEFORE inserting bank_statement_imports rows
  if v_doc.document_type <> 'statement' then
    update public.documents
    set document_type = 'statement', updated_at = now()
    where id = v_doc.id;
  end if;

  v_institution := nullif(trim(coalesce(p_statement_metadata ->> 'institution', '')), '');

  -- Validate and insert every explicitly selected transaction atomically
  for v_idx in 0 .. (v_item_count - 1) loop
    v_item := p_selected_items -> v_idx;

    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Statement item % is invalid.', v_idx + 1;
    end if;

    -- Parse and validate date
    if coalesce(v_item ->> 'date', '') !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception 'Transaction row % must have a valid date (YYYY-MM-DD).', v_idx + 1;
    end if;
    v_tx_date := (v_item ->> 'date')::date;

    v_desc := trim(coalesce(v_item ->> 'description', ''));
    if char_length(v_desc) = 0 or char_length(v_desc) > 240 then
      raise exception 'Transaction row % must include a description (1-240 characters).', v_idx + 1;
    end if;

    -- Server-side guard: NEVER allow opening/closing/summary balances to be imported as transactions
    v_desc_norm := lower(regexp_replace(v_desc, '[^a-z0-9 ]+', ' ', 'g'));
    if v_desc_norm ~ '\y(opening balance|closing balance|previous balance|ending balance|new balance|beginning balance|balance forward|balance brought forward|balance carried forward|total deposits|total withdrawals|total credits|total debits|statement balance)\y' then
      raise exception 'Row "%" appears to be a statement balance summary and cannot be imported as a transaction.', v_desc;
    end if;

    v_type := lower(trim(coalesce(v_item ->> 'transaction_type', '')));
    if v_type not in ('income', 'expense') then
      raise exception 'Transaction row % (%) has invalid transaction_type.', v_idx + 1, v_desc;
    end if;

    v_direction := lower(trim(coalesce(
      nullif(v_item ->> 'direction', ''),
      case when v_type = 'income' then 'credit' else 'debit' end
    )));
    if v_direction not in ('credit', 'debit') then
      raise exception 'Transaction row % (%) has invalid direction.', v_idx + 1, v_desc;
    end if;

    begin
      v_amount := round((v_item ->> 'amount')::numeric, 2);
    exception when others then
      raise exception 'Transaction row % (%) has an invalid numeric amount.', v_idx + 1, v_desc;
    end;

    if v_amount is null or v_amount <= 0 or v_amount > 100000000 then
      raise exception 'Transaction row % (%) must have an amount greater than $0.00.', v_idx + 1, v_desc;
    end if;

    v_category := trim(coalesce(v_item ->> 'category', ''));
    if char_length(v_category) = 0 or char_length(v_category) > 120 then
      raise exception 'Transaction row % (%) must include a valid category.', v_idx + 1, v_desc;
    end if;

    v_line_index := coalesce((v_item ->> 'line_index')::integer, v_idx);
    if v_line_index < 0 then
      v_line_index := v_idx;
    end if;

    v_fingerprint := trim(coalesce(v_item ->> 'line_fingerprint', ''));
    if char_length(v_fingerprint) < 8 or char_length(v_fingerprint) > 200 then
      v_fingerprint := encode(
        sha256(
          convert_to(
            v_doc.id::text || '|' || v_tx_date::text || '|' || v_direction || '|' ||
            to_char(v_amount, 'FM9999999990.00') || '|' || lower(v_desc) || '|' || v_line_index::text,
            'UTF8'
          )
        ),
        'hex'
      );
    end if;

    if v_fingerprint = any(v_seen_fingerprints) then
      raise exception 'Duplicate statement line detected within selection for "%" (%). Remove duplicates and try again.', v_desc, v_tx_date;
    end if;
    v_seen_fingerprints := array_append(v_seen_fingerprints, v_fingerprint);

    if exists (
      select 1 from public.bank_statement_imports b
      where b.document_id = v_doc.id
        and b.line_fingerprint = v_fingerprint
    ) then
      raise exception 'Transaction "%" on % was already imported from this bank statement.', v_desc, v_tx_date;
    end if;

    -- Pre-allocate bank_statement_imports ID so transactions.statement_import_id
    -- satisfies both foreign keys cleanly within this atomic transaction.
    v_new_import_id := gen_random_uuid();

    -- Insert recorded ledger transaction (never verified)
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
      v_type,
      v_amount,
      v_category,
      left(v_desc, 120),
      'Imported from bank statement ' || v_doc.file_name ||
        case when v_institution is not null then ' (' || v_institution || ')' else '' end,
      v_tx_date,
      'recorded',
      v_doc.id,
      null,
      null
    ) returning id into v_new_tx_id;

    insert into public.bank_statement_imports (
      id,
      document_id,
      client_id,
      transaction_id,
      import_batch_key,
      line_index,
      line_fingerprint,
      transaction_date,
      description,
      direction,
      transaction_type,
      amount,
      category,
      created_by
    ) values (
      v_new_import_id,
      v_doc.id,
      v_doc.client_id,
      v_new_tx_id,
      v_batch_key,
      v_line_index,
      v_fingerprint,
      v_tx_date,
      v_desc,
      v_direction,
      v_type,
      v_amount,
      v_category,
      auth.uid()
    );

    update public.transactions
    set statement_import_id = v_new_import_id, updated_at = now()
    where id = v_new_tx_id;

    v_created_tx_ids := array_append(v_created_tx_ids, v_new_tx_id);

    if v_type = 'income' then
      v_total_deposits := v_total_deposits + v_amount;
    else
      v_total_withdrawals := v_total_withdrawals + v_amount;
    end if;
  end loop;

  v_summary_note := format(
    'Imported %s bank statement transaction(s) (Deposits: $%s, Withdrawals: $%s). Statement opening/closing balances were excluded from ledger transactions.',
    array_length(v_created_tx_ids, 1),
    to_char(v_total_deposits, 'FM9999999990.00'),
    to_char(v_total_withdrawals, 'FM9999999990.00')
  );

  -- Preserve raw_ai_payload immutably and keep suggested_amount NULL
  -- so closing balance is NEVER treated as a single transaction total.
  update public.document_extractions
  set
    suggested_transaction_type = null,
    suggested_amount = null,
    suggested_category = null,
    suggested_merchant = coalesce(v_institution, suggested_merchant),
    summary_note = v_summary_note,
    updated_at = now()
  where id = v_ext.id
    and reviewed_at is null
    and confirmed_transaction_id is null;

  update public.documents
  set
    document_type = 'statement',
    status = 'Client Confirmed',
    updated_at = now()
  where id = v_doc.id;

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
    'client_imported_bank_statement_transactions',
    'document',
    v_doc.id,
    jsonb_build_object(
      'document_id', v_doc.id,
      'file_name', v_doc.file_name,
      'import_batch_key', v_batch_key,
      'imported_count', array_length(v_created_tx_ids, 1),
      'total_deposits', v_total_deposits,
      'total_withdrawals', v_total_withdrawals,
      'transaction_ids', to_jsonb(v_created_tx_ids)
    )
  );

  return jsonb_build_object(
    'document_id', v_doc.id,
    'extraction_id', v_ext.id,
    'imported_count', array_length(v_created_tx_ids, 1),
    'total_deposits', v_total_deposits,
    'total_withdrawals', v_total_withdrawals,
    'transaction_ids', to_jsonb(v_created_tx_ids),
    'status', 'Client Confirmed',
    'idempotent_replay', false
  );
end;
$$;

revoke all on function public.import_bank_statement_transactions(uuid, text, jsonb, jsonb)
  from public, anon;

grant execute on function public.import_bank_statement_transactions(uuid, text, jsonb, jsonb)
  to authenticated, service_role;

commit;
