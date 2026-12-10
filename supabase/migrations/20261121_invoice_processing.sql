-- ==============================================================================
-- PennyWise Pro — Corrected Additive Migration: Multi-Payment Invoice Processing,
-- Server-Derived Payment Status, Idempotency & Safe Opt-In Reconciliation
-- File: supabase/migrations/20261121_invoice_processing.sql
--
-- Target Capabilities:
--   1. Preserve `documents.document_type = 'invoice'` (allow client correction
--      strictly while `status = 'Review Required'`).
--   2. Persist invoice-specific obligation metadata on `public.document_extractions`:
--      `invoice_number`, `customer_name`, `issue_date`, `due_date`,
--      `payment_status` ('unpaid' | 'partially_paid' | 'paid' | 'unknown'),
--      `amount_paid`, `balance_due`, and `payment_recorded_at`, protected by a
--      table-level consistency CHECK constraint preventing contradictory states.
--   3. Support MULTIPLE partial payments against one invoice without ever
--      overwriting previous payments:
--        * Dedicated `public.invoice_payments` table stores each payment
--          separately with its own `payment_amount`, `payment_date`,
--          `payment_reference`, `payment_note`, `idempotency_key`, and
--          SHA-256 `request_fingerprint`.
--        * Each payment creates its own dedicated `'recorded'` ledger entry in
--          `public.transactions` linked via both `receipt_document_id` and
--          unique `invoice_payment_id`, while preserving strictly at most ONE
--          transaction per receipt (`invoice_payment_id IS NULL`).
--   4. Accurately accumulate `amount_paid = SUM(payment_amount)` and
--      `balance_due = invoice_total - amount_paid`, block any overpayment across
--      both RPC locking and database triggers, and derive `payment_status`
--      exclusively from actual recorded payments.
--   5. Never use the invoice issue date as the payment date automatically.
--      Recording an initial full or partial payment during invoice confirmation
--      strictly requires a separate explicit `p_payment_date` (distinct from
--      `issue_date`), stored accurately on `public.invoice_payments.payment_date`
--      and `public.transactions.transaction_date`.
--   6. Prevent duplicate payment submissions via required `p_idempotency_key`
--      with `(document_id, idempotency_key)` uniqueness + SHA-256 payload
--      fingerprint verification (exact retry returns idempotent replay; key
--      reuse with different parameters raises a conflict error).
--   7. Strictly prevent ordinary clients from modifying professionally verified
--      (`Confirmed`) invoices, CPA-reviewed extractions, or CPA-`verified`
--      transactions.
--   8. Preserve existing receipt confirmation, document extraction, RLS,
--      `public.is_privileged_db_context()`, triggers, immutable `raw_ai_payload`,
--      immutable `audit_logs`, and private Storage protections.
--   9. NEVER automatically modify, update, or delete existing confirmed
--      invoices or ledger transactions during migration.
--
-- Companion Test Script (run manually inside ROLLBACK):
--   supabase/tests/20261121_invoice_processing_tests.sql
--
-- Review carefully before running in Supabase SQL Editor. Do NOT auto-execute.
-- ==============================================================================

begin;

-- ==============================================================================
-- 1. Additive Invoice Columns & Consistency Constraints on
--    `public.document_extractions`
--    All columns are nullable so existing receipts, T4s, statements, and
--    previously confirmed rows remain 100% untouched during migration.
-- ==============================================================================
alter table public.document_extractions
  add column if not exists invoice_number text,
  add column if not exists customer_name text,
  add column if not exists issue_date date,
  add column if not exists due_date date,
  add column if not exists payment_status text,
  add column if not exists amount_paid numeric(12, 2),
  add column if not exists balance_due numeric(12, 2),
  add column if not exists payment_recorded_at timestamptz;

do $$
declare
  v_bad_count integer := 0;
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.document_extractions'::regclass
      and conname = 'chk_document_extractions_payment_status'
  ) then
    alter table public.document_extractions
      add constraint chk_document_extractions_payment_status
      check (
        payment_status is null
        or payment_status in ('unpaid', 'partially_paid', 'paid', 'unknown')
      );
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.document_extractions'::regclass
      and conname = 'chk_document_extractions_amount_paid_nonneg'
  ) then
    alter table public.document_extractions
      add constraint chk_document_extractions_amount_paid_nonneg
      check (amount_paid is null or amount_paid >= 0);
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.document_extractions'::regclass
      and conname = 'chk_document_extractions_balance_due_nonneg'
  ) then
    alter table public.document_extractions
      add constraint chk_document_extractions_balance_due_nonneg
      check (balance_due is null or balance_due >= 0);
  end if;

  -- Verify no pre-existing rows violate non-contradictory invoice balance rules
  -- without modifying any existing rows automatically.
  select count(*) into v_bad_count
  from public.document_extractions e
  where e.payment_status is not null
    and not (
      (
        e.payment_status = 'unpaid'
        and coalesce(e.amount_paid, 0) = 0
        and (
          e.suggested_amount is null
          or e.suggested_amount <= 0
          or round(coalesce(e.balance_due, -1), 2) = round(e.suggested_amount, 2)
        )
      )
      or (
        e.payment_status = 'unknown'
        and coalesce(e.amount_paid, 0) = 0
        and (
          e.suggested_amount is null
          or e.suggested_amount <= 0
          or e.balance_due is null
          or round(e.balance_due, 2) = round(e.suggested_amount, 2)
        )
      )
      or (
        e.payment_status = 'partially_paid'
        and e.amount_paid is not null
        and e.amount_paid > 0
        and e.balance_due is not null
        and e.balance_due > 0
        and e.suggested_amount is not null
        and e.amount_paid < e.suggested_amount
        and round(e.amount_paid + e.balance_due, 2) = round(e.suggested_amount, 2)
      )
      or (
        e.payment_status = 'paid'
        and e.balance_due is not null
        and e.balance_due = 0
        and e.suggested_amount is not null
        and e.amount_paid is not null
        and round(e.amount_paid, 2) = round(e.suggested_amount, 2)
      )
    );

  if v_bad_count > 0 then
    raise exception
      'Migration aborted: found % existing row(s) in public.document_extractions with contradictory payment_status / amount_paid / balance_due values. Inspect and reconcile manually before applying this migration.',
      v_bad_count;
  end if;

  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.document_extractions'::regclass
      and conname = 'chk_document_extractions_payment_consistency'
  ) then
    alter table public.document_extractions
      add constraint chk_document_extractions_payment_consistency
      check (
        payment_status is null
        or (
          payment_status = 'unpaid'
          and coalesce(amount_paid, 0) = 0
          and (
            suggested_amount is null
            or suggested_amount <= 0
            or round(coalesce(balance_due, -1), 2) = round(suggested_amount, 2)
          )
        )
        or (
          payment_status = 'unknown'
          and coalesce(amount_paid, 0) = 0
          and (
            suggested_amount is null
            or suggested_amount <= 0
            or balance_due is null
            or round(balance_due, 2) = round(suggested_amount, 2)
          )
        )
        or (
          payment_status = 'partially_paid'
          and amount_paid is not null
          and amount_paid > 0
          and balance_due is not null
          and balance_due > 0
          and suggested_amount is not null
          and amount_paid < suggested_amount
          and round(amount_paid + balance_due, 2) = round(suggested_amount, 2)
        )
        or (
          payment_status = 'paid'
          and balance_due is not null
          and balance_due = 0
          and suggested_amount is not null
          and amount_paid is not null
          and round(amount_paid, 2) = round(suggested_amount, 2)
        )
      );
  end if;
end
$$;

