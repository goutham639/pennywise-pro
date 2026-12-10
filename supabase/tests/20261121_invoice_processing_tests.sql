-- ==============================================================================
-- PennyWise Pro — Verification & Security Test Script
-- Target Migration: supabase/migrations/20261121_invoice_processing.sql
-- File: supabase/tests/20261121_invoice_processing_tests.sql
--
-- Usage:
--   Run manually in Supabase SQL Editor AFTER applying
--   `supabase/migrations/20261121_invoice_processing.sql`.
--   Wrapped in `BEGIN; ... ROLLBACK;` so ZERO test data is committed and
--   existing production financial records remain completely untouched.
--
-- Coverage:
--   T1:  Unpaid invoice confirmation (zero payments/txs; rejects p_payment_date)
--   T2:  Rejection of contradictory states & missing explicit p_payment_date
--        during initial full/partial confirmation (never defaults to issue_date)
--   T3:  Initial partial payment on confirmation with distinct p_payment_date
--        + completion via record_invoice_payment
--   T4:  Initial full payment on confirmation with distinct p_payment_date
--   T5:  Multiple partial payments stored separately without overwriting prior rows
--   T6:  Overpayment prevention (cumulative total cannot exceed invoice total)
--   T7:  Full payment completion, post-paid lock, and single full payment flow
--   T8:  Idempotency (exact retry replays cleanly; conflicting payloads rejected)
--   T9:  Client ownership (RLS + RPC isolation), protection of CPA-Confirmed /
--        CPA-verified records, and assigned CPA verification workflow
--   T10: Receipt workflow, duplicate-receipt uniqueness, & legacy reconciliation
-- ==============================================================================

begin;

do $$
declare
  v_client_a uuid := gen_random_uuid();
  v_client_b uuid := gen_random_uuid();
  v_admin uuid := gen_random_uuid();

  v_inv_partial_id uuid;
  v_inv_full_id uuid;
  v_inv_bad_id uuid;
  v_inv_init_partial_id uuid;
  v_inv_init_full_id uuid;
  v_rcpt_doc_id uuid;
  v_legacy_inv_id uuid;
  v_cpa_confirmed_inv_id uuid;
  v_verified_tx_inv_id uuid;

  v_res jsonb;
  v_res_replay jsonb;

  v_p1_id uuid;
  v_p1_tx_id uuid;
  v_p1_amount numeric(12, 2);
  v_p1_date date;
  v_p1_ref text;

  v_init_p_id uuid;
  v_init_tx_id uuid;
  v_issue_date date;
  v_pay_date date;
  v_tx_date date;
  v_pay_ref text;
  v_tx_status text;
  v_tx_verified_by uuid;

  v_tx_count integer;
  v_pay_count integer;
  v_doc_type text;
  v_pay_status text;
  v_amt_paid numeric(12, 2);
  v_bal_due numeric(12, 2);
  v_blocked boolean;
