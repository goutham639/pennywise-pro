-- ==============================================================================
-- PennyWise Pro — Additive Migration: Itemized Receipt & Invoice Extraction
-- File: supabase/migrations/20261120_itemized_extractions.sql
--
-- Purpose:
--   1. Adds structured, client-editable itemized receipt/invoice columns to
--      `public.document_extractions` while preserving `raw_ai_payload` as the
--      immutable original AI extraction snapshot (schema v3 integrity).
--   2. Extends `public.approve_document_extraction(...)` with optional defaulted
--      parameters so assigned administrators can atomically approve edited
--      itemized details while posting ONE single verified transaction for the
--      receipt's grand total.
--
-- Compatibility:
--   - 100% additive & idempotent on top of `pennywise_schema_v3.sql`.
--   - Preserves all existing RLS policies, triggers, and private Storage rules.
--   - Do NOT auto-apply without reviewing in Supabase SQL Editor.
-- ==============================================================================

begin;

-- 1. Add structured itemized columns to public.document_extractions
alter table public.document_extractions
  add column if not exists suggested_subtotal numeric(12, 2),
  add column if not exists suggested_tax_amount numeric(12, 2),
  add column if not exists suggested_tax_breakdown jsonb not null default '[]'::jsonb,
  add column if not exists suggested_currency text,
  add column if not exists line_items jsonb not null default '[]'::jsonb;

-- 2. Add defensive CHECK constraints idempotently
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_extractions_suggested_subtotal_nonneg'
      and conrelid = 'public.document_extractions'::regclass
  ) then
    alter table public.document_extractions
      add constraint chk_extractions_suggested_subtotal_nonneg
      check (suggested_subtotal is null or suggested_subtotal >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_extractions_suggested_tax_amount_nonneg'
      and conrelid = 'public.document_extractions'::regclass
  ) then
    alter table public.document_extractions
      add constraint chk_extractions_suggested_tax_amount_nonneg
      check (suggested_tax_amount is null or suggested_tax_amount >= 0);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_extractions_tax_breakdown_array'
      and conrelid = 'public.document_extractions'::regclass
  ) then
    alter table public.document_extractions
      add constraint chk_extractions_tax_breakdown_array
      check (jsonb_typeof(suggested_tax_breakdown) = 'array');
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_extractions_line_items_array'
      and conrelid = 'public.document_extractions'::regclass
  ) then
    alter table public.document_extractions
      add constraint chk_extractions_line_items_array
      check (jsonb_typeof(line_items) = 'array');
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'chk_extractions_currency_iso3'
      and conrelid = 'public.document_extractions'::regclass
  ) then
    alter table public.document_extractions
      add constraint chk_extractions_currency_iso3
      check (suggested_currency is null or suggested_currency ~ '^[A-Z]{3}$');
  end if;
end
$$;

-- 3. Backfill existing rows from raw_ai_payload when present (non-destructive)
update public.document_extractions
set
  suggested_subtotal = coalesce(
    suggested_subtotal,
    case
      when (raw_ai_payload -> 'fields' ->> 'subtotal') ~ '^\d+(\.\d+)?$'
      then (raw_ai_payload -> 'fields' ->> 'subtotal')::numeric(12, 2)
      else null
    end
  ),
  suggested_tax_amount = coalesce(
    suggested_tax_amount,
    case
      when (raw_ai_payload -> 'fields' ->> 'tax') ~ '^\d+(\.\d+)?$'
      then (raw_ai_payload -> 'fields' ->> 'tax')::numeric(12, 2)
      else null
    end
  ),
  suggested_currency = coalesce(
    suggested_currency,
    case
      when (raw_ai_payload -> 'fields' ->> 'currency') ~ '^[A-Z]{3}$'
      then raw_ai_payload -> 'fields' ->> 'currency'
      else null
    end
  ),
  suggested_tax_breakdown = case
    when jsonb_array_length(suggested_tax_breakdown) = 0
         and jsonb_typeof(raw_ai_payload -> 'fields' -> 'tax_breakdown') = 'array'
    then raw_ai_payload -> 'fields' -> 'tax_breakdown'
    else suggested_tax_breakdown
  end,
  line_items = case
    when jsonb_array_length(line_items) = 0
         and jsonb_typeof(raw_ai_payload -> 'fields' -> 'line_items') = 'array'
    then raw_ai_payload -> 'fields' -> 'line_items'
    else line_items
  end