-- ==============================================================================
-- 2. Dedicated `public.invoice_payments` Table (Multiple Partial Payments)
--    - Stores each payment separately against the invoice document with its own
--      amount, date, reference, note, idempotency key, and payload fingerprint.
--    - Links 1-to-1 with its own `'recorded'` ledger row in `public.transactions`.
--    - Read-only for authenticated clients/assigned admins via RLS; mutations
--      occur exclusively through validated `SECURITY DEFINER` RPCs.
-- ==============================================================================
create table if not exists public.invoice_payments (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  client_id uuid not null references public.profiles(id) on delete cascade,
  transaction_id uuid unique references public.transactions(id) on delete set null,
  payment_amount numeric(12, 2) not null check (payment_amount > 0),
  payment_date date not null,
  payment_reference text check (
    payment_reference is null or char_length(trim(payment_reference)) <= 120
  ),
  payment_note text check (
    payment_note is null or char_length(trim(payment_note)) <= 300
  ),
  idempotency_key text not null check (
    char_length(trim(idempotency_key)) between 8 and 128
  ),
  request_fingerprint text not null check (
    char_length(request_fingerprint) = 64
  ),
  created_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint uq_invoice_payments_doc_idempotency unique (document_id, idempotency_key)
);

create index if not exists idx_invoice_payments_doc_date
  on public.invoice_payments (document_id, payment_date asc, created_at asc);

create index if not exists idx_invoice_payments_client
  on public.invoice_payments (client_id, payment_date desc);

alter table public.invoice_payments enable row level security;

revoke all on table public.invoice_payments from public, anon, authenticated;
grant select on table public.invoice_payments to authenticated;
grant all on table public.invoice_payments to service_role;

drop policy if exists "Clients and assigned admins can view invoice payments" on public.invoice_payments;
create policy "Clients and assigned admins can view invoice payments"
  on public.invoice_payments for select to authenticated
  using (
    auth.uid() = client_id
    or public.is_assigned_admin(client_id)
  );

-- ==============================================================================
-- 3. Additive `invoice_payment_id` Link on `public.transactions` &
--    Scope Refinement of `uq_transactions_receipt_document_id`
--    - Adds nullable `invoice_payment_id` (existing rows stay NULL, untouched).
--    - Preserves strictly at most ONE transaction per receipt document
--      (`where receipt_document_id is not null and invoice_payment_id is null`).
--    - Allows multiple separate partial-payment transactions per invoice, each
--      strictly bound 1-to-1 to a real `public.invoice_payments` row via
--      `uq_transactions_invoice_payment_id`.
--    - Never modifies or unlinks any existing transactions during migration.
-- ==============================================================================
alter table public.transactions
  add column if not exists invoice_payment_id uuid
  references public.invoice_payments(id) on delete set null;

create unique index if not exists uq_transactions_invoice_payment_id
  on public.transactions (invoice_payment_id)
  where invoice_payment_id is not null;

do $$
declare
  v_existing_def text;
  v_dup_doc_count integer := 0;
  v_dup_summary text := '';