begin
  -- --------------------------------------------------------------------------
  -- Seed isolated test users, admin assignment, private Storage objects & docs
  -- --------------------------------------------------------------------------
  insert into auth.users (id, email, raw_user_meta_data, aud, role) values
    (v_client_a, 'client_inv_test_a@test.ca', '{"full_name":"Client A"}', 'authenticated', 'authenticated'),
    (v_client_b, 'client_inv_test_b@test.ca', '{"full_name":"Client B"}', 'authenticated', 'authenticated'),
    (v_admin, 'admin_inv_test@test.ca', '{"full_name":"CPA Admin"}', 'authenticated', 'authenticated');

  update public.profiles set role = 'admin' where id = v_admin;
  insert into public.client_admin_assignments (client_id, admin_id, active)
  values (v_client_a, v_admin, true);

  insert into storage.objects (bucket_id, name, owner) values
    ('financial-documents', v_client_a::text || '/InvoicePartial.pdf', v_client_a),
    ('financial-documents', v_client_a::text || '/InvoiceFull.pdf', v_client_a),
    ('financial-documents', v_client_a::text || '/InvoiceBad.pdf', v_client_a),
    ('financial-documents', v_client_a::text || '/InvoiceInitPartial.pdf', v_client_a),
    ('financial-documents', v_client_a::text || '/InvoiceInitFull.pdf', v_client_a),
    ('financial-documents', v_client_a::text || '/Receipt.pdf', v_client_a),
    ('financial-documents', v_client_a::text || '/LegacyInvoice.pdf', v_client_a),
    ('financial-documents', v_client_a::text || '/CpaConfirmedInvoice.pdf', v_client_a),
    ('financial-documents', v_client_a::text || '/VerifiedTxInvoice.pdf', v_client_a);

  -- Doc 1: Unpaid Invoice ($508.50) for multi-partial-payment + overpayment + idempotency tests
  insert into public.documents (client_id, uploaded_by, file_name, storage_path, mime_type, file_size_bytes, document_type, status)
  values (v_client_a, v_client_a, 'InvoicePartial.pdf', v_client_a::text || '/InvoicePartial.pdf', 'application/pdf', 2048, 'invoice', 'Review Required')
  returning id into v_inv_partial_id;
  insert into public.document_extractions (document_id, client_id, suggested_transaction_type, suggested_date, suggested_amount, suggested_merchant, suggested_category, raw_ai_payload)
  values (v_inv_partial_id, v_client_a, 'expense', date '2026-11-01', 508.50, 'Cedar North IT Services Inc.', 'Professional Fees', '{"invoice":true}'::jsonb);

  -- Doc 2: Unpaid Invoice ($300.00) for single full-payment flow
  insert into public.documents (client_id, uploaded_by, file_name, storage_path, mime_type, file_size_bytes, document_type, status)
  values (v_client_a, v_client_a, 'InvoiceFull.pdf', v_client_a::text || '/InvoiceFull.pdf', 'application/pdf', 2048, 'invoice', 'Review Required')
  returning id into v_inv_full_id;
  insert into public.document_extractions (document_id, client_id, suggested_transaction_type, suggested_date, suggested_amount, suggested_merchant, suggested_category)
  values (v_inv_full_id, v_client_a, 'expense', date '2026-11-03', 300.00, 'Northstar Design Co.', 'Advertising & Marketing');

  -- Doc 3: Invoice ($200.00) kept in Review Required for negative validation & cross-client confirm checks
  insert into public.documents (client_id, uploaded_by, file_name, storage_path, mime_type, file_size_bytes, document_type, status)
  values (v_client_a, v_client_a, 'InvoiceBad.pdf', v_client_a::text || '/InvoiceBad.pdf', 'application/pdf', 1024, 'invoice', 'Review Required')
  returning id into v_inv_bad_id;
  insert into public.document_extractions (document_id, client_id, suggested_transaction_type, suggested_date, suggested_amount, suggested_merchant, suggested_category)
  values (v_inv_bad_id, v_client_a, 'expense', date '2026-11-04', 200.00, 'Acme Legal', 'Professional Fees');

  -- Doc 4: Invoice ($508.50) for initial partial payment during confirmation with distinct payment_date
  insert into public.documents (client_id, uploaded_by, file_name, storage_path, mime_type, file_size_bytes, document_type, status)
  values (v_client_a, v_client_a, 'InvoiceInitPartial.pdf', v_client_a::text || '/InvoiceInitPartial.pdf', 'application/pdf', 2048, 'invoice', 'Review Required')
  returning id into v_inv_init_partial_id;
  insert into public.document_extractions (document_id, client_id, suggested_transaction_type, suggested_date, suggested_amount, suggested_merchant, suggested_category)
  values (v_inv_init_partial_id, v_client_a, 'expense', date '2026-11-01', 508.50, 'Boreal Cloud Inc.', 'Software & Subscriptions');

  -- Doc 5: Invoice ($250.00) for initial full payment during confirmation with distinct payment_date
  insert into public.documents (client_id, uploaded_by, file_name, storage_path, mime_type, file_size_bytes, document_type, status)
  values (v_client_a, v_client_a, 'InvoiceInitFull.pdf', v_client_a::text || '/InvoiceInitFull.pdf', 'application/pdf', 2048, 'invoice', 'Review Required')
  returning id into v_inv_init_full_id;
  insert into public.document_extractions (document_id, client_id, suggested_transaction_type, suggested_date, suggested_amount, suggested_merchant, suggested_category)
  values (v_inv_init_full_id, v_client_a, 'expense', date '2026-11-02', 250.00, 'Summit Advisory LLP', 'Professional Fees');

  -- Doc 6: Standard Receipt ($45.20) to verify unchanged receipt workflow
  insert into public.documents (client_id, uploaded_by, file_name, storage_path, mime_type, file_size_bytes, document_type, status)
  values (v_client_a, v_client_a, 'Receipt.pdf', v_client_a::text || '/Receipt.pdf', 'application/pdf', 1024, 'receipt', 'Review Required')
  returning id into v_rcpt_doc_id;
  insert into public.document_extractions (document_id, client_id, suggested_transaction_type, suggested_date, suggested_amount, suggested_merchant, suggested_category)
  values (v_rcpt_doc_id, v_client_a, 'expense', date '2026-11-02', 45.20, 'Staples', 'Office Supplies');

  -- Doc 7: Legacy misclassified Client Confirmed Invoice (saved as Receipt with $508.50 recorded tx)
  insert into public.documents (client_id, uploaded_by, file_name, storage_path, mime_type, file_size_bytes, document_type, status)
  values (v_client_a, v_client_a, 'LegacyInvoice.pdf', v_client_a::text || '/LegacyInvoice.pdf', 'application/pdf', 2048, 'receipt', 'Client Confirmed')
  returning id into v_legacy_inv_id;
  insert into public.document_extractions (document_id, client_id, suggested_transaction_type, suggested_date, suggested_amount, suggested_merchant, suggested_category, raw_ai_payload)
  values (v_legacy_inv_id, v_client_a, 'expense', date '2026-11-01', 508.50, 'Cedar North IT Services Inc.', 'Professional Fees', '{"legacy":true}'::jsonb);
  insert into public.transactions (client_id, created_by, type, amount, category, merchant, description, transaction_date, status, receipt_document_id)
  values (v_client_a, v_client_a, 'expense', 508.50, 'Professional Fees', 'Cedar North IT Services Inc.', 'Confirmed from LegacyInvoice.pdf', date '2026-11-01', 'recorded', v_legacy_inv_id);

  -- Doc 8: Professionally verified (CPA Confirmed) Invoice
  insert into public.documents (client_id, uploaded_by, file_name, storage_path, mime_type, file_size_bytes, document_type, status)
  values (v_client_a, v_client_a, 'CpaConfirmedInvoice.pdf', v_client_a::text || '/CpaConfirmedInvoice.pdf', 'application/pdf', 2048, 'invoice', 'Confirmed')
  returning id into v_cpa_confirmed_inv_id;
  insert into public.document_extractions (document_id, client_id, suggested_transaction_type, suggested_date, suggested_amount, suggested_merchant, suggested_category, payment_status, amount_paid, balance_due, reviewed_by, reviewed_at)
  values (v_cpa_confirmed_inv_id, v_client_a, 'expense', date '2026-11-01', 400.00, 'CPA Verified Vendor', 'Professional Fees', 'unpaid', 0.00, 400.00, v_admin, now());

  -- Doc 9: Client Confirmed Invoice linked to a CPA-verified transaction
  insert into public.documents (client_id, uploaded_by, file_name, storage_path, mime_type, file_size_bytes, document_type, status)
  values (v_client_a, v_client_a, 'VerifiedTxInvoice.pdf', v_client_a::text || '/VerifiedTxInvoice.pdf', 'application/pdf', 2048, 'invoice', 'Client Confirmed')
  returning id into v_verified_tx_inv_id;
  insert into public.document_extractions (document_id, client_id, suggested_transaction_type, suggested_date, suggested_amount, suggested_merchant, suggested_category, payment_status, amount_paid, balance_due)
  values (v_verified_tx_inv_id, v_client_a, 'expense', date '2026-11-01', 508.50, 'Cedar North IT Services Inc.', 'Professional Fees', 'unpaid', 0.00, 508.50);
  insert into public.transactions (client_id, created_by, type, amount, category, merchant, description, transaction_date, status, receipt_document_id, verified_by, verified_at)
  values (v_client_a, v_admin, 'expense', 508.50, 'Professional Fees', 'Cedar North IT Services Inc.', 'CPA verified', date '2026-11-01', 'verified', v_verified_tx_inv_id, v_admin, now());

  -- Switch execution context to Client A
  set local role authenticated;
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', v_client_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_client_a::text)::text, true);

  -- ==========================================================================
  -- T1: Unpaid invoice confirmation (zero payments, zero transactions; rejects p_payment_date)
  -- ==========================================================================
  -- T1a: Reject supplying p_payment_date when confirming an invoice as unpaid
  v_blocked := false;
  begin
    perform public.confirm_client_document_extraction(
      v_inv_partial_id, 'expense', date '2026-11-01', 508.50, 'Cedar North IT Services Inc.', 'Professional Fees',
      null, null, false, 450.00, 58.50, '[{"label":"ON HST","rate_percent":13,"amount":58.50}]'::jsonb, 'CAD', '[]'::jsonb,
      'invoice', 'INV-2026-104', 'Maple Leaf Studio', date '2026-11-01', date '2026-12-01', 'unpaid', 0.00, 508.50,
      date '2026-11-05', null
    );
  exception when others then v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL T1a: Unpaid invoice confirmation accepted a non-null p_payment_date';
  end if;

  -- T1b: Valid unpaid invoice confirmation creates ZERO payments & ZERO transactions
  v_res := public.confirm_client_document_extraction(
    v_inv_partial_id, 'expense', date '2026-11-01', 508.50, 'Cedar North IT Services Inc.', 'Professional Fees',
    null, null, true, 450.00, 58.50, '[{"label":"ON HST","rate_percent":13,"amount":58.50}]'::jsonb, 'CAD', '[]'::jsonb,
    'invoice', 'INV-2026-104', 'Maple Leaf Studio', date '2026-11-01', date '2026-12-01', 'unpaid', 0.00, 508.50,
    null, null
  );
  select count(*) into v_tx_count from public.transactions where receipt_document_id = v_inv_partial_id;
  select count(*) into v_pay_count from public.invoice_payments where document_id = v_inv_partial_id;
  select issue_date, payment_status, amount_paid, balance_due
  into v_issue_date, v_pay_status, v_amt_paid, v_bal_due
  from public.document_extractions where document_id = v_inv_partial_id;

  if v_tx_count <> 0 or v_pay_count <> 0
     or v_issue_date <> date '2026-11-01'
     or v_pay_status <> 'unpaid'
     or v_amt_paid <> 0.00
     or v_bal_due <> 508.50
     or (v_res ->> 'payment_date') is not null then
    raise exception 'FAIL T1b: Unpaid invoice state invalid (res=%, tx=%, pay=%)', v_res, v_tx_count, v_pay_count;
  end if;

  -- ==========================================================================
  -- T2: Contradictory balances & missing explicit p_payment_date are REJECTED
  -- ==========================================================================
  -- T2a: unpaid with non-zero amount_paid
  v_blocked := false;
  begin
    perform public.confirm_client_document_extraction(
      v_inv_bad_id, 'expense', date '2026-11-04', 200.00, 'Acme Legal', 'Professional Fees',
      null, null, false, null, null, null, 'CAD', null,
      'invoice', 'INV-BAD-1', null, date '2026-11-04', null, 'unpaid', 50.00, 150.00, null, null
    );
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T2a: Contradictory unpaid + amount_paid > 0 was accepted'; end if;

  -- T2b: paid with non-zero balance_due
  v_blocked := false;
  begin
    perform public.confirm_client_document_extraction(
      v_inv_bad_id, 'expense', date '2026-11-04', 200.00, 'Acme Legal', 'Professional Fees',
      null, null, true, null, null, null, 'CAD', null,
      'invoice', 'INV-BAD-2', null, date '2026-11-04', null, 'paid', 200.00, 25.00, date '2026-11-06', null
    );
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T2b: Contradictory paid + balance_due > 0 was accepted'; end if;

  -- T2c: paid without enabling actual payment transaction
  v_blocked := false;
  begin
    perform public.confirm_client_document_extraction(
      v_inv_bad_id, 'expense', date '2026-11-04', 200.00, 'Acme Legal', 'Professional Fees',
      null, null, false, null, null, null, 'CAD', null,
      'invoice', 'INV-BAD-3', null, date '2026-11-04', null, 'paid', 200.00, 0.00, date '2026-11-06', null
    );
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T2c: Claimed paid without recording actual payment was accepted'; end if;

  -- T2d: partially_paid with amount_paid = 0
  v_blocked := false;
  begin
    perform public.confirm_client_document_extraction(
      v_inv_bad_id, 'expense', date '2026-11-04', 200.00, 'Acme Legal', 'Professional Fees',
      null, null, true, null, null, null, 'CAD', null,
      'invoice', 'INV-BAD-4', null, date '2026-11-04', null, 'partially_paid', 0.00, 200.00, date '2026-11-06', null
    );
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T2d: Contradictory partially_paid with 0 paid was accepted'; end if;

  -- T2e: paid during confirmation WITHOUT p_payment_date MUST be rejected (never use issue_date)
  v_blocked := false;
  begin
    perform public.confirm_client_document_extraction(
      v_inv_bad_id, 'expense', date '2026-11-04', 200.00, 'Acme Legal', 'Professional Fees',
      null, null, true, null, null, null, 'CAD', null,
      'invoice', 'INV-BAD-5', null, date '2026-11-04', null, 'paid', 200.00, 0.00, null, null
    );
  exception when others then v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL T2e: Initial full payment on confirmation succeeded without explicit p_payment_date';
  end if;

  -- T2f: partially_paid during confirmation WITHOUT p_payment_date MUST be rejected (never use issue_date)
  v_blocked := false;
  begin
    perform public.confirm_client_document_extraction(
      v_inv_bad_id, 'expense', date '2026-11-04', 200.00, 'Acme Legal', 'Professional Fees',
      null, null, true, null, null, null, 'CAD', null,
      'invoice', 'INV-BAD-6', null, date '2026-11-04', null, 'partially_paid', 75.00, 125.00, null, null
    );
  exception when others then v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL T2f: Initial partial payment on confirmation succeeded without explicit p_payment_date';
  end if;

  -- ==========================================================================
  -- T3: Initial PARTIAL payment on confirmation stores explicit p_payment_date
  --     distinct from issue_date, and allows subsequent completion via RPC
  -- ==========================================================================
  v_res := public.confirm_client_document_extraction(
    v_inv_init_partial_id, 'expense', date '2026-11-01', 508.50, 'Boreal Cloud Inc.', 'Software & Subscriptions',
    null, null, true, 450.00, 58.50, '[]'::jsonb, 'CAD', '[]'::jsonb,
    'invoice', 'INV-INIT-P1', 'Maple Leaf Studio', date '2026-11-01', date '2026-12-01',
    'partially_paid', 100.00, 408.50, date '2026-11-06', 'EFT-INIT-01'
  );
  v_init_p_id := (v_res ->> 'payment_id')::uuid;
  v_init_tx_id := (v_res ->> 'linked_transaction_id')::uuid;

  select issue_date, payment_status, amount_paid, balance_due
  into v_issue_date, v_pay_status, v_amt_paid, v_bal_due
  from public.document_extractions where document_id = v_inv_init_partial_id;

  select payment_date, payment_reference into v_pay_date, v_pay_ref
  from public.invoice_payments where id = v_init_p_id;

  select transaction_date, status, verified_by into v_tx_date, v_tx_status, v_tx_verified_by
  from public.transactions where id = v_init_tx_id;

  if v_issue_date <> date '2026-11-01'
     or v_pay_date <> date '2026-11-06'
     or v_tx_date <> date '2026-11-06'
     or v_pay_ref <> 'EFT-INIT-01'
     or v_pay_status <> 'partially_paid'
     or v_amt_paid <> 100.00
     or v_bal_due <> 408.50
     or v_tx_status <> 'recorded'
     or v_tx_verified_by is not null then
    raise exception 'FAIL T3a: Initial partial confirmation did not preserve separate issue_date (%) vs payment_date (% / %)',
      v_issue_date, v_pay_date, v_tx_date;
  end if;

  -- Complete remaining balance with a second payment via record_invoice_payment
  v_res := public.record_invoice_payment(
    v_inv_init_partial_id, date '2026-11-12', 408.50, 'idem-init-part-002', 'EFT-INIT-02', 'Final balance'
  );
  select payment_date into v_pay_date from public.invoice_payments where id = v_init_p_id;
  select count(*) into v_pay_count from public.invoice_payments where document_id = v_inv_init_partial_id;
  select count(*) into v_tx_count from public.transactions where receipt_document_id = v_inv_init_partial_id;
  if (v_res ->> 'payment_status') <> 'paid'
     or (v_res ->> 'balance_due')::numeric <> 0.00
     or v_pay_date <> date '2026-11-06'
     or v_pay_count <> 2 or v_tx_count <> 2 then
    raise exception 'FAIL T3b: Follow-up payment after initial partial confirmation failed (%)', v_res;
  end if;

  -- ==========================================================================
  -- T4: Initial FULL payment on confirmation stores explicit p_payment_date
  --     distinct from issue_date
  -- ==========================================================================
  v_res := public.confirm_client_document_extraction(
    v_inv_init_full_id, 'expense', date '2026-11-02', 250.00, 'Summit Advisory LLP', 'Professional Fees',
    null, null, true, 250.00, 0.00, '[]'::jsonb, 'CAD', '[]'::jsonb,
    'invoice', 'INV-INIT-F1', 'Maple Leaf Studio', date '2026-11-02', date '2026-12-02',
    'paid', 250.00, 0.00, date '2026-11-09', 'WIRE-250'
  );
  v_init_p_id := (v_res ->> 'payment_id')::uuid;
  v_init_tx_id := (v_res ->> 'linked_transaction_id')::uuid;

  select issue_date, payment_status, amount_paid, balance_due
  into v_issue_date, v_pay_status, v_amt_paid, v_bal_due
  from public.document_extractions where document_id = v_inv_init_full_id;

  select payment_date, payment_reference into v_pay_date, v_pay_ref
  from public.invoice_payments where id = v_init_p_id;

  select transaction_date, status into v_tx_date, v_tx_status
  from public.transactions where id = v_init_tx_id;

  if v_issue_date <> date '2026-11-02'
     or v_pay_date <> date '2026-11-09'
     or v_tx_date <> date '2026-11-09'
     or v_pay_ref <> 'WIRE-250'
     or v_pay_status <> 'paid'
     or v_amt_paid <> 250.00
     or v_bal_due <> 0.00
     or v_tx_status <> 'recorded' then
    raise exception 'FAIL T4: Initial full confirmation did not preserve separate issue_date (%) vs payment_date (% / %)',
      v_issue_date, v_pay_date, v_tx_date;
  end if;

  -- ==========================================================================
  -- T5: Multiple partial payments stored separately without overwriting prior rows
  -- ==========================================================================
  -- Payment 1: $150.00 on 2026-11-10, Ref EFT-101
  v_res := public.record_invoice_payment(
    v_inv_partial_id, date '2026-11-10', 150.00, 'idem-inv1-pay-0001', 'EFT-101', 'First installment'
  );
  v_p1_id := (v_res ->> 'payment_id')::uuid;
  v_p1_tx_id := (v_res ->> 'transaction_id')::uuid;
  if (v_res ->> 'payment_status') <> 'partially_paid'
     or (v_res ->> 'cumulative_amount_paid')::numeric <> 150.00
     or (v_res ->> 'balance_due')::numeric <> 358.50
     or (v_res ->> 'idempotent_replay')::boolean is not false then
    raise exception 'FAIL T5a: Payment 1 derived balances incorrect (%)', v_res;
  end if;

  -- Payment 2: $200.00 on 2026-11-18, Ref EFT-102
  v_res := public.record_invoice_payment(
    v_inv_partial_id, date '2026-11-18', 200.00, 'idem-inv1-pay-0002', 'EFT-102', 'Second installment'
  );
  if (v_res ->> 'payment_status') <> 'partially_paid'
     or (v_res ->> 'cumulative_amount_paid')::numeric <> 350.00
     or (v_res ->> 'balance_due')::numeric <> 158.50
     or (v_res ->> 'payment_count')::integer <> 2 then
    raise exception 'FAIL T5b: Payment 2 cumulative balances incorrect (%)', v_res;
  end if;

  -- Verify Payment 1 row & transaction were NOT overwritten
  select payment_amount, payment_date, payment_reference
  into v_p1_amount, v_p1_date, v_p1_ref
  from public.invoice_payments where id = v_p1_id;
  select count(*) into v_tx_count
  from public.transactions
  where receipt_document_id = v_inv_partial_id and status = 'recorded' and verified_by is null;
  select count(*) into v_pay_count
  from public.invoice_payments where document_id = v_inv_partial_id;

  if v_p1_amount <> 150.00 or v_p1_date <> date '2026-11-10' or v_p1_ref <> 'EFT-101'
     or v_tx_count <> 2 or v_pay_count <> 2 then
    raise exception 'FAIL T5c: Payment 1 was overwritten or separate ledger rows missing (tx=%, pay=%)', v_tx_count, v_pay_count;
  end if;

  -- ==========================================================================
  -- T6: Overpayment prevention (cumulative payments cannot exceed invoice total)
  -- ==========================================================================
  v_blocked := false;
  begin
    perform public.record_invoice_payment(
      v_inv_partial_id, date '2026-11-20', 200.00, 'idem-inv1-overpay', 'EFT-OVER', 'Exceeds balance'
    );
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T6a: Overpayment exceeding invoice total was not blocked'; end if;

  select payment_status, amount_paid, balance_due
  into v_pay_status, v_amt_paid, v_bal_due
  from public.document_extractions where document_id = v_inv_partial_id;
  select count(*) into v_pay_count from public.invoice_payments where document_id = v_inv_partial_id;
  if v_pay_status <> 'partially_paid' or v_amt_paid <> 350.00 or v_bal_due <> 158.50 or v_pay_count <> 2 then
    raise exception 'FAIL T6b: Failed overpayment mutated invoice balances (%, %, %, pay=%)', v_pay_status, v_amt_paid, v_bal_due, v_pay_count;
  end if;

  -- ==========================================================================
  -- T7: Full payment completion, post-paid lock, & single full-payment invoice
  -- ==========================================================================
  -- T7a: Final partial payment ($158.50) completes invoice to `paid`
  v_res := public.record_invoice_payment(
    v_inv_partial_id, date '2026-11-25', 158.50, 'idem-inv1-pay-0003', 'CHQ-44', 'Final balance'
  );
  select count(*) into v_pay_count from public.invoice_payments where document_id = v_inv_partial_id;
  select count(*) into v_tx_count from public.transactions where receipt_document_id = v_inv_partial_id and status = 'recorded';
  if (v_res ->> 'payment_status') <> 'paid'
     or (v_res ->> 'cumulative_amount_paid')::numeric <> 508.50
     or (v_res ->> 'balance_due')::numeric <> 0.00
     or v_pay_count <> 3 or v_tx_count <> 3 then
    raise exception 'FAIL T7a: Final payment did not derive paid cleanly (%)', v_res;
  end if;

  -- T7b: Further payment on already-paid invoice must be blocked
  v_blocked := false;
  begin
    perform public.record_invoice_payment(
      v_inv_partial_id, date '2026-11-26', 1.00, 'idem-inv1-pay-0004', 'EFT-EXTRA', 'Should fail'
    );
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T7b: Payment on already-paid invoice was not blocked'; end if;

  -- T7c: Single full payment on a separate unpaid invoice ($300.00, issue_date 11-03, paid 11-05)
  perform public.confirm_client_document_extraction(
    v_inv_full_id, 'expense', date '2026-11-03', 300.00, 'Northstar Design Co.', 'Advertising & Marketing',
    null, null, true, 300.00, 0.00, '[]'::jsonb, 'CAD', '[]'::jsonb,
    'invoice', 'INV-FULL-01', 'Maple Leaf Studio', date '2026-11-03', date '2026-12-03', 'unpaid', 0.00, 300.00,
    null, null
  );
  v_res := public.record_invoice_payment(
    v_inv_full_id, date '2026-11-05', 300.00, 'idem-inv2-full-001', 'INTERAC-992', 'Paid in full'
  );
  select payment_date into v_pay_date from public.invoice_payments where id = (v_res ->> 'payment_id')::uuid;
  select transaction_date into v_tx_date from public.transactions where id = (v_res ->> 'transaction_id')::uuid;
  select count(*) into v_pay_count from public.invoice_payments where document_id = v_inv_full_id;
  select count(*) into v_tx_count from public.transactions where receipt_document_id = v_inv_full_id and status = 'recorded';
  if (v_res ->> 'payment_status') <> 'paid'
     or (v_res ->> 'amount_paid')::numeric <> 300.00
     or (v_res ->> 'balance_due')::numeric <> 0.00
     or v_pay_date <> date '2026-11-05'
     or v_tx_date <> date '2026-11-05'
     or v_pay_count <> 1 or v_tx_count <> 1 then
    raise exception 'FAIL T7c: Full invoice payment failed (%)', v_res;
  end if;

  -- ==========================================================================
  -- T8: Idempotency (exact replay vs. conflicting payload on same key)
  -- ==========================================================================
  -- T8a: Exact retry of Payment 1 returns original payment & tx with zero duplicates
  v_res_replay := public.record_invoice_payment(
    v_inv_partial_id, date '2026-11-10', 150.00, 'idem-inv1-pay-0001', 'EFT-101', 'First installment'
  );
  select count(*) into v_pay_count from public.invoice_payments where document_id = v_inv_partial_id;
  select count(*) into v_tx_count from public.transactions where receipt_document_id = v_inv_partial_id;
  if (v_res_replay ->> 'idempotent_replay')::boolean is not true
     or (v_res_replay ->> 'payment_id')::uuid <> v_p1_id
     or (v_res_replay ->> 'transaction_id')::uuid <> v_p1_tx_id
     or v_pay_count <> 3 or v_tx_count <> 3 then
    raise exception 'FAIL T8a: Idempotent replay duplicated rows or mismatched IDs (%)', v_res_replay;
  end if;

  -- T8b: Same idempotency key with tampered amount MUST fail
  v_blocked := false;
  begin
    perform public.record_invoice_payment(
      v_inv_partial_id, date '2026-11-10', 155.00, 'idem-inv1-pay-0001', 'EFT-101', 'First installment'
    );
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T8b: Idempotency key reuse with different amount was not rejected'; end if;

  -- T8c: Same idempotency key with different payment_date MUST fail
  v_blocked := false;
  begin
    perform public.record_invoice_payment(
      v_inv_partial_id, date '2026-11-11', 150.00, 'idem-inv1-pay-0001', 'EFT-101', 'First installment'
    );
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T8c: Idempotency key reuse with different date was not rejected'; end if;

  -- ==========================================================================
  -- T9: Client ownership, protection of verified records, & CPA verification
  -- ==========================================================================
  -- T9a: Client A cannot record payment on CPA-Confirmed invoice
  v_blocked := false;
  begin
    perform public.record_invoice_payment(
      v_cpa_confirmed_inv_id, date '2026-11-15', 100.00, 'idem-cpa-blocked-1', 'EFT-X', 'Blocked'
    );
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T9a: Client A modified CPA-Confirmed invoice'; end if;

  -- T9b: Client A cannot record payment on invoice linked to CPA-verified transaction
  v_blocked := false;
  begin
    perform public.record_invoice_payment(
      v_verified_tx_inv_id, date '2026-11-15', 100.00, 'idem-vtx-blocked-1', 'EFT-X', 'Blocked'
    );
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T9b: Client A recorded payment on invoice with CPA-verified tx'; end if;

  -- T9c: Client A cannot reconcile invoice linked to CPA-verified transaction
  v_blocked := false;
  begin
    perform public.reconcile_confirmed_invoice_record(
      v_verified_tx_inv_id, 'INV-VER', null, date '2026-11-01', null, 'unpaid', 0.00, 'remove_recorded_unpaid'
    );
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T9c: Client A reconciled invoice with CPA-verified tx'; end if;

  -- T9d: Client A cannot directly mutate invoice_payments or payment-linked transactions
  v_blocked := false;
  begin
    insert into public.invoice_payments (
      document_id, client_id, payment_amount, payment_date, idempotency_key, request_fingerprint, created_by
    ) values (
      v_inv_partial_id, v_client_a, 1.00, date '2026-11-15', 'direct-insert-bad', repeat('a', 64), v_client_a
    );
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T9d-1: Client A directly inserted into invoice_payments'; end if;

  v_blocked := false;
  begin
    update public.transactions set amount = 1.00 where id = v_p1_tx_id;
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T9d-2: Client A directly altered invoice payment transaction amount'; end if;

  v_blocked := false;
  begin
    delete from public.transactions where id = v_p1_tx_id;
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T9d-3: Client A directly deleted invoice payment transaction'; end if;

  -- T9e: Client B cannot read, confirm, pay, or reconcile Client A's invoices
  perform set_config('request.jwt.claim.sub', v_client_b::text, true);
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_client_b::text)::text, true);

  select count(*) into v_pay_count from public.invoice_payments where document_id = v_inv_partial_id;
  if v_pay_count <> 0 then raise exception 'FAIL T9e-1: Client B read Client A invoice_payments via RLS'; end if;

  v_blocked := false;
  begin
    perform public.confirm_client_document_extraction(
      v_inv_bad_id, 'expense', date '2026-11-04', 200.00, 'Acme Legal', 'Professional Fees',
      null, null, false, null, null, null, 'CAD', null,
      'invoice', 'INV-HACK', null, date '2026-11-04', null, 'unpaid', 0.00, 200.00, null, null
    );
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T9e-2: Client B confirmed Client A invoice'; end if;

  v_blocked := false;
  begin
    perform public.record_invoice_payment(
      v_inv_full_id, date '2026-11-15', 10.00, 'idem-client-b-attack', 'HACK', 'Unauthorized'
    );
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T9e-3: Client B recorded payment on Client A invoice'; end if;

  v_blocked := false;
  begin
    perform public.reconcile_confirmed_invoice_record(
      v_legacy_inv_id, 'INV-HACK', null, date '2026-11-01', null, 'unpaid', 0.00, 'unlink_keep'
    );
  exception when others then v_blocked := true;
  end;
  if not v_blocked then raise exception 'FAIL T9e-4: Client B reconciled Client A invoice'; end if;

  -- T9f: Assigned CPA can read Client A's invoice_payments & verify a recorded payment transaction
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_admin::text)::text, true);

  select count(*) into v_pay_count from public.invoice_payments where document_id = v_inv_partial_id;
  if v_pay_count <> 3 then
    raise exception 'FAIL T9f-1: Assigned CPA could not view Client A invoice_payments (count=%)', v_pay_count;
  end if;

  update public.transactions
  set status = 'verified'
  where id = v_p1_tx_id;

  select status, verified_by into v_tx_status, v_tx_verified_by
  from public.transactions where id = v_p1_tx_id;
  if v_tx_status <> 'verified' or v_tx_verified_by <> v_admin then
    raise exception 'FAIL T9f-2: Assigned CPA verification failed (status=%, verified_by=%)', v_tx_status, v_tx_verified_by;
  end if;

  -- Switch back to Client A and confirm the now-verified payment tx blocks further client edits
  perform set_config('request.jwt.claim.sub', v_client_a::text, true);
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_client_a::text)::text, true);

  v_blocked := false;
  begin
    update public.transactions set description = 'Tampered after CPA verification' where id = v_p1_tx_id;
  exception when others then v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL T9f-3: Client A modified an invoice payment transaction after CPA verification';
  end if;

  -- ==========================================================================
  -- T10: Receipt workflow, duplicate-receipt uniqueness, & legacy reconciliation
  -- ==========================================================================
  -- T10a: Legacy 9-argument receipt confirmation still works unchanged
  v_res := public.confirm_client_document_extraction(
    v_rcpt_doc_id, 'expense', date '2026-11-02', 45.20, 'Staples', 'Office Supplies',
    null, null, true
  );
  select count(*) into v_tx_count
  from public.transactions
  where receipt_document_id = v_rcpt_doc_id and status = 'recorded' and invoice_payment_id is null;
  if v_tx_count <> 1 then
    raise exception 'FAIL T10a: Receipt workflow regressed (tx_count=%)', v_tx_count;
  end if;

  -- T10b: Duplicate non-invoice-payment receipt transaction is still blocked
  v_blocked := false;
  begin
    insert into public.transactions (
      client_id, created_by, type, amount, category, merchant, description,
      transaction_date, status, receipt_document_id
    ) values (
      v_client_a, v_client_a, 'expense', 45.20, 'Office Supplies', 'Staples',
      'Duplicate receipt tx', date '2026-11-02', 'recorded', v_rcpt_doc_id
    );
  exception when unique_violation then v_blocked := true;
  end;
  if not v_blocked then
    raise exception 'FAIL T10b: Duplicate receipt transaction was not blocked by uq_transactions_receipt_document_id';
  end if;

  -- T10c: Safe opt-in reconciliation on legacy misclassified invoice + subsequent partial payment
  v_res := public.reconcile_confirmed_invoice_record(
    v_legacy_inv_id, 'INV-2026-099', 'Maple Leaf Studio', date '2026-11-01', date '2026-12-01',
    'unpaid', 0.00, 'remove_recorded_unpaid'
  );
  select document_type into v_doc_type from public.documents where id = v_legacy_inv_id;
  select payment_status, amount_paid, balance_due
  into v_pay_status, v_amt_paid, v_bal_due
  from public.document_extractions where document_id = v_legacy_inv_id;
  select count(*) into v_tx_count from public.transactions where receipt_document_id = v_legacy_inv_id;

  if v_doc_type <> 'invoice' or v_pay_status <> 'unpaid' or v_amt_paid <> 0.00
     or v_bal_due <> 508.50 or v_tx_count <> 0 then
    raise exception 'FAIL T10c: Legacy invoice reconciliation did not cleanly reset obligation';
  end if;

  v_res := public.record_invoice_payment(
    v_legacy_inv_id, date '2026-11-21', 250.00, 'idem-legacy-pay-01', 'EFT-LEG-1', 'Partial after reconcile'
  );
  if (v_res ->> 'payment_status') <> 'partially_paid'
     or (v_res ->> 'balance_due')::numeric <> 258.50 then
    raise exception 'FAIL T10d: Partial payment after reconciliation failed (%)', v_res;
  end if;

  reset role;
  raise notice 'ALL 10 INVOICE PROCESSING, PAYMENT DATE, IDEMPOTENCY & SECURITY TESTS PASSED — rolling back cleanly.';
end
$$;

rollback;