where raw_ai_payload ? 'fields';

-- 4. Extend controlled admin verification RPC with optional itemized parameters
--    Drop the prior 9-argument overload inside the same transaction so callers using
--    either 9 or 14 arguments resolve unambiguously.
--    Guarantees AT MOST ONE transaction for the receipt's grand total (never per line item).
drop function if exists public.approve_document_extraction(
  uuid, text, date, numeric, text, text, numeric, numeric, boolean
);

create or replace function public.approve_document_extraction(
  p_document_id uuid,
  p_type text,
  p_date date,
  p_amount numeric(12, 2),
  p_merchant text,
  p_category text,
  p_income numeric(12, 2) default null,
  p_tax_deducted numeric(12, 2) default null,
  p_create_verified_transaction boolean default true,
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
  v_tx_id uuid := null;
  v_ext_id uuid;
  v_item_count integer := 0;
  v_tx_description text;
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

  if p_line_items is not null then
    v_item_count := jsonb_array_length(p_line_items);
  end if;

  v_tx_description := case
    when v_item_count > 0 then 'Confirmed from ' || v_doc.file_name || ' (' || v_item_count || ' line items)'
    else 'Confirmed from ' || v_doc.file_name
  end;

  -- Enforce strictly ONE ledger transaction per receipt/invoice grand total:
  -- If a linked transaction already exists for this document (e.g. client-recorded),
  -- update & verify it instead of inserting a duplicate.
  if p_create_verified_transaction then
    select t.id into v_tx_id
    from public.transactions t
    where t.receipt_document_id = v_doc.id
      and t.client_id = v_doc.client_id
    order by t.created_at asc
    limit 1;

    if v_tx_id is not null then
      update public.transactions
      set
        type = p_type,
        amount = p_amount,
        category = trim(p_category),
        merchant = coalesce(trim(p_merchant), ''),
        description = v_tx_description,
        transaction_date = p_date,
        status = 'verified',
        verified_by = auth.uid(),
        verified_at = now(),
        updated_at = now()
      where id = v_tx_id;
    else
      insert into public.transactions (
        client_id, created_by, type, amount, category, merchant, description,
        transaction_date, status, receipt_document_id, verified_by, verified_at
      ) values (
        v_doc.client_id, auth.uid(), p_type, p_amount, trim(p_category),
        coalesce(trim(p_merchant), ''), v_tx_description,
        p_date, 'verified', v_doc.id, auth.uid(), now()
      ) returning id into v_tx_id;
    end if;
  end if;

  insert into public.document_extractions (
    document_id, client_id, suggested_transaction_type, suggested_date, suggested_amount,
    suggested_merchant, suggested_category, suggested_income, suggested_tax_deducted,
    suggested_subtotal, suggested_tax_amount, suggested_tax_breakdown, suggested_currency, line_items,
    reviewed_by, reviewed_at, confirmed_transaction_id
  ) values (
    v_doc.id, v_doc.client_id, p_type, p_date, p_amount,
    coalesce(trim(p_merchant), ''), trim(p_category), p_income, p_tax_deducted,
    p_subtotal, p_tax_amount, coalesce(p_tax_breakdown, '[]'::jsonb), p_currency, coalesce(p_line_items, '[]'::jsonb),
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
    suggested_subtotal = coalesce(excluded.suggested_subtotal, public.document_extractions.suggested_subtotal),
    suggested_tax_amount = coalesce(excluded.suggested_tax_amount, public.document_extractions.suggested_tax_amount),
    suggested_tax_breakdown = case
      when p_tax_breakdown is not null then excluded.suggested_tax_breakdown
      else public.document_extractions.suggested_tax_breakdown
    end,
    suggested_currency = coalesce(excluded.suggested_currency, public.document_extractions.suggested_currency),
    line_items = case
      when p_line_items is not null then excluded.line_items
      else public.document_extractions.line_items
    end,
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

revoke all on function public.approve_document_extraction(
  uuid, text, date, numeric, text, text, numeric, numeric, boolean,
  numeric, numeric, jsonb, text, jsonb
) from public, anon;

grant execute on function public.approve_document_extraction(
  uuid, text, date, numeric, text, text, numeric, numeric, boolean,
  numeric, numeric, jsonb, text, jsonb
) to authenticated, service_role;

commit;