begin
  select indexdef into v_existing_def
  from pg_indexes
  where schemaname = 'public'
    and tablename = 'transactions'
    and indexname = 'uq_transactions_receipt_document_id';

  if v_existing_def is null
     or v_existing_def not ilike '%invoice_payment_id is null%' then
    -- Detect any pre-existing duplicate non-invoice-payment rows without altering data
    with dups as (
      select receipt_document_id, count(*) as tx_count
      from public.transactions
      where receipt_document_id is not null
        and invoice_payment_id is null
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
        'Migration aborted: found % receipt_document_id value(s) with duplicate non-invoice-payment rows in public.transactions [up to 10 shown: %]. Resolve duplicates manually without altering verified transactions, then re-run.',
        v_dup_doc_count,
        v_dup_summary;
    end if;

    drop index if exists public.uq_transactions_receipt_document_id;
    create unique index uq_transactions_receipt_document_id
      on public.transactions (receipt_document_id)
      where receipt_document_id is not null and invoice_payment_id is null;
  end if;
end
$$;

-- ==============================================================================
-- 4. Defense-in-Depth Integrity Triggers (Preserves `is_privileged_db_context()`)
-- ==============================================================================

-- 4.1 Guard `public.invoice_payments` integrity:
--     - Blocks direct non-privileged INSERT/UPDATE/DELETE.
--     - ALWAYS enforces invoice ownership, document_type = 'invoice', immutability
--       of recorded payment amounts/dates/idempotency keys, and cumulative
--       SUM(payment_amount) <= invoice total even inside privileged paths.
create or replace function public.guard_invoice_payment_integrity()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_privileged boolean := public.is_privileged_db_context();
  v_doc public.documents%rowtype;
  v_invoice_total numeric(12, 2);
  v_other_paid numeric(12, 2);
begin
  if not v_privileged then
    raise exception 'Invoice payments can only be recorded through controlled server-side workflows.';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if new.document_id <> old.document_id
       or new.client_id <> old.client_id
       or new.payment_amount <> old.payment_amount
       or new.payment_date <> old.payment_date
       or new.idempotency_key <> old.idempotency_key
       or new.request_fingerprint <> old.request_fingerprint
       or new.created_by <> old.created_by
       or new.created_at <> old.created_at then
      raise exception 'Recorded invoice payment financial fields and idempotency keys are immutable.';
    end if;
    if old.transaction_id is not null
       and new.transaction_id is not null
       and new.transaction_id <> old.transaction_id then
      raise exception 'Recorded invoice payment transaction_id cannot be reassigned once linked.';
    end if;
    return new;
  end if;

  -- INSERT validation
  select * into v_doc
  from public.documents
  where id = new.document_id
  for update;

  if not found then
    raise exception 'Parent invoice document not found.';
  end if;

  if v_doc.client_id <> new.client_id then
    raise exception 'invoice_payments.client_id must match documents.client_id.';
  end if;

  if v_doc.document_type <> 'invoice' then
    raise exception 'Invoice payments can only be attached to documents with document_type = invoice.';
  end if;

  select e.suggested_amount into v_invoice_total
  from public.document_extractions e
  where e.document_id = new.document_id
    and e.client_id = new.client_id;

  if v_invoice_total is null or v_invoice_total <= 0 then
    raise exception 'Invoice total must be greater than zero before recording payments.';
  end if;

  select coalesce(round(sum(p.payment_amount), 2), 0.00)
  into v_other_paid
  from public.invoice_payments p
  where p.document_id = new.document_id;

  if round(v_other_paid + new.payment_amount, 2) > round(v_invoice_total, 2) then
    raise exception
      'Cumulative invoice payments (% + % = %) cannot exceed invoice total (%).',
      v_other_paid,
      new.payment_amount,
      round(v_other_paid + new.payment_amount, 2),
      round(v_invoice_total, 2);
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_invoice_payment_integrity on public.invoice_payments;
create trigger trg_guard_invoice_payment_integrity
  before insert or update or delete on public.invoice_payments
  for each row execute function public.guard_invoice_payment_integrity();

-- 4.2 Additive Guard on `public.transactions.invoice_payment_id`:
--     - Leaves existing `guard_transaction_integrity()` completely intact.
--     - Blocks non-privileged callers from forging/changing `invoice_payment_id`
--       (preventing any bypass of `uq_transactions_receipt_document_id`).
--     - Blocks ordinary clients from modifying financial fields or deleting a
--       transaction bound to an `invoice_payments` row (preventing ledger drift),
--       while still allowing assigned CPAs to verify `'recorded' -> 'verified'`.
create or replace function public.guard_transaction_invoice_payment_link()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_privileged boolean := public.is_privileged_db_context();
  v_is_admin boolean := public.is_assigned_admin(coalesce(new.client_id, old.client_id));
begin
  if v_privileged then
    return case when tg_op = 'DELETE' then old else new end;
  end if;

  if tg_op = 'INSERT' then
    if new.invoice_payment_id is not null then
      raise exception 'Clients and administrators cannot directly assign invoice_payment_id; use record_invoice_payment.';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.invoice_payment_id is distinct from old.invoice_payment_id then
      raise exception 'invoice_payment_id is immutable on ledger transactions.';
    end if;

    if old.invoice_payment_id is not null and not v_is_admin then
      if new.amount is distinct from old.amount
         or new.type is distinct from old.type
         or new.transaction_date is distinct from old.transaction_date
         or new.receipt_document_id is distinct from old.receipt_document_id then
        raise exception 'Invoice payment ledger transactions cannot be altered directly by clients; balances are derived from recorded invoice payments.';
      end if;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.invoice_payment_id is not null then
      raise exception 'Transactions linked to recorded invoice payments cannot be deleted directly.';
    end if;
    return old;
  end if;

  return null;
end;
$$;

drop trigger if exists trg_guard_transaction_invoice_payment_link on public.transactions;
create trigger trg_guard_transaction_invoice_payment_link
  before insert or update or delete on public.transactions
  for each row execute function public.guard_transaction_invoice_payment_link();

-- ==============================================================================
-- 5. Internal Helper: Derive Invoice Payment Status & Balances Strictly From
--    Actual Rows in `public.invoice_payments`
--    Never callable directly by `anon` or `authenticated`.
-- ==============================================================================
create or replace function public.recompute_invoice_payment_summary(
  p_document_id uuid,
  p_zero_payment_status text default 'unpaid'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_ext public.document_extractions%rowtype;
  v_invoice_total numeric(12, 2);
  v_total_paid numeric(12, 2);
  v_payment_count integer;
  v_last_payment_at timestamptz;
  v_balance_due numeric(12, 2);
  v_derived_status text;
  v_stored_paid numeric(12, 2);
begin
  if p_zero_payment_status not in ('unpaid', 'unknown') then
    raise exception 'Invalid zero-payment invoice status (%). Must be unpaid or unknown.', p_zero_payment_status;
  end if;

  select * into v_ext
  from public.document_extractions
  where document_id = p_document_id
  for update;

  if not found then
    raise exception 'No extraction record exists for invoice document (%).', p_document_id;
  end if;

  v_invoice_total := round(coalesce(v_ext.suggested_amount, 0), 2);
  if v_invoice_total <= 0 then
    raise exception 'Invoice total must be greater than zero to derive payment status.';
  end if;

  select
    coalesce(round(sum(p.payment_amount), 2), 0.00),
    count(*),
    max(p.created_at)
  into v_total_paid, v_payment_count, v_last_payment_at
  from public.invoice_payments p
  where p.document_id = p_document_id;

  if v_total_paid > v_invoice_total then
    raise exception
      'Recorded invoice payments (%) exceed invoice total (%).',
      v_total_paid,
      v_invoice_total;
  end if;

  v_balance_due := round(v_invoice_total - v_total_paid, 2);

  if v_payment_count = 0 or v_total_paid = 0 then
    v_derived_status := p_zero_payment_status;
    v_stored_paid := case when v_derived_status = 'unpaid' then 0.00 else null end;
    v_last_payment_at := null;
  elsif v_balance_due = 0 then
    v_derived_status := 'paid';
    v_stored_paid := v_total_paid;
  else
    v_derived_status := 'partially_paid';
    v_stored_paid := v_total_paid;
  end if;

  update public.document_extractions
  set
    payment_status = v_derived_status,
    amount_paid = v_stored_paid,
    balance_due = v_balance_due,
    payment_recorded_at = v_last_payment_at,
    updated_at = now()
  where id = v_ext.id;

  return jsonb_build_object(
    'invoice_total', v_invoice_total,
    'payment_status', v_derived_status,
    'amount_paid', coalesce(v_stored_paid, 0.00),
    'balance_due', v_balance_due,
    'payment_count', v_payment_count,
    'payment_recorded_at', v_last_payment_at
  );
end;
$$;

revoke all on function public.recompute_invoice_payment_summary(uuid, text) from public, anon, authenticated;
grant execute on function public.recompute_invoice_payment_summary(uuid, text) to service_role;

-- ==============================================================================
-- 6. Upgrade `public.confirm_client_document_extraction(...)`
--    - Backward-compatible: all 10 invoice parameters default to NULL.
--    - Receipt / T4 / Statement / Other workflow is 100% UNCHANGED.
--    - Invoice workflow:
--        * Preserves `document_type = 'invoice'` (or corrects upload-time
--          misclassification strictly while `status = 'Review Required'`).
--        * Rejects ANY contradictory `payment_status` / `amount_paid` /
--          `balance_due` / `p_payment_date` input.
--        * `'unpaid'` and `'unknown'` NEVER create a payment or expense
--          transaction (even if `p_create_recorded_transaction = true`), and
--          reject supplying `p_payment_date` or `p_payment_reference`.
--        * `'paid'` and `'partially_paid'` require:
--            1. `p_create_recorded_transaction = true`, AND
--            2. an explicit actual `p_payment_date` (NEVER automatically using
--               the invoice `issue_date` or `p_date`),
--          recording the initial payment in `public.invoice_payments` +
--          `public.transactions` (with deterministic idempotency key
--          `'confirm:' || document_id`), and then deriving `payment_status`,
--          `amount_paid`, and `balance_due` strictly from `public.invoice_payments`.
--        * Strictly blocks modifying any CPA-verified document, CPA-reviewed
--          extraction, or CPA-verified invoice transaction.
-- ==============================================================================
drop function if exists public.confirm_client_document_extraction(
  uuid, text, date, numeric, text, text, numeric, numeric, boolean,
  numeric, numeric, jsonb, text, jsonb
);

drop function if exists public.confirm_client_document_extraction(
  uuid, text, date, numeric, text, text, numeric, numeric, boolean,
  numeric, numeric, jsonb, text, jsonb,
  text, text, text, date, date, text, numeric, numeric
);

drop function if exists public.confirm_client_document_extraction(
  uuid, text, date, numeric, text, text, numeric, numeric, boolean,
  numeric, numeric, jsonb, text, jsonb,
  text, text, text, date, date, text, numeric, numeric, date, text
);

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
  p_line_items jsonb default null,
  p_document_type text default null,
  p_invoice_number text default null,
  p_customer_name text default null,
  p_issue_date date default null,
  p_due_date date default null,
  p_payment_status text default null,
  p_amount_paid numeric(12, 2) default null,
  p_balance_due numeric(12, 2) default null,
  p_payment_date date default null,
  p_payment_reference text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_doc public.documents%rowtype;
  v_ext public.document_extractions%rowtype;
  v_effective_doc_type text;
  v_clean_total numeric(12, 2);
  v_requested_status text := null;
  v_initial_payment_amount numeric(12, 2) := null;
  v_initial_payment_date date := null;
  v_effective_issue_date date := null;
  v_zero_payment_status text := 'unknown';
  v_summary jsonb := null;
  v_payment_status text := null;
  v_amount_paid numeric(12, 2) := null;
  v_balance_due numeric(12, 2) := null;
  v_payment_id uuid := null;
  v_tx_id uuid := null;
  v_tx_status text := null;
  v_has_verified_tx boolean := false;
  v_created_tx boolean := false;
  v_updated_tx boolean := false;
  v_item_count integer := 0;
  v_tx_description text;
  v_has_itemized_cols boolean := false;
  v_confirm_idem_key text;
  v_confirm_fingerprint text;
  v_clean_inv_num text;
  v_clean_pay_ref text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;

  -- Core input validation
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

  if (p_income is not null and p_income < 0)
     or (p_tax_deducted is not null and p_tax_deducted < 0)
     or (p_subtotal is not null and p_subtotal < 0)
     or (p_tax_amount is not null and p_tax_amount < 0)
     or (p_amount_paid is not null and p_amount_paid < 0)
     or (p_balance_due is not null and p_balance_due < 0) then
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

  if p_document_type is not null
     and p_document_type not in ('receipt', 'invoice', 't4', 'statement', 'other') then
    raise exception 'Invalid document type (%).', p_document_type;
  end if;

  if p_payment_status is not null
     and trim(p_payment_status) <> ''
     and trim(p_payment_status) not in ('unpaid', 'partially_paid', 'paid', 'unknown') then
    raise exception 'Invalid invoice payment status (%).', p_payment_status;
  end if;

  v_clean_total := round(p_amount, 2);
  v_clean_inv_num := nullif(trim(coalesce(p_invoice_number, '')), '');
  v_clean_pay_ref := nullif(trim(coalesce(p_payment_reference, '')), '');
  if v_clean_pay_ref is not null and char_length(v_clean_pay_ref) > 120 then
    raise exception 'Payment reference cannot exceed 120 characters.';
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

  -- Lock all existing linked transactions for this document
  perform 1
  from public.transactions t
  where t.receipt_document_id = v_doc.id
    and t.client_id = v_doc.client_id
  for update;

  select exists (
    select 1
    from public.transactions t
    where t.receipt_document_id = v_doc.id
      and t.client_id = v_doc.client_id
      and t.status = 'verified'
  ) into v_has_verified_tx;

  v_effective_doc_type := coalesce(nullif(trim(p_document_type), ''), v_doc.document_type);

  -- Validate non-contradictory invoice confirmation parameters BEFORE writing
  if v_effective_doc_type = 'invoice' then
    if v_has_verified_tx then
      raise exception 'This invoice is linked to a professionally verified transaction and cannot be modified by clients.';
    end if;

    -- Never assume an invoice is paid when status is omitted
    v_requested_status := coalesce(nullif(trim(p_payment_status), ''), 'unknown');
    v_effective_issue_date := coalesce(p_issue_date, p_date);

    if v_requested_status = 'unpaid' then
      if p_amount_paid is not null and round(p_amount_paid, 2) <> 0 then
        raise exception 'Contradictory invoice state: an unpaid invoice cannot have a non-zero amount paid (%).', round(p_amount_paid, 2);
      end if;
      if p_balance_due is not null and round(p_balance_due, 2) <> v_clean_total then
        raise exception 'Contradictory invoice state: an unpaid invoice must have balance due (%) equal to invoice total (%).', round(p_balance_due, 2), v_clean_total;
      end if;
      if p_payment_date is not null then
        raise exception 'Contradictory invoice state: p_payment_date cannot be supplied when confirming an invoice as unpaid without recording a payment.';
      end if;
      if v_clean_pay_ref is not null then
        raise exception 'Contradictory invoice state: p_payment_reference cannot be supplied when confirming an invoice as unpaid without recording a payment.';
      end if;
      v_zero_payment_status := 'unpaid';
      v_initial_payment_amount := null;
      v_initial_payment_date := null;
    elsif v_requested_status = 'unknown' then
      if p_amount_paid is not null and round(p_amount_paid, 2) <> 0 then
        raise exception 'Contradictory invoice state: an invoice with unknown payment status cannot have a non-zero amount paid (%).', round(p_amount_paid, 2);
      end if;
      if p_balance_due is not null and round(p_balance_due, 2) <> v_clean_total then
        raise exception 'Contradictory invoice state: an invoice with unknown payment status must have balance due equal to invoice total (%).', v_clean_total;
      end if;
      if p_payment_date is not null then
        raise exception 'Contradictory invoice state: p_payment_date cannot be supplied when confirming an invoice with unknown payment status without recording a payment.';
      end if;
      if v_clean_pay_ref is not null then
        raise exception 'Contradictory invoice state: p_payment_reference cannot be supplied when confirming an invoice with unknown payment status without recording a payment.';
      end if;
      v_zero_payment_status := 'unknown';
      v_initial_payment_amount := null;
      v_initial_payment_date := null;
    elsif v_requested_status = 'paid' then
      if not coalesce(p_create_recorded_transaction, false) then
        raise exception 'Cannot mark an invoice as paid without recording an actual payment. Confirm as unpaid/unknown or enable recording the payment.';
      end if;
      if p_payment_date is null then
        raise exception 'An explicit actual payment date (p_payment_date) is required when recording an initial full payment during invoice confirmation; the invoice issue date is never used automatically.';
      end if;
      if p_amount_paid is not null and round(p_amount_paid, 2) <> v_clean_total then
        raise exception 'Contradictory invoice state: a paid invoice must have amount paid (%) equal to invoice total (%).', round(p_amount_paid, 2), v_clean_total;
      end if;
      if p_balance_due is not null and round(p_balance_due, 2) <> 0 then
        raise exception 'Contradictory invoice state: a paid invoice must have balance due = 0 (received %).', round(p_balance_due, 2);
      end if;
      v_zero_payment_status := 'unpaid';
      v_initial_payment_amount := v_clean_total;
      v_initial_payment_date := p_payment_date;
    elsif v_requested_status = 'partially_paid' then
      if not coalesce(p_create_recorded_transaction, false) then
        raise exception 'Cannot mark an invoice as partially_paid without recording an actual payment. Confirm as unpaid first, then record each partial payment via record_invoice_payment.';
      end if;
      if p_payment_date is null then
        raise exception 'An explicit actual payment date (p_payment_date) is required when recording an initial partial payment during invoice confirmation; the invoice issue date is never used automatically.';
      end if;
      if p_amount_paid is null or round(p_amount_paid, 2) <= 0 or round(p_amount_paid, 2) >= v_clean_total then
        raise exception 'Contradictory invoice state: a partially_paid invoice requires amount paid strictly between 0 and invoice total (%).', v_clean_total;
      end if;
      if p_balance_due is not null and round(p_balance_due, 2) <> round(v_clean_total - round(p_amount_paid, 2), 2) then
        raise exception 'Contradictory invoice state: amount paid (%) + balance due (%) must equal invoice total (%).', round(p_amount_paid, 2), round(p_balance_due, 2), v_clean_total;
      end if;
      v_zero_payment_status := 'unpaid';
      v_initial_payment_amount := round(p_amount_paid, 2);
      v_initial_payment_date := p_payment_date;
    end if;
  end if;

  -- Check whether optional itemized columns from 20261120_itemized_extractions.sql exist
  select exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'document_extractions'
      and column_name = 'line_items'
  ) into v_has_itemized_cols;

  -- Persist document_type first so invoice payment triggers see the exact type
  update public.documents
  set
    document_type = v_effective_doc_type,
    updated_at = now()
  where id = v_doc.id;

  -- Save client-edited extraction fields while preserving raw_ai_payload and keeping
  -- admin verification fields NULL. For invoices, initialize to zero-payment obligation
  -- state first; actual payment status/balances are derived immediately below from
  -- `public.invoice_payments`.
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
        invoice_number = case when $13 = 'invoice' then $14 else invoice_number end,
        customer_name = case when $13 = 'invoice' then nullif(trim($15), '') else customer_name end,
        issue_date = case when $13 = 'invoice' then $16 else issue_date end,
        due_date = case when $13 = 'invoice' then $17 else due_date end,
        payment_status = case when $13 = 'invoice' then $18 else payment_status end,
        amount_paid = case when $13 = 'invoice' then case when $18 = 'unpaid' then 0.00 else null end else amount_paid end,
        balance_due = case when $13 = 'invoice' then $3 else balance_due end,
        payment_recorded_at = case when $13 = 'invoice' then null else payment_recorded_at end,
        updated_at = now()
      where id = $19
        and reviewed_at is null
        and confirmed_transaction_id is null
      returning coalesce(jsonb_array_length(line_items), 0)
    $q$
    into v_item_count
    using
      p_type,
      coalesce(v_effective_issue_date, p_date),
      v_clean_total,
      trim(p_merchant),
      trim(p_category),
      p_income,
      p_tax_deducted,
      p_subtotal,
      p_tax_amount,
      p_tax_breakdown,
      p_currency,
      p_line_items,
      v_effective_doc_type,
      v_clean_inv_num,
      p_customer_name,
      v_effective_issue_date,
      p_due_date,
      v_zero_payment_status,
      v_ext.id;
  else
    update public.document_extractions
    set
      suggested_transaction_type = p_type,
      suggested_date = coalesce(v_effective_issue_date, p_date),
      suggested_amount = v_clean_total,
      suggested_merchant = trim(p_merchant),
      suggested_category = trim(p_category),
      suggested_income = p_income,
      suggested_tax_deducted = p_tax_deducted,
      invoice_number = case when v_effective_doc_type = 'invoice' then v_clean_inv_num else invoice_number end,
      customer_name = case when v_effective_doc_type = 'invoice' then nullif(trim(p_customer_name), '') else customer_name end,
      issue_date = case when v_effective_doc_type = 'invoice' then v_effective_issue_date else issue_date end,
      due_date = case when v_effective_doc_type = 'invoice' then p_due_date else due_date end,
      payment_status = case when v_effective_doc_type = 'invoice' then v_zero_payment_status else payment_status end,
      amount_paid = case when v_effective_doc_type = 'invoice' then case when v_zero_payment_status = 'unpaid' then 0.00 else null end else amount_paid end,
      balance_due = case when v_effective_doc_type = 'invoice' then v_clean_total else balance_due end,
      payment_recorded_at = case when v_effective_doc_type = 'invoice' then null else payment_recorded_at end,
      updated_at = now()
    where id = v_ext.id
      and reviewed_at is null
      and confirmed_transaction_id is null;

    if p_line_items is not null then
      v_item_count := jsonb_array_length(p_line_items);
    end if;
  end if;

  if v_effective_doc_type = 'invoice' then
    -- If an initial payment was explicitly requested on confirmation, verify no
    -- pre-existing linked transaction would be duplicated, then record a real
    -- `public.invoice_payments` row + its own `'recorded'` ledger transaction.
    if v_initial_payment_amount is not null then
      if exists (
        select 1
        from public.transactions t
        where t.receipt_document_id = v_doc.id
          and t.client_id = v_doc.client_id
      ) then
        raise exception 'This invoice already has a linked ledger transaction. Confirm as unpaid/unknown first and reconcile the existing transaction before recording new payments.';
      end if;

      v_confirm_idem_key := 'confirm:' || v_doc.id::text;
      v_confirm_fingerprint := encode(
        sha256(
          convert_to(
            v_doc.id::text || '|' || v_initial_payment_date::text || '|' ||
            v_initial_payment_amount::text || '|' || coalesce(v_clean_pay_ref, '') || '|initial_confirmation',
            'UTF8'
          )
        ),
        'hex'
      );

      v_tx_description := case
        when v_clean_inv_num is not null then
          case
            when v_initial_payment_amount < v_clean_total then
              'Partial payment #1 for Invoice #' || v_clean_inv_num || ' (' || v_doc.file_name || ')'
            else
              'Payment for Invoice #' || v_clean_inv_num || ' (' || v_doc.file_name || ')'
          end
        else
          case
            when v_initial_payment_amount < v_clean_total then
              'Partial invoice payment #1 (' || v_doc.file_name || ')'
            else
              'Invoice payment (' || v_doc.file_name || ')'
          end
      end;

      if v_clean_pay_ref is not null then
        v_tx_description := v_tx_description || ' [Ref: ' || v_clean_pay_ref || ']';
      end if;

      insert into public.invoice_payments (
        document_id, client_id, payment_amount, payment_date,
        payment_reference, payment_note, idempotency_key, request_fingerprint, created_by
      ) values (
        v_doc.id, v_doc.client_id, v_initial_payment_amount, v_initial_payment_date,
        v_clean_pay_ref, 'Recorded on invoice confirmation', v_confirm_idem_key, v_confirm_fingerprint, auth.uid()
      )
      returning id into v_payment_id;

      insert into public.transactions (
        client_id, created_by, type, amount, category, merchant, description,
        transaction_date, status, receipt_document_id, invoice_payment_id,
        verified_by, verified_at
      ) values (
        v_doc.client_id, auth.uid(), p_type, v_initial_payment_amount, trim(p_category),
        trim(p_merchant), v_tx_description,
        v_initial_payment_date, 'recorded', v_doc.id, v_payment_id, null, null
      )
      returning id into v_tx_id;

      update public.invoice_payments
      set transaction_id = v_tx_id
      where id = v_payment_id;

      v_created_tx := true;
    end if;

    -- Derive final invoice payment_status, amount_paid, and balance_due strictly
    -- from actual recorded rows in `public.invoice_payments`.
    v_summary := public.recompute_invoice_payment_summary(v_doc.id, v_zero_payment_status);
    v_payment_status := v_summary ->> 'payment_status';
    v_amount_paid := (v_summary ->> 'amount_paid')::numeric(12, 2);
    v_balance_due := (v_summary ->> 'balance_due')::numeric(12, 2);

    if v_payment_id is not null then
      insert into public.audit_logs (actor_id, target_client_id, action, entity_type, entity_id, metadata)
      values (
        auth.uid(),
        v_doc.client_id,
        'invoice_payment_recorded',
        'document',
        v_doc.id,
        jsonb_build_object(
          'file_name', v_doc.file_name,
          'invoice_number', v_clean_inv_num,
          'issue_date', v_effective_issue_date,
          'payment_id', v_payment_id,
          'payment_amount', v_initial_payment_amount,
          'payment_date', v_initial_payment_date,
          'payment_reference', v_clean_pay_ref,
          'idempotency_key', v_confirm_idem_key,
          'cumulative_amount_paid', v_amount_paid,
          'balance_due', v_balance_due,
          'payment_status', v_payment_status,
          'transaction_id', v_tx_id,
          'recorded_on_confirmation', true
        )
      );
    end if;
  else
    -- Existing receipt / T4 / statement / other workflow remains 100% UNCHANGED:
    -- Enforce strictly ONE transaction per document (`invoice_payment_id IS NULL`).
    v_tx_description := case
      when v_item_count > 0 then 'Confirmed from ' || v_doc.file_name || ' (' || v_item_count || ' line items)'
      else 'Confirmed from ' || v_doc.file_name
    end;

    select t.id, t.status into v_tx_id, v_tx_status
    from public.transactions t
    where t.receipt_document_id = v_doc.id
      and t.client_id = v_doc.client_id
      and t.invoice_payment_id is null
    order by (t.status = 'verified') desc, t.created_at asc
    limit 1
    for update;

    if v_tx_id is not null then
      -- Existing verified transaction: reuse untouched (never overwrite CPA verification)
      if v_tx_status = 'recorded' and coalesce(p_create_recorded_transaction, true) then
        update public.transactions
        set
          type = p_type,
          amount = v_clean_total,
          category = trim(p_category),
          merchant = trim(p_merchant),
          description = v_tx_description,
          transaction_date = p_date,
          updated_at = now()
        where id = v_tx_id
          and status = 'recorded';
        v_updated_tx := true;
      end if;
    elsif coalesce(p_create_recorded_transaction, true) then
      insert into public.transactions (
        client_id, created_by, type, amount, category, merchant, description,
        transaction_date, status, receipt_document_id, invoice_payment_id,
        verified_by, verified_at
      ) values (
        v_doc.client_id, auth.uid(), p_type, v_clean_total, trim(p_category),
        trim(p_merchant), v_tx_description,
        p_date, 'recorded', v_doc.id, null, null, null
      ) returning id into v_tx_id;
      v_created_tx := true;
    end if;
  end if;

  -- Transition document status atomically to `'Client Confirmed'`
  update public.documents
  set
    status = 'Client Confirmed',
    updated_at = now()
  where id = v_doc.id;

  return jsonb_build_object(
    'document_id', v_doc.id,
    'document_type', v_effective_doc_type,
    'extraction_id', v_ext.id,
    'issue_date', v_effective_issue_date,
    'payment_id', v_payment_id,
    'payment_date', v_initial_payment_date,
    'payment_reference', v_clean_pay_ref,
    'payment_status', v_payment_status,
    'amount_paid', v_amount_paid,
    'balance_due', v_balance_due,
    'linked_transaction_id', v_tx_id,
    'created_transaction', v_created_tx,
    'updated_transaction', v_updated_tx,
    'status', 'Client Confirmed'
  );
end;
$$;

revoke all on function public.confirm_client_document_extraction(
  uuid, text, date, numeric, text, text, numeric, numeric, boolean,
  numeric, numeric, jsonb, text, jsonb,
  text, text, text, date, date, text, numeric, numeric, date, text
) from public, anon;

grant execute on function public.confirm_client_document_extraction(
  uuid, text, date, numeric, text, text, numeric, numeric, boolean,
  numeric, numeric, jsonb, text, jsonb,
  text, text, text, date, date, text, numeric, numeric, date, text
) to authenticated, service_role;

-- ==============================================================================
-- 7. Explicit Multi-Payment Recording RPC (`SECURITY DEFINER`)
--    `public.record_invoice_payment(...)`
--
--    Guarantees:
--      - Owning client ONLY (`auth.uid() = documents.client_id`).
--      - Strictly BLOCKS professionally verified (`Confirmed`) invoices,
--        CPA-reviewed extractions, or invoices linked to any `verified` tx.
--      - Supports multiple partial payments against one invoice without ever
--        overwriting previous payments or previous ledger transactions.
--      - Derives `payment_status` strictly from cumulative recorded payments
--        (`'partially_paid'` when `0 < total_paid < invoice_total`;
--         `'paid'` when `total_paid = invoice_total`). Never accepts a
--        caller-supplied status that could contradict the balance.
--      - Prevents total payments from exceeding the invoice amount.
--      - Enforces secure idempotency via required `p_idempotency_key` +
--        `(document_id, idempotency_key)` uniqueness + SHA-256 payload
--        fingerprint check:
--          * Exact retry -> returns original payment & balances cleanly
--            (`idempotent_replay = true`, zero duplicates).
--          * Conflicting payload on same key -> raises error.
-- ==============================================================================
drop function if exists public.record_invoice_payment(uuid, date, numeric, text, text);
drop function if exists public.record_invoice_payment(uuid, date, numeric, text, text, text);

create or replace function public.record_invoice_payment(
  p_document_id uuid,
  p_payment_date date,
  p_payment_amount numeric(12, 2),
  p_idempotency_key text,
  p_payment_reference text default null,
  p_payment_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_doc public.documents%rowtype;
  v_ext public.document_extractions%rowtype;
  v_existing_payment public.invoice_payments%rowtype;
  v_clean_key text;
  v_clean_ref text;
  v_clean_note text;
  v_clean_amount numeric(12, 2);
  v_fingerprint text;
  v_invoice_total numeric(12, 2);
  v_current_paid numeric(12, 2);
  v_existing_count integer;
  v_next_paid numeric(12, 2);
  v_next_balance numeric(12, 2);
  v_next_status text;
  v_payment_seq integer;
  v_payment_id uuid;
  v_tx_id uuid;
  v_tx_type text;
  v_tx_category text;
  v_tx_merchant text;
  v_tx_description text;
  v_summary jsonb;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;

  if p_payment_date is null then
    raise exception 'Payment date is required.';
  end if;

  if p_payment_amount is null or round(p_payment_amount, 2) <= 0 then
    raise exception 'Payment amount must be greater than zero.';
  end if;

  v_clean_key := trim(coalesce(p_idempotency_key, ''));
  if char_length(v_clean_key) < 8 or char_length(v_clean_key) > 128 then
    raise exception 'A valid idempotency key (8 to 128 characters) is required to prevent duplicate payment submissions.';
  end if;

  v_clean_ref := nullif(trim(coalesce(p_payment_reference, '')), '');
  if v_clean_ref is not null and char_length(v_clean_ref) > 120 then
    raise exception 'Payment reference cannot exceed 120 characters.';
  end if;

  v_clean_note := nullif(trim(coalesce(p_payment_note, '')), '');
  if v_clean_note is not null and char_length(v_clean_note) > 300 then
    raise exception 'Payment note cannot exceed 300 characters.';
  end if;

  v_clean_amount := round(p_payment_amount, 2);

  -- Lock parent document row first to serialize ALL concurrent payment attempts
  select * into v_doc
  from public.documents
  where id = p_document_id
  for update;

  if not found then
    raise exception 'Invoice document not found.';
  end if;

  -- Strict ownership check
  if v_doc.client_id <> auth.uid() then
    raise exception 'You are not authorized to record payment for this invoice.';
  end if;

  if v_doc.document_type <> 'invoice' then
    raise exception 'Explicit invoice payment recording is only available for Invoice documents.';
  end if;

  -- Strictly block ordinary clients from modifying professionally verified invoices
  if v_doc.status = 'Confirmed' then
    raise exception 'Professionally verified (Confirmed) invoices are locked and cannot be modified by clients.';
  end if;

  if v_doc.status <> 'Client Confirmed' then
    raise exception 'Confirm the invoice details before recording payment (current status: %).', v_doc.status;
  end if;

  -- Lock extraction row and block CPA-reviewed extractions
  select * into v_ext
  from public.document_extractions
  where document_id = v_doc.id
    and client_id = v_doc.client_id
  for update;

  if not found then
    raise exception 'No extraction record exists for this invoice.';
  end if;

  if v_ext.reviewed_at is not null or v_ext.confirmed_transaction_id is not null then
    raise exception 'This invoice extraction is locked after CPA verification and cannot be modified by clients.';
  end if;

  -- Lock all existing linked transactions and strictly block if ANY is CPA-verified
  perform 1
  from public.transactions t
  where t.receipt_document_id = v_doc.id
    and t.client_id = v_doc.client_id
  for update;

  if exists (
    select 1
    from public.transactions t
    where t.receipt_document_id = v_doc.id
      and t.client_id = v_doc.client_id
      and t.status = 'verified'
  ) then
    raise exception 'This invoice is linked to a professionally verified transaction and cannot be modified by clients.';
  end if;

  -- Lock existing invoice_payments rows for this invoice
  perform 1
  from public.invoice_payments p
  where p.document_id = v_doc.id
  for update;

  -- Compute deterministic SHA-256 request fingerprint for idempotency verification
  v_fingerprint := encode(
    sha256(
      convert_to(
        v_doc.id::text || '|' || p_payment_date::text || '|' ||
        v_clean_amount::text || '|' || coalesce(v_clean_ref, '') || '|' ||
        coalesce(v_clean_note, ''),
        'UTF8'
      )
    ),
    'hex'
  );

  -- Check idempotency key AFTER authorization & locking
  select * into v_existing_payment
  from public.invoice_payments p
  where p.document_id = v_doc.id
    and p.idempotency_key = v_clean_key;

  if found then
    if v_existing_payment.request_fingerprint <> v_fingerprint then
      raise exception
        'Idempotency key (%) was already used for this invoice with different payment details. Provide a new idempotency key for a distinct payment.',
        v_clean_key;
    end if;

    -- Safe idempotent replay: return existing payment & current derived balances
    select
      coalesce(round(sum(p.payment_amount), 2), 0.00),
      count(*)
    into v_current_paid, v_existing_count
    from public.invoice_payments p
    where p.document_id = v_doc.id;

    v_invoice_total := round(coalesce(v_ext.suggested_amount, v_current_paid), 2);
    v_next_balance := greatest(round(v_invoice_total - v_current_paid, 2), 0.00);
    v_next_status := case
      when v_current_paid = 0 then coalesce(v_ext.payment_status, 'unpaid')
      when v_next_balance = 0 then 'paid'
      else 'partially_paid'
    end;

    return jsonb_build_object(
      'document_id', v_doc.id,
      'extraction_id', v_ext.id,
      'payment_id', v_existing_payment.id,
      'transaction_id', v_existing_payment.transaction_id,
      'payment_amount', v_existing_payment.payment_amount,
      'payment_date', v_existing_payment.payment_date,
      'payment_reference', v_existing_payment.payment_reference,
      'idempotency_key', v_existing_payment.idempotency_key,
      'payment_status', v_next_status,
      'amount_paid', v_current_paid,
      'cumulative_amount_paid', v_current_paid,
      'balance_due', v_next_balance,
      'payment_count', v_existing_count,
      'idempotent_replay', true,
      'created_payment', false,
      'created_transaction', false
    );
  end if;

  -- Guard against legacy pre-migration linked transaction without an invoice_payments row
  if exists (
    select 1
    from public.transactions t
    where t.receipt_document_id = v_doc.id
      and t.client_id = v_doc.client_id
      and t.invoice_payment_id is null
  ) then
    raise exception 'This invoice still has a legacy linked transaction from before multi-payment tracking. Reconcile the invoice first via reconcile_confirmed_invoice_record before recording new payments.';
  end if;

  v_invoice_total := round(coalesce(v_ext.suggested_amount, 0), 2);
  if v_invoice_total <= 0 then
    raise exception 'Invoice total amount must be greater than zero before recording payments.';
  end if;

  select
    coalesce(round(sum(p.payment_amount), 2), 0.00),
    count(*)
  into v_current_paid, v_existing_count
  from public.invoice_payments p
  where p.document_id = v_doc.id;

  if v_current_paid >= v_invoice_total then
    raise exception
      'This invoice is already paid in full (cumulative paid: %, invoice total: %).',
      v_current_paid,
      v_invoice_total;
  end if;

  v_next_paid := round(v_current_paid + v_clean_amount, 2);
  if v_next_paid > v_invoice_total then
    raise exception
      'Payment of % plus previously recorded payments (%) equals %, which exceeds invoice total (%) by %.',
      v_clean_amount,
      v_current_paid,
      v_next_paid,
      v_invoice_total,
      round(v_next_paid - v_invoice_total, 2);
  end if;

  v_payment_seq := v_existing_count + 1;
  v_next_balance := round(v_invoice_total - v_next_paid, 2);
  v_next_status := case
    when v_next_balance = 0 then 'paid'
    else 'partially_paid'
  end;

  v_tx_type := coalesce(v_ext.suggested_transaction_type, 'expense');
  v_tx_category := coalesce(nullif(trim(v_ext.suggested_category), ''), 'Other Expense');
  v_tx_merchant := coalesce(nullif(trim(v_ext.suggested_merchant), ''), v_doc.file_name);

  v_tx_description := case
    when nullif(trim(v_ext.invoice_number), '') is not null then
      case
        when v_next_balance > 0 or v_payment_seq > 1 then
          'Payment #' || v_payment_seq || ' for Invoice #' || trim(v_ext.invoice_number) || ' (' || v_doc.file_name || ')'
        else
          'Payment for Invoice #' || trim(v_ext.invoice_number) || ' (' || v_doc.file_name || ')'
      end
    else
      case
        when v_next_balance > 0 or v_payment_seq > 1 then
          'Invoice payment #' || v_payment_seq || ' (' || v_doc.file_name || ')'
        else
          'Invoice payment (' || v_doc.file_name || ')'
      end
  end;

  if v_clean_ref is not null then
    v_tx_description := v_tx_description || ' [Ref: ' || v_clean_ref || ']';
  end if;

  if v_clean_note is not null then
    v_tx_description := v_tx_description || ' — ' || left(v_clean_note, 160);
  end if;

  -- 1. Store this payment separately in `public.invoice_payments` (never overwrites prior payments)
  insert into public.invoice_payments (
    document_id, client_id, payment_amount, payment_date,
    payment_reference, payment_note, idempotency_key, request_fingerprint, created_by
  ) values (
    v_doc.id, v_doc.client_id, v_clean_amount, p_payment_date,
    v_clean_ref, v_clean_note, v_clean_key, v_fingerprint, auth.uid()
  )
  returning id into v_payment_id;

  -- 2. Create a separate `'recorded'` ledger transaction linked 1-to-1 to this payment
  insert into public.transactions (
    client_id, created_by, type, amount, category, merchant, description,
    transaction_date, status, receipt_document_id, invoice_payment_id,
    verified_by, verified_at
  ) values (
    v_doc.client_id, auth.uid(), v_tx_type, v_clean_amount, v_tx_category,
    v_tx_merchant, v_tx_description,
    p_payment_date, 'recorded', v_doc.id, v_payment_id, null, null
  )
  returning id into v_tx_id;

  update public.invoice_payments
  set transaction_id = v_tx_id
  where id = v_payment_id;

  -- 3. Derive & persist authoritative cumulative amount_paid, balance_due, and payment_status
  v_summary := public.recompute_invoice_payment_summary(v_doc.id, 'unpaid');
  v_next_status := v_summary ->> 'payment_status';
  v_next_paid := (v_summary ->> 'amount_paid')::numeric(12, 2);
  v_next_balance := (v_summary ->> 'balance_due')::numeric(12, 2);

  -- 4. Append immutable audit log entry
  insert into public.audit_logs (actor_id, target_client_id, action, entity_type, entity_id, metadata)
  values (
    auth.uid(),
    v_doc.client_id,
    'invoice_payment_recorded',
    'document',
    v_doc.id,
    jsonb_build_object(
      'file_name', v_doc.file_name,
      'invoice_number', v_ext.invoice_number,
      'payment_id', v_payment_id,
      'payment_number', v_payment_seq,
      'payment_amount', v_clean_amount,
      'payment_date', p_payment_date,
      'payment_reference', v_clean_ref,
      'idempotency_key', v_clean_key,
      'cumulative_amount_paid', v_next_paid,
      'balance_due', v_next_balance,
      'payment_status', v_next_status,
      'transaction_id', v_tx_id
    )
  );

  return jsonb_build_object(
    'document_id', v_doc.id,
    'extraction_id', v_ext.id,
    'payment_id', v_payment_id,
    'transaction_id', v_tx_id,
    'payment_number', v_payment_seq,
    'payment_amount', v_clean_amount,
    'payment_date', p_payment_date,
    'payment_reference', v_clean_ref,
    'idempotency_key', v_clean_key,
    'payment_status', v_next_status,
    'amount_paid', v_next_paid,
    'cumulative_amount_paid', v_next_paid,
    'balance_due', v_next_balance,
    'payment_count', v_payment_seq,
    'idempotent_replay', false,
    'created_payment', true,
    'created_transaction', true
  );
end;
$$;

revoke all on function public.record_invoice_payment(uuid, date, numeric, text, text, text) from public, anon;
grant execute on function public.record_invoice_payment(uuid, date, numeric, text, text, text) to authenticated, service_role;

-- ==============================================================================
-- 8. Safe, Explicit, Opt-In Reconciliation RPC (`SECURITY DEFINER`)
--    Designed strictly for already-confirmed legacy invoices (e.g., an unpaid
--    invoice previously saved as a Receipt with a premature unverified expense).
--
--    Safety Guarantees:
--      - NEVER runs automatically during migration.
--      - Owning client ONLY (`auth.uid() = documents.client_id`).
--      - Strictly BLOCKS CPA-verified `'Confirmed'` documents, CPA-reviewed
--        extractions, or ANY document linked to a professionally `verified` tx.
--      - Strictly BLOCKS reconciling an invoice that already has recorded
--        payments in `public.invoice_payments` (prevents erasing payment history).
--      - Accepts ONLY `'unpaid'` or `'unknown'` (with `amount_paid = 0`) so
--        reconciled obligations never hold contradictory payment balances; after
--        reconciling as unpaid, clients record actual partial/full payments via
--        `record_invoice_payment(...)`.
-- ==============================================================================
create or replace function public.reconcile_confirmed_invoice_record(
  p_document_id uuid,
  p_invoice_number text default null,
  p_customer_name text default null,
  p_issue_date date default null,
  p_due_date date default null,
  p_payment_status text default 'unpaid',
  p_amount_paid numeric(12, 2) default 0,
  p_linked_tx_action text default 'unlink_keep'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_doc public.documents%rowtype;
  v_ext public.document_extractions%rowtype;
  v_legacy_tx_ids uuid[] := array[]::uuid[];
  v_legacy_tx_count integer := 0;
  v_first_tx_amount numeric(12, 2) := null;
  v_invoice_total numeric(12, 2);
  v_summary jsonb;
  v_tx_result text := 'none';
begin
  if auth.uid() is null then
    raise exception 'Authentication required.';
  end if;

  -- Enforce non-contradictory reconciliation state: zero recorded payments means
  -- only `'unpaid'` or `'unknown'` with zero amount paid is valid.
  if p_payment_status not in ('unpaid', 'unknown') then
    raise exception 'Reconciliation payment_status must be unpaid or unknown when no recorded invoice payments exist. Reconcile as unpaid first, then record actual payments via record_invoice_payment.';
  end if;

  if p_amount_paid is not null and round(p_amount_paid, 2) <> 0 then
    raise exception 'Contradictory reconciliation state: amount_paid must be 0 when reconciling an invoice without recorded payment entries.';
  end if;

  if p_linked_tx_action not in ('unlink_keep', 'remove_recorded_unpaid') then
    raise exception 'Invalid linked transaction action (%). Use unlink_keep or remove_recorded_unpaid.', p_linked_tx_action;
  end if;

  if p_linked_tx_action = 'remove_recorded_unpaid' and p_payment_status <> 'unpaid' then
    raise exception 'Removing a linked recorded transaction is only allowed when reconciling an invoice as unpaid.';
  end if;

  select * into v_doc from public.documents where id = p_document_id for update;
  if not found then
    raise exception 'Document not found.';
  end if;

  if v_doc.client_id <> auth.uid() then
    raise exception 'You are not authorized to reconcile this document.';
  end if;

  if v_doc.status = 'Confirmed' then
    raise exception 'CPA-verified Confirmed documents cannot be reconciled by clients. Contact your assigned CPA.';
  end if;

  if v_doc.status <> 'Client Confirmed' then
    raise exception 'Reconciliation is only needed for already Client Confirmed documents (current status: %).', v_doc.status;
  end if;

  select * into v_ext
  from public.document_extractions
  where document_id = v_doc.id and client_id = v_doc.client_id
  for update;

  if not found then
    raise exception 'No extraction record exists for this document.';
  end if;

  if v_ext.reviewed_at is not null or v_ext.confirmed_transaction_id is not null then
    raise exception 'This extraction is locked after CPA verification and cannot be reconciled by clients.';
  end if;

  -- Lock invoice_payments and refuse to erase recorded payment history
  perform 1 from public.invoice_payments p where p.document_id = v_doc.id for update;
  if exists (select 1 from public.invoice_payments p where p.document_id = v_doc.id) then
    raise exception 'This invoice already has recorded entries in invoice_payments and cannot be reset via legacy reconciliation.';
  end if;

  -- Lock ALL linked transactions and strictly block if ANY is CPA-verified
  perform 1
  from public.transactions t
  where t.receipt_document_id = v_doc.id
    and t.client_id = v_doc.client_id
  for update;

  if exists (
    select 1
    from public.transactions t
    where t.receipt_document_id = v_doc.id
      and t.client_id = v_doc.client_id
      and t.status = 'verified'
  ) then
    raise exception 'This document is linked to a professionally verified transaction and cannot be reconciled, unlinked, or deleted.';
  end if;

  select
    coalesce(array_agg(t.id order by t.created_at asc), array[]::uuid[]),
    count(*),
    min(t.amount)
  into v_legacy_tx_ids, v_legacy_tx_count, v_first_tx_amount
  from public.transactions t
  where t.receipt_document_id = v_doc.id
    and t.client_id = v_doc.client_id
    and t.status = 'recorded'
    and t.invoice_payment_id is null;

  v_invoice_total := round(coalesce(v_ext.suggested_amount, v_first_tx_amount, 0), 2);
  if v_invoice_total <= 0 then
    raise exception 'Invoice total must be greater than zero to reconcile this document.';
  end if;

  -- Reclassify document as `invoice` while preserving status = 'Client Confirmed' and file binding
  update public.documents
  set
    document_type = 'invoice',
    updated_at = now()
  where id = v_doc.id;

  -- Populate invoice metadata while keeping raw_ai_payload, line_items, taxes, and CPA fields intact
  update public.document_extractions
  set
    suggested_amount = coalesce(suggested_amount, v_invoice_total),
    invoice_number = coalesce(nullif(trim(p_invoice_number), ''), invoice_number),
    customer_name = coalesce(nullif(trim(p_customer_name), ''), customer_name),
    issue_date = coalesce(p_issue_date, issue_date, suggested_date),
    due_date = coalesce(p_due_date, due_date),
    updated_at = now()
  where id = v_ext.id;

  -- Derive exact zero-payment balance & status from `public.invoice_payments`
  v_summary := public.recompute_invoice_payment_summary(v_doc.id, p_payment_status);

  -- Explicitly handle premature legacy `recorded` transaction(s) per user's choice
  if v_legacy_tx_count > 0 then
    if p_linked_tx_action = 'remove_recorded_unpaid' then
      delete from public.transactions
      where id = any(v_legacy_tx_ids)
        and client_id = v_doc.client_id
        and status = 'recorded'
        and invoice_payment_id is null;
      v_tx_result := 'removed_recorded_transaction';
    else
      update public.transactions
      set
        receipt_document_id = null,
        updated_at = now()
      where id = any(v_legacy_tx_ids)
        and client_id = v_doc.client_id
        and status = 'recorded'
        and invoice_payment_id is null;
      v_tx_result := 'unlinked_kept_transaction';
    end if;
  end if;

  insert into public.audit_logs (actor_id, target_client_id, action, entity_type, entity_id, metadata)
  values (
    auth.uid(),
    v_doc.client_id,
    'invoice_reconciled',
    'document',
    v_doc.id,
    jsonb_build_object(
      'file_name', v_doc.file_name,
      'previous_document_type', v_doc.document_type,
      'new_document_type', 'invoice',
      'invoice_number', nullif(trim(p_invoice_number), ''),
      'payment_status', v_summary ->> 'payment_status',
      'balance_due', (v_summary ->> 'balance_due')::numeric(12, 2),
      'affected_transaction_ids', v_legacy_tx_ids,
      'affected_transaction_count', v_legacy_tx_count,
      'linked_transaction_action', v_tx_result
    )
  );

  return jsonb_build_object(
    'document_id', v_doc.id,
    'document_type', 'invoice',
    'status', v_doc.status,
    'payment_status', v_summary ->> 'payment_status',
    'amount_paid', (v_summary ->> 'amount_paid')::numeric(12, 2),
    'balance_due', (v_summary ->> 'balance_due')::numeric(12, 2),
    'linked_transaction_result', v_tx_result
  );
end;
$$;

revoke all on function public.reconcile_confirmed_invoice_record(
  uuid, text, text, date, date, text, numeric, text
) from public, anon;

grant execute on function public.reconcile_confirmed_invoice_record(
  uuid, text, text, date, date, text, numeric, text
) to authenticated, service_role;

commit;

-- ==============================================================================
-- Separate Verification & Security Test Script:
--   Run `supabase/tests/20261121_invoice_processing_tests.sql` manually in
--   Supabase SQL Editor (wrapped in BEGIN ... ROLLBACK; commits nothing).
-- ==============================================================================
