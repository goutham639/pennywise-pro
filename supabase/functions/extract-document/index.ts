// Supabase Edge Function: extract-document
// Deploy: supabase functions deploy extract-document
//
// Required secrets (set via `supabase secrets set`):
//   GEMINI_API_KEY   - Server-side Gemini Developer API key (never exposed to browser)
//   ALLOWED_ORIGINS  - Comma-separated trusted frontend origins (e.g. "https://app.pennywisepro.ca,http://localhost:3000")
//                      Wildcard "*" is rejected. Requests fail closed if unset.
//
// Optional secrets:
//   GEMINI_MODEL     - Gemini Developer API model ID (default: "gemini-2.5-flash", free-tier eligible)
//
// Provided automatically by Supabase Edge Function runtime:
//   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { encodeBase64 } from 'https://deno.land/std@0.224.0/encoding/base64.ts';

const STORAGE_BUCKET = 'financial-documents';
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB (matches public.documents CHECK constraint)
const MAX_STATEMENT_ITEMS = 250;
const GEMINI_TIMEOUT_MS = 50_000;
const MAX_GEMINI_RETRIES = 2;
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash'; // Verified Gemini Developer API free-tier multimodal model

const ALLOWED_MIME_TYPES = new Set<string>([
  'application/pdf',
  'image/jpeg',
  'image/png',
]);

// Must match src/data/craReferences.ts exactly
const INCOME_CATEGORIES = [
  'Employment Income',
  'Freelance / Consulting',
  'Investment Income',
  'Rental Income',
  'Other Income',
] as const;

const EXPENSE_CATEGORIES = [
  'Home Office & Utilities',
  'Software & Subscriptions',
  'Office Supplies',
  'Professional Fees',
  'Meals & Client Meetings',
  'Travel & Transit',
  'Equipment & Hardware',
  'Medical Expenses',
  'RRSP / Charitable',
  'Insurance & Licensing',
  'Other Expense',
] as const;

type TransactionType = 'income' | 'expense';
type StatementDirection = 'debit' | 'credit';
type DocumentType = 'receipt' | 'invoice' | 't4' | 'statement' | 'other';
type InvoicePaymentStatus = 'unpaid' | 'partially_paid' | 'paid' | 'unknown';
type DocumentStatus =
  | 'Uploaded'
  | 'Processing'
  | 'Review Required'
  | 'Client Confirmed'
  | 'Confirmed'
  | 'Failed';
type DuplicateMatchReason =
  | 'exact_ledger_match'
  | 'near_date_ledger_match'
  | 'intra_statement_duplicate';

interface DocumentRow {
  id: string;
  client_id: string;
  uploaded_by: string;
  file_name: string;
  storage_path: string;
  mime_type: string;
  file_size_bytes: number;
  document_type: DocumentType;
  status: DocumentStatus;
}

interface ExistingLedgerTx {
  id: string;
  type: TransactionType;
  amount: number;
  merchant: string;
  description: string;
  transaction_date: string;
  status: 'recorded' | 'verified';
  receipt_document_id: string | null;
}

interface RawLineItem {
  item_name?: unknown;
  quantity?: unknown;
  unit_price?: unknown;
  line_total?: unknown;
  uncertain?: unknown;
}

interface RawTaxBreakdownItem {
  label?: unknown;
  rate_percent?: unknown;
  amount?: unknown;
}

interface ValidatedLineItem {
  id: string;
  item_name: string;
  quantity: number | null;
  unit_price: number | null;
  line_total: number | null;
  uncertain: boolean;
}

interface ValidatedTaxBreakdownItem {
  label: string;
  rate_percent: number | null;
  amount: number | null;
}

interface RawSingleDocumentExtraction {
  merchant?: unknown;
  date?: unknown;
  invoice_number?: unknown;
  customer_name?: unknown;
  issue_date?: unknown;
  due_date?: unknown;
  payment_status?: unknown;
  amount_paid?: unknown;
  balance_due?: unknown;
  subtotal?: unknown;
  tax?: unknown;
  tax_breakdown?: unknown;
  total?: unknown;
  currency?: unknown;
  transaction_type?: unknown;
  category?: unknown;
  line_items?: unknown;
  t4_box14_employment_income?: unknown;
  t4_box22_income_tax_deducted?: unknown;
  uncertain_fields?: unknown;
  summary_note?: unknown;
}

interface RawStatementItem {
  date?: unknown;
  description?: unknown;
  amount?: unknown;
  direction?: unknown;
  category?: unknown;
  currency?: unknown;
  uncertain_fields?: unknown;
}

interface RawStatementExtraction {
  statement_institution?: unknown;
  statement_period_start?: unknown;
  statement_period_end?: unknown;
  currency?: unknown;
  account_name?: unknown;
  account_last4?: unknown;
  opening_balance?: unknown;
  closing_balance?: unknown;
  total_deposits?: unknown;
  total_withdrawals?: unknown;
  transactions?: unknown;
  uncertain_fields?: unknown;
  summary_note?: unknown;
}

interface ValidatedSingleExtraction {
  merchant: string | null;
  date: string | null;
  invoice_number: string | null;
  customer_name: string | null;
  issue_date: string | null;
  due_date: string | null;
  payment_status: InvoicePaymentStatus | null;
  amount_paid: number | null;
  balance_due: number | null;
  subtotal: number | null;
  tax: number | null;
  tax_breakdown: ValidatedTaxBreakdownItem[];
  total: number | null;
  currency: string | null;
  transaction_type: TransactionType | null;
  category: string | null;
  line_items: ValidatedLineItem[];
  t4_box14_employment_income: number | null;
  t4_box22_income_tax_deducted: number | null;
  uncertain_fields: string[];
  validation_warnings: string[];
  calculation_check: {
    items_sum: number | null;
    tax_breakdown_sum: number | null;
    has_discrepancies: boolean;
    has_missing_data: boolean;
  };
  duplicate_check: {
    is_potential_duplicate: boolean;
    match_reason: DuplicateMatchReason | null;
    matched_transaction_ids: string[];
  };
  summary_note: string;
}

interface ValidatedStatementItem {
  item_index: number;
  line_index: number;
  line_id: string;
  date: string | null;
  description: string | null;
  deposit: number | null;
  withdrawal: number | null;
  amount: number | null;
  direction: StatementDirection | null;
  transaction_type: TransactionType | null;
  category: string | null;
  currency: string | null;
  uncertain_fields: string[];
  review_status: 'pending_review';
  requires_individual_review: true;
  dedupe_fingerprint: string;
  duplicate_check: {
    is_potential_duplicate: boolean;
    match_reason: DuplicateMatchReason | null;
    matched_transaction_ids: string[];
    matched_statement_item_indices: number[];
  };
}

interface ValidatedStatementExtraction {
  statement_institution: string | null;
  account_name: string | null;
  account_last4: string | null;
  statement_period_start: string | null;
  statement_period_end: string | null;
  currency: string | null;
  opening_balance: number | null;
  closing_balance: number | null;
  total_deposits: number | null;
  total_withdrawals: number | null;
  transactions: ValidatedStatementItem[];
  truncated: boolean;
  uncertain_fields: string[];
  validation_warnings: string[];
  duplicate_summary: {
    total_extracted: number;
    debit_count: number;
    credit_count: number;
    uncertain_direction_count: number;
    potential_duplicate_count: number;
    ledger_duplicate_count: number;
    intra_statement_duplicate_count: number;
  };
  summary_note: string;
}

class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const MODEL_ID_REGEX = /^[a-z0-9][a-z0-9._-]{1,63}$/i;

const PLACEHOLDER_STRINGS = new Set([
  'null',
  'none',
  'n/a',
  'na',
  'unknown',
  'unspecified',
  'not available',
  'not found',
  'undefined',
  '-',
  '--',
]);

const CATEGORY_SYNONYMS: Record<string, { type: TransactionType; category: string }> = {
  // Income synonyms
  salary: { type: 'income', category: 'Employment Income' },
  payroll: { type: 'income', category: 'Employment Income' },
  wages: { type: 'income', category: 'Employment Income' },
  'direct deposit': { type: 'income', category: 'Employment Income' },
  t4: { type: 'income', category: 'Employment Income' },
  consulting: { type: 'income', category: 'Freelance / Consulting' },
  freelance: { type: 'income', category: 'Freelance / Consulting' },
  'self-employment': { type: 'income', category: 'Freelance / Consulting' },
  'client payment': { type: 'income', category: 'Freelance / Consulting' },
  dividends: { type: 'income', category: 'Investment Income' },
  interest: { type: 'income', category: 'Investment Income' },
  rent: { type: 'income', category: 'Rental Income' },
  // Expense synonyms
  utilities: { type: 'expense', category: 'Home Office & Utilities' },
  internet: { type: 'expense', category: 'Home Office & Utilities' },
  telecom: { type: 'expense', category: 'Home Office & Utilities' },
  'home office': { type: 'expense', category: 'Home Office & Utilities' },
  hydro: { type: 'expense', category: 'Home Office & Utilities' },
  software: { type: 'expense', category: 'Software & Subscriptions' },
  saas: { type: 'expense', category: 'Software & Subscriptions' },
  subscriptions: { type: 'expense', category: 'Software & Subscriptions' },
  stationery: { type: 'expense', category: 'Office Supplies' },
  supplies: { type: 'expense', category: 'Office Supplies' },
  accounting: { type: 'expense', category: 'Professional Fees' },
  legal: { type: 'expense', category: 'Professional Fees' },
  'consulting fees': { type: 'expense', category: 'Professional Fees' },
  'bank fees': { type: 'expense', category: 'Professional Fees' },
  meals: { type: 'expense', category: 'Meals & Client Meetings' },
  restaurant: { type: 'expense', category: 'Meals & Client Meetings' },
  dining: { type: 'expense', category: 'Meals & Client Meetings' },
  coffee: { type: 'expense', category: 'Meals & Client Meetings' },
  travel: { type: 'expense', category: 'Travel & Transit' },
  transit: { type: 'expense', category: 'Travel & Transit' },
  flights: { type: 'expense', category: 'Travel & Transit' },
  fuel: { type: 'expense', category: 'Travel & Transit' },
  gas: { type: 'expense', category: 'Travel & Transit' },
  parking: { type: 'expense', category: 'Travel & Transit' },
  hotel: { type: 'expense', category: 'Travel & Transit' },
  hardware: { type: 'expense', category: 'Equipment & Hardware' },
  electronics: { type: 'expense', category: 'Equipment & Hardware' },
  computer: { type: 'expense', category: 'Equipment & Hardware' },
  equipment: { type: 'expense', category: 'Equipment & Hardware' },
  medical: { type: 'expense', category: 'Medical Expenses' },
  pharmacy: { type: 'expense', category: 'Medical Expenses' },
  dental: { type: 'expense', category: 'Medical Expenses' },
  healthcare: { type: 'expense', category: 'Medical Expenses' },
  rrsp: { type: 'expense', category: 'RRSP / Charitable' },
  charity: { type: 'expense', category: 'RRSP / Charitable' },
  donation: { type: 'expense', category: 'RRSP / Charitable' },
  insurance: { type: 'expense', category: 'Insurance & Licensing' },
  licensing: { type: 'expense', category: 'Insurance & Licensing' },
  license: { type: 'expense', category: 'Insurance & Licensing' },
};

// ==================== STRICT CORS HANDLING (FAIL-CLOSED) ====================

function parseAllowedOrigins(): Set<string> {
  const raw = Deno.env.get('ALLOWED_ORIGINS')?.trim() ?? '';
  const origins = new Set<string>();
  if (!raw) return origins;

  for (const entry of raw.split(',')) {
    const trimmed = entry.trim();
    if (!trimmed || trimmed === '*') continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        origins.add(parsed.origin);
      }
    } catch {
      // Ignore malformed origin entries
    }
  }
  return origins;
}

function resolveCors(req: Request): {
  configured: boolean;
  allowed: boolean;
  headers: Record<string, string>;
} {
  const allowedOrigins = parseAllowedOrigins();
  const baseHeaders: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };

  if (allowedOrigins.size === 0) {
    return { configured: false, allowed: false, headers: baseHeaders };
  }

  const requestOrigin = req.headers.get('Origin')?.trim() ?? '';
  if (!requestOrigin) {
    // Non-browser invocation (no Origin header): do not emit wildcard CORS header
    return { configured: true, allowed: true, headers: baseHeaders };
  }

  let normalizedOrigin = '';
  try {
    normalizedOrigin = new URL(requestOrigin).origin;
  } catch {
    return { configured: true, allowed: false, headers: baseHeaders };
  }

  if (allowedOrigins.has(normalizedOrigin)) {
    return {
      configured: true,
      allowed: true,
      headers: {
        ...baseHeaders,
        'Access-Control-Allow-Origin': normalizedOrigin,
      },
    };
  }

  return { configured: true, allowed: false, headers: baseHeaders };
}

function jsonResponse(
  body: Record<string, unknown>,
  status: number,
  corsHeaders: Record<string, string>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

// ==================== VALIDATION & SANITIZATION HELPERS ====================

function isValidStoragePath(storagePath: string, clientId: string): boolean {
  if (!storagePath.startsWith(`${clientId}/`)) return false;
  if (storagePath.length <= clientId.length + 1) return false;
  if (storagePath.includes('..') || storagePath.includes('\\')) return false;
  return true;
}

function matchesMagicBytes(bytes: Uint8Array, mimeType: string): boolean {
  if (bytes.length < 4) return false;
  if (mimeType === 'application/pdf') {
    return (
      bytes.length >= 5 &&
      bytes[0] === 0x25 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x44 &&
      bytes[3] === 0x46 &&
      bytes[4] === 0x2d
    );
  }
  if (mimeType === 'image/jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  return false;
}

function sanitizeText(value: unknown, maxLength = 200): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return null;
  if (PLACEHOLDER_STRINGS.has(cleaned.toLowerCase())) return null;
  return cleaned.slice(0, maxLength);
}

function parseRawNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number(value.replace(/[,$\s]/g, '').trim())
        : NaN;
  if (!Number.isFinite(num)) return null;
  return num;
}

function sanitizeNonNegativeMoney(value: unknown): number | null {
  const num = parseRawNumber(value);
  if (num === null || num < 0 || num > 9_999_999_999.99) return null;
  return Math.round(num * 100) / 100;
}

function sanitizeIsoDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const maxYear = new Date().getUTCFullYear() + 1;
  if (year < 1990 || year > maxYear || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }

  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }

  return trimmed;
}

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = shifted.getUTCFullYear();
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(shifted.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

function diffDaysIso(dateA: string, dateB: string): number {
  const [ya, ma, da] = dateA.split('-').map(Number);
  const [yb, mb, db] = dateB.split('-').map(Number);
  const msA = Date.UTC(ya, ma - 1, da);
  const msB = Date.UTC(yb, mb - 1, db);
  return Math.round(Math.abs(msA - msB) / 86_400_000);
}

function sanitizeCurrency(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toUpperCase();
  if (normalized === 'CDN' || normalized === 'CA$' || normalized === 'C$' || normalized === 'CAD$') {
    return 'CAD';
  }
  if (normalized === 'US$' || normalized === 'USD$') {
    return 'USD';
  }
  if (/^[A-Z]{3}$/.test(normalized)) {
    return normalized;
  }
  return null;
}

function sanitizeTransactionType(value: unknown): TransactionType | null {
  if (typeof value !== 'string') return null;
  const lower = value.trim().toLowerCase();
  if (lower === 'income' || lower === 'expense') return lower;
  return null;
}

function sanitizeDirection(value: unknown): StatementDirection | null {
  if (typeof value !== 'string') return null;
  const lower = value.trim().toLowerCase();
  if (lower === 'debit' || lower === 'dr' || lower === 'withdrawal' || lower === 'outflow') {
    return 'debit';
  }
  if (lower === 'credit' || lower === 'cr' || lower === 'deposit' || lower === 'inflow') {
    return 'credit';
  }
  return null;
}

function matchAppCategory(
  rawCategory: unknown,
  transactionType: TransactionType | null,
): string | null {
  const cleaned = sanitizeText(rawCategory, 100);
  if (!cleaned) return null;
  const lower = cleaned.toLowerCase();

  const incomeMatch = INCOME_CATEGORIES.find((c) => c.toLowerCase() === lower);
  const expenseMatch = EXPENSE_CATEGORIES.find((c) => c.toLowerCase() === lower);

  if (transactionType === 'income') {
    if (incomeMatch) return incomeMatch;
    const syn = CATEGORY_SYNONYMS[lower];
    return syn && syn.type === 'income' ? syn.category : null;
  }

  if (transactionType === 'expense') {
    if (expenseMatch) return expenseMatch;
    const syn = CATEGORY_SYNONYMS[lower];
    return syn && syn.type === 'expense' ? syn.category : null;
  }

  if (incomeMatch) return incomeMatch;
  if (expenseMatch) return expenseMatch;
  return CATEGORY_SYNONYMS[lower]?.category ?? null;
}

function normalizeDescriptionForMatch(text: string | null | undefined): string {
  if (!text) return '';
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b(pos|purchase|interac|e-transfer|etransfer|debit|credit|inc|ltd|ulc|corp|canada|store|branch)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function descriptionsSimilar(a: string | null | undefined, b: string | null | undefined): boolean {
  const normA = normalizeDescriptionForMatch(a);
  const normB = normalizeDescriptionForMatch(b);
  if (!normA || !normB) return false;
  if (normA === normB) return true;
  if (normA.length >= 4 && normB.includes(normA)) return true;
  if (normB.length >= 4 && normA.includes(normB)) return true;

  const tokensA = new Set(normA.split(' ').filter((t) => t.length >= 2));
  const tokensB = new Set(normB.split(' ').filter((t) => t.length >= 2));
  if (tokensA.size === 0 || tokensB.size === 0) return false;

  let intersection = 0;
  for (const token of tokensA) {
    if (tokensB.has(token)) intersection++;
  }
  const union = new Set([...tokensA, ...tokensB]).size;
  return union > 0 && intersection / union >= 0.5;
}

async function computeSha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function findLedgerDuplicates(
  candidate: {
    date: string | null;
    amount: number | null;
    transaction_type: TransactionType | null;
    text: string | null;
  },
  existingTransactions: ExistingLedgerTx[],
): {
  reason: 'exact_ledger_match' | 'near_date_ledger_match' | null;
  matchedIds: string[];
} {
  if (candidate.amount === null || candidate.date === null) {
    return { reason: null, matchedIds: [] };
  }

  const exactIds: string[] = [];
  const nearDateIds: string[] = [];

  for (const tx of existingTransactions) {
    if (candidate.transaction_type && tx.type !== candidate.transaction_type) continue;
    if (Math.abs(tx.amount - candidate.amount) > 0.01) continue;

    const dayDiff = diffDaysIso(candidate.date, tx.transaction_date);
    if (dayDiff > 2) continue;

    const existingLabel = `${tx.merchant ?? ''} ${tx.description ?? ''}`.trim();
    const textMatches =
      !candidate.text ||
      !existingLabel ||
      descriptionsSimilar(candidate.text, existingLabel);

    if (!textMatches) continue;

    if (dayDiff === 0) {
      exactIds.push(tx.id);
    } else {
      nearDateIds.push(tx.id);
    }
  }

  if (exactIds.length > 0) {
    return { reason: 'exact_ledger_match', matchedIds: exactIds };
  }
  if (nearDateIds.length > 0) {
    return { reason: 'near_date_ledger_match', matchedIds: nearDateIds };
  }
  return { reason: null, matchedIds: [] };
}

function parseJsonObjectFromText(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const parsed: unknown = JSON.parse(unfenced || '{}');
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Gemini returned a non-object JSON payload.');
  }
  return parsed as Record<string, unknown>;
}

// ==================== GEMINI DEVELOPER API CALLS ====================

function buildSingleDocumentRequestBody(params: {
  mimeType: string;
  base64Data: string;
  fileName: string;
  documentType: DocumentType;
}) {
  const { mimeType, base64Data, fileName, documentType } = params;

  const systemInstruction = [
    'You are a careful Canadian financial document extraction engine for PennyWise Pro.',
    'Extract only values visibly printed on the uploaded document.',
    'NEVER invent, guess, or extrapolate missing dates, merchants, invoice numbers, customers, payment statuses, item quantities, unit prices, line totals, subtotals, taxes, totals, or currencies.',
    'If any field or line-item value is missing, unreadable, cropped, or ambiguous, return null for that field and add its name to uncertain_fields (or set uncertain: true on that line item).',
    'For receipts and invoices, extract every purchased line item into line_items with item_name, quantity, unit_price, and line_total. Exclude subtotal, tax, tip, and grand total rows from line_items.',
    'Extract each printed sales tax line (e.g. ON HST 13%, GST 5%, BC PST 7%, QC QST 9.975%) into tax_breakdown with label, rate_percent, and amount.',
    'For invoices, also extract invoice_number, customer_name (Bill To / Customer), issue_date (YYYY-MM-DD), due_date (YYYY-MM-DD), payment_status, amount_paid, and balance_due.',
    'CRITICAL FOR INVOICES: NEVER assume an invoice has been paid. Set payment_status strictly to "paid" ONLY when explicitly marked Paid / Payment Received in full / $0.00 balance due; "unpaid" when Amount Due / Balance Due > 0 or Net terms (e.g. Net 15/30) or remittance instructions are shown; "partially_paid" when a partial payment/deposit was applied with remaining balance due; or "unknown" if payment status is not explicitly indicated.',
    'For non-invoice documents (receipts, T4 slips), return null for invoice_number, customer_name, issue_date, due_date, payment_status, amount_paid, and balance_due.',
    'Do not provide tax advice or state that any expense is tax-deductible or approved.',
    `For expense documents, choose category ONLY from: ${EXPENSE_CATEGORIES.join(', ')}.`,
    `For income documents, choose category ONLY from: ${INCOME_CATEGORIES.join(', ')}.`,
    'If the document is a receipt or invoice, set t4_box14_employment_income and t4_box22_income_tax_deducted to null.',
    'If the document is a Canadian T4 slip, populate t4_box14_employment_income (Box 14) and t4_box22_income_tax_deducted (Box 22) when visible, set total to Box 14 if present, and return empty arrays for line_items and tax_breakdown.',
  ].join(' ');

  return {
    system_instruction: {
      parts: [{ text: systemInstruction }],
    },
    contents: [
      {
        role: 'user',
        parts: [
          { inline_data: { mime_type: mimeType, data: base64Data } },
          {
            text: `Inspect this uploaded ${documentType} document ("${fileName}") and extract structured summary fields, itemized purchased line items, tax breakdown, and (if an invoice) invoice metadata & payment status for human review.`,
          },
        ],
      },
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          merchant: {
            type: 'STRING',
            nullable: true,
            description: 'Vendor, merchant, supplier, or employer name printed on the document, or null if unclear.',
          },
          date: {
            type: 'STRING',
            nullable: true,
            description: 'Transaction, invoice issue, or slip date formatted strictly as YYYY-MM-DD, or null if absent/ambiguous.',
          },
          invoice_number: {
            type: 'STRING',
            nullable: true,
            description: 'For invoices only: printed invoice number (e.g. INV-2026-104), or null.',
          },
          customer_name: {
            type: 'STRING',
            nullable: true,
            description: 'For invoices only: customer / Bill To name printed on the invoice, or null.',
          },
          issue_date: {
            type: 'STRING',
            nullable: true,
            description: 'For invoices only: invoice issue date formatted YYYY-MM-DD, or null.',
          },
          due_date: {
            type: 'STRING',
            nullable: true,
            description: 'For invoices only: payment due date formatted YYYY-MM-DD, or null.',
          },
          payment_status: {
            type: 'STRING',
            nullable: true,
            enum: ['unpaid', 'partially_paid', 'paid', 'unknown'],
            description: 'For invoices only: unpaid, partially_paid, paid, or unknown. Never assume an invoice is paid.',
          },
          amount_paid: {
            type: 'NUMBER',
            nullable: true,
            description: 'For invoices only: amount explicitly shown as already paid, or null.',
          },
          balance_due: {
            type: 'NUMBER',
            nullable: true,
            description: 'For invoices only: remaining balance/amount due printed on the invoice, or null.',
          },
          subtotal: {
            type: 'NUMBER',
            nullable: true,
            description: 'Pre-tax subtotal printed on the receipt or invoice, or null if not shown.',
          },
          tax: {
            type: 'NUMBER',
            nullable: true,
            description: 'Total sales tax (GST/HST/PST/QST) printed on the receipt or invoice, or null if not shown.',
          },
          tax_breakdown: {
            type: 'ARRAY',
            description: 'Individual printed tax lines (e.g. GST, HST, PST, QST). Empty array if none shown.',
            items: {
              type: 'OBJECT',
              properties: {
                label: {
                  type: 'STRING',
                  description: 'Tax label printed on the document (e.g., "ON HST", "GST", "BC PST").',
                },
                rate_percent: {
                  type: 'NUMBER',
                  nullable: true,
                  description: 'Tax rate percentage (e.g., 13, 5, 7) if printed, or null if not shown.',
                },
                amount: {
                  type: 'NUMBER',
                  nullable: true,
                  description: 'Dollar amount for this tax line, or null if unreadable.',
                },
              },
              required: ['label', 'rate_percent', 'amount'],
            },
          },
          total: {
            type: 'NUMBER',
            nullable: true,
            description: 'Final grand total amount paid or billed (or T4 Box 14 for T4 slips), or null if not shown.',
          },
          currency: {
            type: 'STRING',
            nullable: true,
            description: '3-letter ISO 4217 currency code (e.g. CAD, USD) only if explicitly shown or unambiguously indicated; otherwise null.',
          },
          transaction_type: {
            type: 'STRING',
            nullable: true,
            enum: ['income', 'expense'],
            description: 'Whether the document represents income or expense, or null if uncertain.',
          },
          category: {
            type: 'STRING',
            nullable: true,
            enum: [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES],
            description: 'Best matching PennyWise Pro category from the allowed enum, or null if uncertain.',
          },
          line_items: {
            type: 'ARRAY',
            description: 'Individual purchased goods or services printed on the receipt or invoice. Empty array for T4 slips or non-itemized documents.',
            items: {
              type: 'OBJECT',
              properties: {
                item_name: {
                  type: 'STRING',
                  description: 'Printed item or service description.',
                },
                quantity: {
                  type: 'NUMBER',
                  nullable: true,
                  description: 'Printed item quantity (> 0), or null if not explicitly shown.',
                },
                unit_price: {
                  type: 'NUMBER',
                  nullable: true,
                  description: 'Printed per-unit price (>= 0), or null if not explicitly shown.',
                },
                line_total: {
                  type: 'NUMBER',
                  nullable: true,
                  description: 'Printed extended line total (>= 0) for this item, or null if unreadable.',
                },
                uncertain: {
                  type: 'BOOLEAN',
                  description: 'True if any part of this line item was blurry, cut off, or ambiguous.',
                },
              },
              required: ['item_name', 'quantity', 'unit_price', 'line_total', 'uncertain'],
            },
          },
          t4_box14_employment_income: {
            type: 'NUMBER',
            nullable: true,
            description: 'For T4 slips only: Box 14 employment income. Must be null for receipts and invoices.',
          },
          t4_box22_income_tax_deducted: {
            type: 'NUMBER',
            nullable: true,
            description: 'For T4 slips only: Box 22 income tax deducted. Must be null for receipts and invoices.',
          },
          uncertain_fields: {
            type: 'ARRAY',
            items: { type: 'STRING' },
            description: 'List of field names that were missing, illegible, or uncertain.',
          },
          detected_document_type: {
            type: 'STRING',
            nullable: true,
            enum: ['receipt', 'invoice', 't4', 'statement', 'other'],
            description: 'Actual document type observed on the file. Set to "statement" if this is a bank or credit card account statement containing opening/closing balances and multiple posted account transactions.',
          },
          summary_note: {
            type: 'STRING',
            description: 'One concise factual sentence describing what was observed on the document for human review.',
          },
        },
        required: [
          'merchant',
          'date',
          'invoice_number',
          'customer_name',
          'issue_date',
          'due_date',
          'payment_status',
          'amount_paid',
          'balance_due',
          'subtotal',
          'tax',
          'tax_breakdown',
          'total',
          'currency',
          'transaction_type',
          'category',
          'line_items',
          't4_box14_employment_income',
          't4_box22_income_tax_deducted',
          'detected_document_type',
          'uncertain_fields',
          'summary_note',
        ],
      },
    },
  };
}

function isBalanceSummaryDescription(description: string | null): boolean {
  if (!description) return false;
  return /\b(opening\s+balance|closing\s+balance|previous\s+balance|ending\s+balance|new\s+balance|beginning\s+balance|balance\s+(brought|carried)?\s*forward|statement\s+balance|total\s+(deposits|withdrawals|credits|debits))\b/i.test(
    description.trim(),
  );
}

function isLikelyBankStatementFile(fileName: string): boolean {
  return /\b(bank[\s_-]*statement|statement|chequing|checking|savings[\s_-]*account|account[\s_-]*activity|estatement|e-statement|visa[\s_-]*statement|mastercard[\s_-]*statement|amex[\s_-]*statement)\b/i.test(
    fileName.trim(),
  );
}

function buildStatementRequestBody(params: {
  mimeType: string;
  base64Data: string;
  fileName: string;
}) {
  const { mimeType, base64Data, fileName } = params;

  const systemInstruction = [
    'You are a careful Canadian bank and credit card statement extraction engine for PennyWise Pro.',
    'Extract statement summary balances (opening_balance, closing_balance, total_deposits, total_withdrawals) separately from the individual posted transactions.',
    'Extract each individual posted transaction line visibly printed on the statement into the transactions array for human review.',
    'CRITICAL: NEVER include opening balance, closing balance, previous balance, ending balance, balance forward, page subtotals, or total deposits/withdrawals summary rows inside the transactions array.',
    'NEVER invent, interpolate, or summarize away missing dates, descriptions, deposits, withdrawals, or debit/credit directions.',
    'For each transaction line, populate deposit (positive number if money in / credit, else null), withdrawal (positive number if money out / debit, else null), amount (positive magnitude >= 0), and direction ("credit" for deposit/money in, "debit" for withdrawal/purchase/money out, or null if unclear).',
    'Format all dates strictly as YYYY-MM-DD using the statement year when month/day is shown alongside a clear statement period; if the year is missing or ambiguous, return null and list "date" in uncertain_fields.',
    `For debit transactions, choose category ONLY from: ${EXPENSE_CATEGORIES.join(', ')}.`,
    `For credit transactions, choose category ONLY from: ${INCOME_CATEGORIES.join(', ')}.`,
    'If a field is unreadable or uncertain, return null and list that field in uncertain_fields.',
    'Do not give tax advice or claim any transaction is approved or tax-deductible.',
  ].join(' ');

  return {
    system_instruction: {
      parts: [{ text: systemInstruction }],
    },
    contents: [
      {
        role: 'user',
        parts: [
          { inline_data: { mime_type: mimeType, data: base64Data } },
          {
            text: `Inspect this uploaded bank or card statement ("${fileName}"). Extract statement summary balances separately (opening_balance, closing_balance, total_deposits, total_withdrawals) and extract every individual posted transaction line (date, description, deposit, withdrawal, amount, direction, category) for human review. Do NOT treat opening or closing balances as transactions.`,
          },
        ],
      },
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          statement_institution: {
            type: 'STRING',
            nullable: true,
            description: 'Financial institution or card issuer name printed on the statement, or null if not shown.',
          },
          account_name: {
            type: 'STRING',
            nullable: true,
            description: 'Account type or name (e.g. Business Chequing, Everyday Savings), or null if not shown.',
          },
          account_last4: {
            type: 'STRING',
            nullable: true,
            description: 'Last 4 digits of the account or card number if printed (never full account numbers), else null.',
          },
          statement_period_start: {
            type: 'STRING',
            nullable: true,
            description: 'Statement start date (YYYY-MM-DD), or null if not shown.',
          },
          statement_period_end: {
            type: 'STRING',
            nullable: true,
            description: 'Statement end date (YYYY-MM-DD), or null if not shown.',
          },
          currency: {
            type: 'STRING',
            nullable: true,
            description: '3-letter ISO 4217 currency code (e.g. CAD, USD) if explicitly stated; otherwise null.',
          },
          opening_balance: {
            type: 'NUMBER',
            nullable: true,
            description: 'Printed opening / beginning / previous balance for the statement period (NOT a transaction), or null if not shown.',
          },
          closing_balance: {
            type: 'NUMBER',
            nullable: true,
            description: 'Printed closing / ending / new balance for the statement period (NOT a transaction), or null if not shown.',
          },
          total_deposits: {
            type: 'NUMBER',
            nullable: true,
            description: 'Printed summary total of deposits / credits (>= 0), or null if not shown.',
          },
          total_withdrawals: {
            type: 'NUMBER',
            nullable: true,
            description: 'Printed summary total of withdrawals / debits (>= 0), or null if not shown.',
          },
          transactions: {
            type: 'ARRAY',
            description: 'Individual posted statement transactions in printed order. Must NEVER contain opening/closing balance or summary rows.',
            items: {
              type: 'OBJECT',
              properties: {
                date: {
                  type: 'STRING',
                  nullable: true,
                  description: 'Transaction date (YYYY-MM-DD), or null if unreadable/ambiguous.',
                },
                description: {
                  type: 'STRING',
                  nullable: true,
                  description: 'Merchant or transaction description printed on the statement line, or null if unreadable.',
                },
                deposit: {
                  type: 'NUMBER',
                  nullable: true,
                  description: 'Positive deposit/credit amount if money entered the account, else null.',
                },
                withdrawal: {
                  type: 'NUMBER',
                  nullable: true,
                  description: 'Positive withdrawal/debit amount if money left the account, else null.',
                },
                amount: {
                  type: 'NUMBER',
                  nullable: true,
                  description: 'Positive transaction amount magnitude (>= 0), or null if unreadable.',
                },
                direction: {
                  type: 'STRING',
                  nullable: true,
                  enum: ['debit', 'credit'],
                  description: '"debit" for money out/withdrawal/expense, "credit" for money in/deposit/income, or null if uncertain.',
                },
                category: {
                  type: 'STRING',
                  nullable: true,
                  enum: [...EXPENSE_CATEGORIES, ...INCOME_CATEGORIES],
                  description: 'Suggested PennyWise Pro category matching direction, or null if uncertain.',
                },
                currency: {
                  type: 'STRING',
                  nullable: true,
                  description: '3-letter ISO currency code for this line item if shown, otherwise null.',
                },
                uncertain_fields: {
                  type: 'ARRAY',
                  items: { type: 'STRING' },
                  description: 'Fields on this transaction line that were missing or uncertain.',
                },
              },
              required: [
                'date',
                'description',
                'deposit',
                'withdrawal',
                'amount',
                'direction',
                'category',
                'currency',
                'uncertain_fields',
              ],
            },
          },
          uncertain_fields: {
            type: 'ARRAY',
            items: { type: 'STRING' },
            description: 'Document-level fields that were missing or uncertain.',
          },
          summary_note: {
            type: 'STRING',
            description: 'One concise factual sentence describing the statement for human review.',
          },
        },
        required: [
          'statement_institution',
          'account_name',
          'account_last4',
          'statement_period_start',
          'statement_period_end',
          'currency',
          'opening_balance',
          'closing_balance',
          'total_deposits',
          'total_withdrawals',
          'transactions',
          'uncertain_fields',
          'summary_note',
        ],
      },
    },
  };
}

async function invokeGeminiApi(params: {
  apiKey: string;
  model: string;
  requestBody: Record<string, unknown>;
}): Promise<Record<string, unknown>> {
  const { apiKey, model, requestBody } = params;
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  for (let attempt = 0; attempt <= MAX_GEMINI_RETRIES; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });

      if (response.ok) {
        const payload = await response.json();
        const candidate = payload?.candidates?.[0];
        const parts = candidate?.content?.parts;
        const rawText = Array.isArray(parts)
          ? parts
              .map((p: { text?: unknown }) => (typeof p?.text === 'string' ? p.text : ''))
              .join('')
          : '';

        if (!rawText.trim()) {
          const finishReason = candidate?.finishReason ?? 'UNKNOWN';
          throw new HttpError(
            502,
            `AI extraction returned an empty response (finishReason: ${finishReason}).`,
          );
        }

        try {
          return parseJsonObjectFromText(rawText);
        } catch {
          throw new HttpError(502, 'AI extraction returned malformed JSON that failed validation.');
        }
      }

      const retryable = response.status === 429 || response.status === 500 || response.status === 503;
      if (retryable && attempt < MAX_GEMINI_RETRIES) {
        await new Promise((resolve) => setTimeout(resolve, 700 * Math.pow(2, attempt)));
        continue;
      }

      if (response.status === 401 || response.status === 403) {
        throw new HttpError(
          502,
          'AI service rejected server credentials. Verify GEMINI_API_KEY in Edge Function secrets.',
        );
      }
      if (response.status === 404) {
        throw new HttpError(
          502,
          `Configured Gemini model ("${model}") was not found or is unavailable on the Gemini Developer API.`,
        );
      }
      if (response.status === 429) {
        throw new HttpError(
          503,
          'Gemini free-tier rate limit reached. Please wait briefly and try again.',
        );
      }

      throw new HttpError(502, `AI extraction upstream error (HTTP ${response.status}).`);
    } catch (err) {
      if (err instanceof HttpError) throw err;

      const isAbort = err instanceof DOMException && err.name === 'AbortError';
      if (attempt < MAX_GEMINI_RETRIES && !isAbort) {
        await new Promise((resolve) => setTimeout(resolve, 700 * Math.pow(2, attempt)));
        continue;
      }

      if (isAbort) {
        throw new HttpError(504, 'AI extraction timed out while processing the document.');
      }
      throw new HttpError(502, 'Unable to reach Gemini extraction service.');
    } finally {
      clearTimeout(timer);
    }
  }

  throw new HttpError(502, 'AI extraction failed after retries.');
}

// ==================== POST-VALIDATION PIPELINES ====================

function sanitizePositiveQuantity(value: unknown): number | null {
  const num = parseRawNumber(value);
  if (num === null || num <= 0 || num > 1_000_000) return null;
  return Math.round(num * 1000) / 1000;
}

function validateSingleDocumentExtraction(
  raw: RawSingleDocumentExtraction,
  documentType: DocumentType,
  existingTransactions: ExistingLedgerTx[],
): ValidatedSingleExtraction {
  const warnings: string[] = [];
  const uncertainSet = new Set<string>();
  let hasDiscrepancies = false;
  let hasMissingData = false;

  if (Array.isArray(raw.uncertain_fields)) {
    for (const item of raw.uncertain_fields) {
      const cleaned = sanitizeText(item, 60);
      if (cleaned) uncertainSet.add(cleaned);
    }
  }

  const merchant = sanitizeText(raw.merchant, 200);
  const date = sanitizeIsoDate(raw.date);
  if (raw.date !== null && raw.date !== undefined && raw.date !== '' && !date) {
    warnings.push('Date format could not be verified and was left blank for manual entry.');
    uncertainSet.add('date');
    hasMissingData = true;
  }

  const subtotal = sanitizeNonNegativeMoney(raw.subtotal);
  const tax = sanitizeNonNegativeMoney(raw.tax);
  const total = sanitizeNonNegativeMoney(raw.total);
  const currency = sanitizeCurrency(raw.currency);

  let transactionType = sanitizeTransactionType(raw.transaction_type);
  const category = matchAppCategory(raw.category, transactionType);

  if (!transactionType && category) {
    if ((INCOME_CATEGORIES as readonly string[]).includes(category)) {
      transactionType = 'income';
    } else if ((EXPENSE_CATEGORIES as readonly string[]).includes(category)) {
      transactionType = 'expense';
    }
  }

  if (raw.category && !category) {
    warnings.push('Extracted category did not match a PennyWise Pro category and requires manual selection.');
    uncertainSet.add('category');
    hasMissingData = true;
  }

  const isT4 = documentType === 't4';
  const isInvoice = documentType === 'invoice';
  const t4Income = isT4 ? sanitizeNonNegativeMoney(raw.t4_box14_employment_income) : null;
  const t4TaxDeducted = isT4 ? sanitizeNonNegativeMoney(raw.t4_box22_income_tax_deducted) : null;

  // Sanitize invoice-specific fields strictly without assuming an invoice is paid
  const invoiceNumber = isInvoice ? sanitizeText(raw.invoice_number, 80) : null;
  const customerName = isInvoice ? sanitizeText(raw.customer_name, 160) : null;
  const issueDate = isInvoice ? (sanitizeIsoDate(raw.issue_date) ?? date) : null;
  const dueDate = isInvoice ? sanitizeIsoDate(raw.due_date) : null;
  const amountPaid = isInvoice ? sanitizeNonNegativeMoney(raw.amount_paid) : null;
  const balanceDue = isInvoice ? sanitizeNonNegativeMoney(raw.balance_due) : null;

  let paymentStatus: InvoicePaymentStatus | null = null;
  if (isInvoice) {
    const rawStatus =
      typeof raw.payment_status === 'string'
        ? raw.payment_status.trim().toLowerCase().replace(/[\s-]+/g, '_')
        : '';
    if (
      rawStatus === 'unpaid' ||
      rawStatus === 'partially_paid' ||
      rawStatus === 'paid' ||
      rawStatus === 'unknown'
    ) {
      paymentStatus = rawStatus;
    } else {
      paymentStatus = 'unknown';
      uncertainSet.add('payment_status');
      hasMissingData = true;
    }

    if (paymentStatus === 'paid' && balanceDue !== null && balanceDue > 0.01) {
      warnings.push(
        `Invoice shows a remaining balance due (${balanceDue.toFixed(2)}); verify payment status carefully before marking paid.`,
      );
      uncertainSet.add('payment_status');
      hasDiscrepancies = true;
    }
    if (paymentStatus === 'unknown') {
      warnings.push(
        'Invoice payment status was not explicitly printed; confirm whether unpaid, partially paid, or paid (no expense transaction will be auto-created for unpaid/unknown invoices).',
      );
    }
  }

  // Sanitize & validate tax_breakdown without inventing values
  const taxBreakdown: ValidatedTaxBreakdownItem[] = [];
  if (!isT4 && Array.isArray(raw.tax_breakdown)) {
    for (const entry of (raw.tax_breakdown as RawTaxBreakdownItem[]).slice(0, 12)) {
      if (!entry || typeof entry !== 'object') continue;
      const label = sanitizeText(entry.label, 80);
      const ratePercent = sanitizeNonNegativeMoney(entry.rate_percent);
      const amount = sanitizeNonNegativeMoney(entry.amount);
      if (!label && ratePercent === null && amount === null) continue;
      taxBreakdown.push({
        label: label || 'Sales Tax',
        rate_percent: ratePercent,
        amount,
      });
    }
  }

  const taxBreakdownAmounts = taxBreakdown
    .map((t) => t.amount)
    .filter((a): a is number => a !== null);
  const taxBreakdownSum =
    taxBreakdownAmounts.length > 0
      ? Math.round(taxBreakdownAmounts.reduce((acc, n) => acc + n, 0) * 100) / 100
      : null;

  if (taxBreakdownSum !== null && tax !== null && Math.abs(taxBreakdownSum - tax) > 0.03) {
    warnings.push(
      `Tax breakdown sum (${taxBreakdownSum.toFixed(2)}) differs from total tax (${tax.toFixed(2)}); verify tax lines.`,
    );
    uncertainSet.add('tax');
    hasDiscrepancies = true;
  }

  // Sanitize & validate itemized receipt/invoice line items without inventing missing amounts
  const lineItems: ValidatedLineItem[] = [];
  let lineMathMismatchCount = 0;
  let missingLineTotalCount = 0;
  if (!isT4 && Array.isArray(raw.line_items)) {
    const rawItems = (raw.line_items as RawLineItem[]).slice(0, 150);
    for (let i = 0; i < rawItems.length; i++) {
      const entry = rawItems[i];
      if (!entry || typeof entry !== 'object') continue;

      const itemName = sanitizeText(entry.item_name, 200) ?? '';
      const quantity = sanitizePositiveQuantity(entry.quantity);
      const unitPrice = sanitizeNonNegativeMoney(entry.unit_price);
      const lineTotal = sanitizeNonNegativeMoney(entry.line_total);
      let uncertain = Boolean(entry.uncertain);

      if (!itemName && quantity === null && unitPrice === null && lineTotal === null) {
        continue;
      }

      if (!itemName || lineTotal === null) {
        uncertain = true;
        hasMissingData = true;
        if (lineTotal === null) missingLineTotalCount++;
      }

      if (quantity !== null && unitPrice !== null && lineTotal !== null) {
        const expected = Math.round(quantity * unitPrice * 100) / 100;
        if (Math.abs(expected - lineTotal) > 0.02) {
          uncertain = true;
          lineMathMismatchCount++;
          hasDiscrepancies = true;
        }
      }

      lineItems.push({
        id: `item-${lineItems.length + 1}`,
        item_name: itemName,
        quantity,
        unit_price: unitPrice,
        line_total: lineTotal,
        uncertain,
      });
    }
  }

  const lineTotals = lineItems
    .map((li) => li.line_total)
    .filter((v): v is number => v !== null);
  const itemsSum =
    lineTotals.length > 0
      ? Math.round(lineTotals.reduce((acc, n) => acc + n, 0) * 100) / 100
      : null;

  if (!isT4 && lineItems.length === 0 && (subtotal !== null || total !== null)) {
    warnings.push(
      'No individual line items were extracted from this receipt/invoice; inspect the document or add missing items manually.',
    );
    uncertainSet.add('line_items');
    hasMissingData = true;
  }

  if (missingLineTotalCount > 0) {
    warnings.push(
      `${missingLineTotalCount} line item(s) had missing or unreadable amounts and were left blank rather than guessed.`,
    );
    uncertainSet.add('line_items');
  }

  if (lineMathMismatchCount > 0) {
    warnings.push(
      `${lineMathMismatchCount} line item(s) had a quantity × unit price discrepancy against the line total.`,
    );
    uncertainSet.add('line_items');
  }

  if (itemsSum !== null && subtotal !== null && Math.abs(itemsSum - subtotal) > 0.05) {
    warnings.push(
      `Line items sum (${itemsSum.toFixed(2)}) differs from subtotal (${subtotal.toFixed(2)}) by ${Math.abs(itemsSum - subtotal).toFixed(2)}; check for missing items, discounts, or fees.`,
    );
    uncertainSet.add('subtotal');
    hasDiscrepancies = true;
  }

  const effectiveTax = tax ?? taxBreakdownSum;
  if (subtotal !== null && effectiveTax !== null && total !== null) {
    const expectedTotal = Math.round((subtotal + effectiveTax) * 100) / 100;
    if (Math.abs(expectedTotal - total) > 0.05) {
      warnings.push(
        `Subtotal (${subtotal.toFixed(2)}) + tax (${effectiveTax.toFixed(2)}) differs from total (${total.toFixed(2)}); verify figures against the document.`,
      );
      uncertainSet.add('total');
      hasDiscrepancies = true;
    }
  }

  if (currency && currency !== 'CAD') {
    warnings.push(`Document currency detected as ${currency}; confirm CAD equivalent before saving.`);
  }

  const dupMatch = findLedgerDuplicates(
    { date, amount: total, transaction_type: transactionType, text: merchant },
    existingTransactions,
  );
  if (dupMatch.matchedIds.length > 0) {
    warnings.push(
      `Potential duplicate detected against ${dupMatch.matchedIds.length} existing ledger transaction(s); verify before creating a new transaction.`,
    );
  }

  const noteParts: string[] = [];
  const modelNote = sanitizeText(raw.summary_note, 320);
  if (modelNote) noteParts.push(modelNote);

  const breakdownBits: string[] = [];
  if (!isT4) breakdownBits.push(`Items: ${lineItems.length}`);
  if (currency) breakdownBits.push(`Currency: ${currency}`);
  if (subtotal !== null) breakdownBits.push(`Subtotal: ${subtotal.toFixed(2)}`);
  if (effectiveTax !== null) breakdownBits.push(`Tax: ${effectiveTax.toFixed(2)}`);
  if (total !== null) breakdownBits.push(`Total: ${total.toFixed(2)}`);
  if (breakdownBits.length > 0) {
    noteParts.push(`Detected figures — ${breakdownBits.join(' · ')}.`);
  }

  if (warnings.length > 0) {
    noteParts.push(`Review notices: ${warnings.join(' ')}`);
  }

  const uncertainFields = Array.from(uncertainSet);
  if (uncertainFields.length > 0) {
    noteParts.push(`Fields needing review: ${uncertainFields.join(', ')}.`);
  }

  const summaryNote =
    noteParts.join(' ').slice(0, 1000) ||
    'AI extraction completed. Human review and confirmation are required before saving.';

  return {
    merchant,
    date: isInvoice ? (issueDate ?? date) : date,
    invoice_number: invoiceNumber,
    customer_name: customerName,
    issue_date: issueDate,
    due_date: dueDate,
    payment_status: paymentStatus,
    amount_paid: amountPaid,
    balance_due: balanceDue,
    subtotal,
    tax: effectiveTax,
    tax_breakdown: taxBreakdown,
    total,
    currency,
    transaction_type: transactionType,
    category,
    line_items: lineItems,
    t4_box14_employment_income: t4Income,
    t4_box22_income_tax_deducted: t4TaxDeducted,
    uncertain_fields: uncertainFields,
    validation_warnings: warnings,
    calculation_check: {
      items_sum: itemsSum,
      tax_breakdown_sum: taxBreakdownSum,
      has_discrepancies: hasDiscrepancies,
      has_missing_data: hasMissingData,
    },
    duplicate_check: {
      is_potential_duplicate: dupMatch.matchedIds.length > 0,
      match_reason: dupMatch.reason,
      matched_transaction_ids: dupMatch.matchedIds,
    },
    summary_note: summaryNote,
  };
}

async function validateStatementExtraction(
  raw: RawStatementExtraction,
  doc: DocumentRow,
  existingTransactions: ExistingLedgerTx[],
): Promise<ValidatedStatementExtraction> {
  const warnings: string[] = [];
  const docUncertainSet = new Set<string>();

  if (Array.isArray(raw.uncertain_fields)) {
    for (const item of raw.uncertain_fields) {
      const cleaned = sanitizeText(item, 60);
      if (cleaned) docUncertainSet.add(cleaned);
    }
  }

  const institution = sanitizeText(raw.statement_institution, 160);
  const accountName = sanitizeText(raw.account_name, 120);
  const accountLast4 = sanitizeText(raw.account_last4, 8)?.replace(/[^0-9]/g, '').slice(-4) || null;
  const periodStart = sanitizeIsoDate(raw.statement_period_start);
  const periodEnd = sanitizeIsoDate(raw.statement_period_end);
  const statementCurrency = sanitizeCurrency(raw.currency);

  const rawOpening = parseRawNumber(raw.opening_balance);
  const openingBalance =
    rawOpening !== null && Math.abs(rawOpening) <= 9_999_999_999.99
      ? Math.round(rawOpening * 100) / 100
      : null;
  const rawClosing = parseRawNumber(raw.closing_balance);
  const closingBalance =
    rawClosing !== null && Math.abs(rawClosing) <= 9_999_999_999.99
      ? Math.round(rawClosing * 100) / 100
      : null;
  const printedTotalDeposits = sanitizeNonNegativeMoney(raw.total_deposits);
  const printedTotalWithdrawals = sanitizeNonNegativeMoney(raw.total_withdrawals);

  const rawItems = Array.isArray(raw.transactions) ? (raw.transactions as Array<RawStatementItem & { deposit?: unknown; withdrawal?: unknown }>) : [];
  const truncated = rawItems.length > MAX_STATEMENT_ITEMS;
  const boundedItems = rawItems.slice(0, MAX_STATEMENT_ITEMS);

  if (truncated) {
    warnings.push(
      `Statement contained ${rawItems.length} rows; only the first ${MAX_STATEMENT_ITEMS} were extracted. Split large statements to review remaining rows.`,
    );
  }
  if (statementCurrency && statementCurrency !== 'CAD') {
    warnings.push(
      `Statement currency detected as ${statementCurrency}; confirm CAD equivalents during individual review.`,
    );
  }

  const validatedItems: ValidatedStatementItem[] = [];
  const fingerprintToIndices = new Map<string, number[]>();

  for (let i = 0; i < boundedItems.length; i++) {
    const rawItem = boundedItems[i];
    if (!rawItem || typeof rawItem !== 'object') continue;

    const itemUncertain = new Set<string>();
    if (Array.isArray(rawItem.uncertain_fields)) {
      for (const field of rawItem.uncertain_fields) {
        const cleaned = sanitizeText(field, 60);
        if (cleaned) itemUncertain.add(cleaned);
      }
    }

    const date = sanitizeIsoDate(rawItem.date);
    if (!date) itemUncertain.add('date');

    const description = sanitizeText(rawItem.description, 240);
    if (!description) itemUncertain.add('description');

    // Never include opening/closing/summary balance rows as transactions
    if (isBalanceSummaryDescription(description)) {
      continue;
    }

    const rawDeposit = sanitizeNonNegativeMoney(rawItem.deposit);
    const rawWithdrawal = sanitizeNonNegativeMoney(rawItem.withdrawal);
    const positiveDeposit = rawDeposit !== null && rawDeposit > 0 ? rawDeposit : null;
    const positiveWithdrawal = rawWithdrawal !== null && rawWithdrawal > 0 ? rawWithdrawal : null;

    let direction = sanitizeDirection(rawItem.direction);
    if (!direction) {
      if (positiveDeposit !== null && positiveWithdrawal === null) direction = 'credit';
      else if (positiveWithdrawal !== null && positiveDeposit === null) direction = 'debit';
    }

    const rawNum = parseRawNumber(rawItem.amount);
    let amount: number | null = positiveDeposit ?? positiveWithdrawal ?? null;

    if (amount === null && rawNum !== null && Math.abs(rawNum) <= 9_999_999_999.99) {
      if (rawNum >= 0) {
        amount = Math.round(rawNum * 100) / 100;
      } else if (direction === 'debit') {
        amount = Math.round(Math.abs(rawNum) * 100) / 100;
      } else if (direction === null) {
        amount = Math.round(Math.abs(rawNum) * 100) / 100;
        itemUncertain.add('direction');
      } else {
        amount = null;
        direction = null;
        itemUncertain.add('amount');
        itemUncertain.add('direction');
      }
    } else if (amount === null) {
      itemUncertain.add('amount');
    }

    if (!direction) itemUncertain.add('direction');

    const deposit = direction === 'credit' ? (positiveDeposit ?? amount) : null;
    const withdrawal = direction === 'debit' ? (positiveWithdrawal ?? amount) : null;

    const transactionType: TransactionType | null =
      direction === 'debit' ? 'expense' : direction === 'credit' ? 'income' : null;

    const category = matchAppCategory(rawItem.category, transactionType);
    if (rawItem.category && !category) {
      itemUncertain.add('category');
    }

    const itemCurrency = sanitizeCurrency(rawItem.currency) ?? statementCurrency;

    if (!date && !description && amount === null) {
      continue;
    }

    const normDesc = normalizeDescriptionForMatch(description);
    const itemIndex = validatedItems.length;
    const fingerprintSource = [
      doc.client_id,
      date ?? 'no-date',
      direction ?? 'no-dir',
      amount !== null ? amount.toFixed(2) : 'no-amt',
      normDesc || 'no-desc',
    ].join('|');

    const dedupeFingerprint = await computeSha256Hex(fingerprintSource);

    const ledgerDup = findLedgerDuplicates(
      { date, amount, transaction_type: transactionType, text: description },
      existingTransactions,
    );

    const priorIndices = fingerprintToIndices.get(dedupeFingerprint) ?? [];
    fingerprintToIndices.set(dedupeFingerprint, [...priorIndices, itemIndex]);

    validatedItems.push({
      item_index: itemIndex,
      line_index: itemIndex,
      line_id: `${doc.id}:${itemIndex}:${dedupeFingerprint.slice(0, 12)}`,
      date,
      description,
      deposit,
      withdrawal,
      amount,
      direction,
      transaction_type: transactionType,
      category,
      currency: itemCurrency,
      uncertain_fields: Array.from(itemUncertain),
      review_status: 'pending_review',
      requires_individual_review: true,
      dedupe_fingerprint: dedupeFingerprint,
      duplicate_check: {
        is_potential_duplicate: ledgerDup.matchedIds.length > 0,
        match_reason: ledgerDup.reason,
        matched_transaction_ids: ledgerDup.matchedIds,
        matched_statement_item_indices: [],
      },
    });
  }

  for (const indices of fingerprintToIndices.values()) {
    if (indices.length > 1) {
      for (const idx of indices) {
        const item = validatedItems[idx];
        const peers = indices.filter((other) => other !== idx);
        item.duplicate_check.matched_statement_item_indices = peers;
        item.duplicate_check.is_potential_duplicate = true;
        if (!item.duplicate_check.match_reason) {
          item.duplicate_check.match_reason = 'intra_statement_duplicate';
        }
      }
    }
  }

  let debitCount = 0;
  let creditCount = 0;
  let uncertainDirectionCount = 0;
  let ledgerDuplicateCount = 0;
  let intraStatementDuplicateCount = 0;
  let potentialDuplicateCount = 0;
  let computedDeposits = 0;
  let computedWithdrawals = 0;

  for (const item of validatedItems) {
    if (item.direction === 'debit') {
      debitCount++;
      computedWithdrawals += item.withdrawal ?? item.amount ?? 0;
    } else if (item.direction === 'credit') {
      creditCount++;
      computedDeposits += item.deposit ?? item.amount ?? 0;
    } else {
      uncertainDirectionCount++;
    }

    if (item.duplicate_check.is_potential_duplicate) potentialDuplicateCount++;
    if (item.duplicate_check.matched_transaction_ids.length > 0) ledgerDuplicateCount++;
    if (item.duplicate_check.matched_statement_item_indices.length > 0) {
      intraStatementDuplicateCount++;
    }
  }

  const totalDeposits =
    printedTotalDeposits ?? (validatedItems.length > 0 ? Math.round(computedDeposits * 100) / 100 : null);
  const totalWithdrawals =
    printedTotalWithdrawals ?? (validatedItems.length > 0 ? Math.round(computedWithdrawals * 100) / 100 : null);

  if (validatedItems.length === 0) {
    warnings.push(
      'No individual statement transactions could be reliably extracted; inspect the document or record items manually.',
    );
  }
  if (potentialDuplicateCount > 0) {
    warnings.push(
      `${potentialDuplicateCount} extracted transaction(s) matched existing ledger records or repeated statement lines and must be individually reviewed to avoid duplicates.`,
    );
  }

  const noteParts: string[] = [];
  const modelNote = sanitizeText(raw.summary_note, 260);
  if (modelNote) noteParts.push(modelNote);

  const periodText =
    periodStart && periodEnd
      ? ` (${periodStart} to ${periodEnd})`
      : periodEnd
        ? ` (ending ${periodEnd})`
        : '';

  noteParts.push(
    `Extracted ${validatedItems.length} statement transaction(s)${periodText}: ${debitCount} withdrawal(s), ${creditCount} deposit(s)${
      uncertainDirectionCount > 0 ? `, ${uncertainDirectionCount} direction-uncertain` : ''
    }${statementCurrency ? `, Currency: ${statementCurrency}` : ''}. Opening and closing balances are tracked separately and excluded from transaction imports.`,
  );

  if (warnings.length > 0) {
    noteParts.push(`Review notices: ${warnings.join(' ')}`);
  }

  return {
    statement_institution: institution,
    account_name: accountName,
    account_last4: accountLast4,
    statement_period_start: periodStart,
    statement_period_end: periodEnd,
    currency: statementCurrency,
    opening_balance: openingBalance,
    closing_balance: closingBalance,
    total_deposits: totalDeposits,
    total_withdrawals: totalWithdrawals,
    transactions: validatedItems,
    truncated,
    uncertain_fields: Array.from(docUncertainSet),
    validation_warnings: warnings,
    duplicate_summary: {
      total_extracted: validatedItems.length,
      debit_count: debitCount,
      credit_count: creditCount,
      uncertain_direction_count: uncertainDirectionCount,
      potential_duplicate_count: potentialDuplicateCount,
      ledger_duplicate_count: ledgerDuplicateCount,
      intra_statement_duplicate_count: intraStatementDuplicateCount,
    },
    summary_note: noteParts.join(' ').slice(0, 1000),
  };
}

// ==================== EDGE FUNCTION ENTRYPOINT ====================

Deno.serve(async (req: Request): Promise<Response> => {
  const cors = resolveCors(req);

  if (!cors.configured) {
    return jsonResponse(
      { error: 'Server CORS allowlist (ALLOWED_ORIGINS) is not configured.' },
      500,
      cors.headers,
    );
  }

  if (req.method === 'OPTIONS') {
    if (!cors.allowed) {
      return jsonResponse({ error: 'Origin not allowed.' }, 403, cors.headers);
    }
    return new Response('ok', { status: 200, headers: cors.headers });
  }

  if (!cors.allowed) {
    return jsonResponse({ error: 'Origin not allowed.' }, 403, cors.headers);
  }

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed. Use POST.' }, 405, cors.headers);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const geminiApiKey = Deno.env.get('GEMINI_API_KEY');
  const configuredModel = Deno.env.get('GEMINI_MODEL')?.trim() || DEFAULT_GEMINI_MODEL;

  if (!supabaseUrl || !supabaseAnonKey || !serviceRoleKey) {
    return jsonResponse(
      { error: 'Supabase runtime environment is not configured.' },
      500,
      cors.headers,
    );
  }

  if (!geminiApiKey) {
    return jsonResponse(
      { error: 'GEMINI_API_KEY is not configured in Supabase Edge Function secrets.' },
      500,
      cors.headers,
    );
  }

  if (!MODEL_ID_REGEX.test(configuredModel)) {
    return jsonResponse(
      { error: 'Configured GEMINI_MODEL secret is invalid.' },
      500,
      cors.headers,
    );
  }

  // 1. Authenticate caller via Bearer JWT
  const authHeader = req.headers.get('Authorization');
  if (!authHeader || !/^Bearer\s+\S+$/i.test(authHeader)) {
    return jsonResponse({ error: 'Missing or malformed Authorization header.' }, 401, cors.headers);
  }

  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: authHeader } },
  });

  const {
    data: { user },
    error: authError,
  } = await userClient.auth.getUser();

  if (authError || !user) {
    return jsonResponse({ error: 'Unauthorized session.' }, 401, cors.headers);
  }

  // 2. Parse & validate request payload (exact frontend contract: { documentId })
  let documentId: string;
  try {
    const body = await req.json();
    if (!body || typeof body !== 'object' || typeof body.documentId !== 'string') {
      return jsonResponse({ error: 'Request body must include a valid documentId.' }, 400, cors.headers);
    }
    documentId = body.documentId.trim();
    if (!UUID_REGEX.test(documentId)) {
      return jsonResponse({ error: 'documentId must be a valid UUID.' }, 400, cors.headers);
    }
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400, cors.headers);
  }

  // 3. Authorize document access strictly through caller-scoped RLS (`userClient`)
  const { data: docData, error: docError } = await userClient
    .from('documents')
    .select(
      'id, client_id, uploaded_by, file_name, storage_path, mime_type, file_size_bytes, document_type, status',
    )
    .eq('id', documentId)
    .maybeSingle();

  if (docError) {
    return jsonResponse({ error: 'Unable to verify document access.' }, 500, cors.headers);
  }
  if (!docData) {
    return jsonResponse({ error: 'Document not found or access denied.' }, 404, cors.headers);
  }

  const authorizedDoc = docData as DocumentRow;

  // Defense-in-depth authorization: caller must be the owning client OR an active assigned admin
  if (authorizedDoc.client_id !== user.id) {
    const [{ data: callerProfile, error: profileErr }, { data: assignment, error: assignErr }] =
      await Promise.all([
        userClient
          .from('profiles')
          .select('id, role')
          .eq('id', user.id)
          .maybeSingle(),
        userClient
          .from('client_admin_assignments')
          .select('id')
          .eq('client_id', authorizedDoc.client_id)
          .eq('admin_id', user.id)
          .eq('active', true)
          .maybeSingle(),
      ]);

    if (profileErr || assignErr || callerProfile?.role !== 'admin' || !assignment) {
      return jsonResponse({ error: 'Document not found or access denied.' }, 403, cors.headers);
    }
  }

  // 4. Validate document status, media type, file size metadata, and storage path
  if (authorizedDoc.status === 'Confirmed' || authorizedDoc.status === 'Client Confirmed') {
    return jsonResponse(
      { error: 'Confirmed documents are locked and cannot be re-extracted.' },
      409,
      cors.headers,
    );
  }
  if (authorizedDoc.status === 'Processing') {
    return jsonResponse(
      { error: 'Document extraction is already in progress.' },
      409,
      cors.headers,
    );
  }
  if (!ALLOWED_MIME_TYPES.has(authorizedDoc.mime_type)) {
    return jsonResponse(
      { error: 'Unsupported document type. Only PDF, JPG, and PNG files are supported.' },
      415,
      cors.headers,
    );
  }
  if (
    !Number.isFinite(authorizedDoc.file_size_bytes) ||
    authorizedDoc.file_size_bytes <= 0 ||
    authorizedDoc.file_size_bytes > MAX_FILE_SIZE_BYTES
  ) {
    return jsonResponse(
      { error: 'Document exceeds the 10 MB maximum file size limit.' },
      413,
      cors.headers,
    );
  }
  if (!isValidStoragePath(authorizedDoc.storage_path, authorizedDoc.client_id)) {
    return jsonResponse(
      { error: 'Invalid private storage path for requested document.' },
      400,
      cors.headers,
    );
  }

  // 5. Read existing extraction & verified-transaction lock checks using caller-scoped `userClient` (RLS-enforced)
  const [
    { data: existingExtraction, error: extCheckErr },
    { data: verifiedTx, error: txCheckErr },
  ] = await Promise.all([
    userClient
      .from('document_extractions')
      .select('id, reviewed_at, confirmed_transaction_id')
      .eq('document_id', authorizedDoc.id)
      .eq('client_id', authorizedDoc.client_id)
      .maybeSingle(),
    userClient
      .from('transactions')
      .select('id')
      .eq('client_id', authorizedDoc.client_id)
      .eq('receipt_document_id', authorizedDoc.id)
      .eq('status', 'verified')
      .limit(1)
      .maybeSingle(),
  ]);

  if (extCheckErr || txCheckErr) {
    return jsonResponse({ error: 'Unable to verify document lock status.' }, 500, cors.headers);
  }

  if (existingExtraction?.reviewed_at || existingExtraction?.confirmed_transaction_id || verifiedTx) {
    return jsonResponse(
      { error: 'Documents linked to reviewed extractions or verified transactions are locked.' },
      409,
      cors.headers,
    );
  }

  // 6. Download private file from `financial-documents` using `userClient` (Storage RLS-enforced!)
  const { data: fileBlob, error: downloadError } = await userClient.storage
    .from(STORAGE_BUCKET)
    .download(authorizedDoc.storage_path);

  if (downloadError || !fileBlob) {
    return jsonResponse(
      { error: 'Stored document file could not be retrieved from private storage.' },
      404,
      cors.headers,
    );
  }

  const arrayBuffer = await fileBlob.arrayBuffer();
  if (arrayBuffer.byteLength === 0 || arrayBuffer.byteLength > MAX_FILE_SIZE_BYTES) {
    return jsonResponse(
      { error: 'Stored file is empty or exceeds the 10 MB extraction limit.' },
      413,
      cors.headers,
    );
  }

  const fileBytes = new Uint8Array(arrayBuffer);
  if (!matchesMagicBytes(fileBytes, authorizedDoc.mime_type)) {
    return jsonResponse(
      { error: 'File contents do not match the declared PDF, JPG, or PNG media type.' },
      415,
      cors.headers,
    );
  }

  // 7. Create privileged client ONLY after full caller authorization & Storage RLS download succeed.
  //    Privileged writes are strictly limited to:
  //      (a) transitioning `public.documents.status` for `authorizedDoc.id` + `authorizedDoc.client_id`
  //      (b) writing unreviewed draft rows in `public.document_extractions` for `authorizedDoc.id` + `authorizedDoc.client_id`
  //    (Required because schema v3 triggers block clients from mutating `documents.status` or inserting `document_extractions` directly.)
  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Optimistically lock document status -> Processing (triggers schema v3 `trg_audit_document_events`)
  const { data: lockedDoc, error: lockErr } = await adminClient
    .from('documents')
    .update({ status: 'Processing' })
    .eq('id', authorizedDoc.id)
    .eq('client_id', authorizedDoc.client_id)
    .in('status', ['Uploaded', 'Failed', 'Review Required'])
    .select('id')
    .maybeSingle();

  if (lockErr || !lockedDoc) {
    return jsonResponse(
      { error: 'Document status changed concurrently; please refresh and retry.' },
      409,
      cors.headers,
    );
  }

  try {
    const base64Data = encodeBase64(fileBytes);
    let isStatement =
      authorizedDoc.document_type === 'statement' ||
      (authorizedDoc.document_type === 'other' && isLikelyBankStatementFile(authorizedDoc.file_name));

    // 8. Invoke Gemini Developer API server-side
    const requestBody = isStatement
      ? buildStatementRequestBody({
          mimeType: authorizedDoc.mime_type,
          base64Data,
          fileName: authorizedDoc.file_name,
        })
      : buildSingleDocumentRequestBody({
          mimeType: authorizedDoc.mime_type,
          base64Data,
          fileName: authorizedDoc.file_name,
          documentType: authorizedDoc.document_type,
        });

    let rawAiResponse = await invokeGeminiApi({
      apiKey: geminiApiKey,
      model: configuredModel,
      requestBody,
    });

    // Auto-detect bank statements even when uploaded as Receipt / Other:
    // Re-run with the dedicated multi-transaction bank statement schema so closing balance is NEVER treated as a single transaction.
    if (
      !isStatement &&
      authorizedDoc.document_type !== 't4' &&
      authorizedDoc.document_type !== 'invoice' &&
      (rawAiResponse.detected_document_type === 'statement' ||
        isLikelyBankStatementFile(authorizedDoc.file_name))
    ) {
      isStatement = true;
      rawAiResponse = await invokeGeminiApi({
        apiKey: geminiApiKey,
        model: configuredModel,
        requestBody: buildStatementRequestBody({
          mimeType: authorizedDoc.mime_type,
          base64Data,
          fileName: authorizedDoc.file_name,
        }),
      });
    }

    // 9. Fetch caller-scoped existing ledger transactions via `userClient` (RLS-enforced) for duplicate detection
    let txQuery = userClient
      .from('transactions')
      .select('id, type, amount, merchant, description, transaction_date, status, receipt_document_id')
      .eq('client_id', authorizedDoc.client_id)
      .order('transaction_date', { ascending: false })
      .limit(500);

    if (isStatement) {
      const rawTxList = Array.isArray((rawAiResponse as RawStatementExtraction).transactions)
        ? ((rawAiResponse as RawStatementExtraction).transactions as RawStatementItem[])
        : [];
      const parsedDates = rawTxList
        .map((item) => sanitizeIsoDate(item?.date))
        .filter((d): d is string => Boolean(d))
        .sort();
      if (parsedDates.length > 0) {
        txQuery = txQuery
          .gte('transaction_date', shiftIsoDate(parsedDates[0], -3))
          .lte('transaction_date', shiftIsoDate(parsedDates[parsedDates.length - 1], 3));
      }
    } else {
      const singleDate = sanitizeIsoDate((rawAiResponse as RawSingleDocumentExtraction).date);
      if (singleDate) {
        txQuery = txQuery
          .gte('transaction_date', shiftIsoDate(singleDate, -3))
          .lte('transaction_date', shiftIsoDate(singleDate, 3));
      }
    }

    const { data: ledgerRows } = await txQuery;
    const existingLedgerTxs: ExistingLedgerTx[] = (ledgerRows ?? []).map((row) => ({
      id: String(row.id),
      type: row.type as TransactionType,
      amount: Number(row.amount),
      merchant: String(row.merchant ?? ''),
      description: String(row.description ?? ''),
      transaction_date: String(row.transaction_date),
      status: row.status as 'recorded' | 'verified',
      receipt_document_id: row.receipt_document_id ? String(row.receipt_document_id) : null,
    }));

    // 10. Validate AI output & assemble exact `public.document_extractions` payload
    interface BaseExtractionWritePayload {
      suggested_transaction_type: TransactionType | null;
      suggested_date: string | null;
      suggested_amount: number | null;
      suggested_merchant: string | null;
      suggested_category: string | null;
      suggested_income: number | null;
      suggested_tax_deducted: number | null;
      summary_note: string;
      raw_ai_payload: Record<string, unknown>;
      reviewed_by: null;
      reviewed_at: null;
      confirmed_transaction_id: null;
    }

    interface ExtendedItemizedColumns {
      suggested_subtotal: number | null;
      suggested_tax_amount: number | null;
      suggested_tax_breakdown: ValidatedTaxBreakdownItem[];
      suggested_currency: string | null;
      line_items: ValidatedLineItem[];
    }

    interface ExtendedInvoiceColumns {
      invoice_number: string | null;
      customer_name: string | null;
      issue_date: string | null;
      due_date: string | null;
      payment_status: InvoicePaymentStatus | null;
      amount_paid: number | null;
      balance_due: number | null;
    }

    let baseWritePayload: BaseExtractionWritePayload;
    let itemizedColumns: ExtendedItemizedColumns;
    let invoiceColumns: ExtendedInvoiceColumns | null = null;

    if (isStatement) {
      const validatedStatement = await validateStatementExtraction(
        rawAiResponse as RawStatementExtraction,
        authorizedDoc,
        existingLedgerTxs,
      );

      baseWritePayload = {
        suggested_transaction_type: null,
        suggested_date:
          validatedStatement.statement_period_end ?? validatedStatement.statement_period_start,
        suggested_amount: null,
        suggested_merchant: validatedStatement.statement_institution,
        suggested_category: null,
        suggested_income: null,
        suggested_tax_deducted: null,
        summary_note: validatedStatement.summary_note,
        raw_ai_payload: {
          schema_version: 4,
          extraction_mode: 'statement_multi',
          detected_document_type: 'statement',
          model: configuredModel,
          extracted_at: new Date().toISOString(),
          triggered_by: user.id,
          document_type: 'statement',
          requires_individual_review: true,
          statement_metadata: {
            institution: validatedStatement.statement_institution,
            account_name: validatedStatement.account_name,
            account_last4: validatedStatement.account_last4,
            period_start: validatedStatement.statement_period_start,
            period_end: validatedStatement.statement_period_end,
            currency: validatedStatement.currency,
            opening_balance: validatedStatement.opening_balance,
            closing_balance: validatedStatement.closing_balance,
            total_deposits: validatedStatement.total_deposits,
            total_withdrawals: validatedStatement.total_withdrawals,
            truncated: validatedStatement.truncated,
          },
          duplicate_summary: validatedStatement.duplicate_summary,
          statement_transactions: validatedStatement.transactions,
          uncertain_fields: validatedStatement.uncertain_fields,
          validation_warnings: validatedStatement.validation_warnings,
        },
        reviewed_by: null,
        reviewed_at: null,
        confirmed_transaction_id: null,
      };

      itemizedColumns = {
        suggested_subtotal: null,
        suggested_tax_amount: null,
        suggested_tax_breakdown: [],
        suggested_currency: validatedStatement.currency,
        line_items: [],
      };
    } else {
      const validatedSingle = validateSingleDocumentExtraction(
        rawAiResponse as RawSingleDocumentExtraction,
        authorizedDoc.document_type,
        existingLedgerTxs,
      );

      baseWritePayload = {
        suggested_transaction_type: validatedSingle.transaction_type,
        suggested_date: validatedSingle.date,
        suggested_amount: validatedSingle.total,
        suggested_merchant: validatedSingle.merchant,
        suggested_category: validatedSingle.category,
        suggested_income: validatedSingle.t4_box14_employment_income,
        suggested_tax_deducted: validatedSingle.t4_box22_income_tax_deducted,
        summary_note: validatedSingle.summary_note,
        raw_ai_payload: {
          schema_version: 3,
          extraction_mode: 'single_document',
          model: configuredModel,
          extracted_at: new Date().toISOString(),
          triggered_by: user.id,
          document_type: authorizedDoc.document_type,
          requires_individual_review: true,
          fields: {
            merchant: validatedSingle.merchant,
            date: validatedSingle.date,
            subtotal: validatedSingle.subtotal,
            tax: validatedSingle.tax,
            tax_breakdown: validatedSingle.tax_breakdown,
            total: validatedSingle.total,
            currency: validatedSingle.currency,
            transaction_type: validatedSingle.transaction_type,
            category: validatedSingle.category,
            line_items: validatedSingle.line_items,
            t4_box14_employment_income: validatedSingle.t4_box14_employment_income,
            t4_box22_income_tax_deducted: validatedSingle.t4_box22_income_tax_deducted,
            ...(authorizedDoc.document_type === 'invoice'
              ? {
                  invoice_number: validatedSingle.invoice_number,
                  customer_name: validatedSingle.customer_name,
                  issue_date: validatedSingle.issue_date,
                  due_date: validatedSingle.due_date,
                  payment_status: validatedSingle.payment_status,
                  amount_paid: validatedSingle.amount_paid,
                  balance_due: validatedSingle.balance_due,
                }
              : {}),
          },
          calculation_check: validatedSingle.calculation_check,
          duplicate_check: validatedSingle.duplicate_check,
          uncertain_fields: validatedSingle.uncertain_fields,
          validation_warnings: validatedSingle.validation_warnings,
        },
        reviewed_by: null,
        reviewed_at: null,
        confirmed_transaction_id: null,
      };

      itemizedColumns = {
        suggested_subtotal: validatedSingle.subtotal,
        suggested_tax_amount: validatedSingle.tax,
        suggested_tax_breakdown: validatedSingle.tax_breakdown,
        suggested_currency: validatedSingle.currency,
        line_items: validatedSingle.line_items,
      };

      if (authorizedDoc.document_type === 'invoice') {
        invoiceColumns = {
          invoice_number: validatedSingle.invoice_number,
          customer_name: validatedSingle.customer_name,
          issue_date: validatedSingle.issue_date,
          due_date: validatedSingle.due_date,
          payment_status: validatedSingle.payment_status,
          amount_paid: validatedSingle.amount_paid,
          balance_due: validatedSingle.balance_due,
        };
      }
    }

    // 11. Scoped write to `public.document_extractions` (NEVER overwrites a reviewed/confirmed row; NEVER touches `transactions`)
    //     Attempts to write the additive itemized columns first; if migration 20261120_itemized_extractions.sql
    //     has not been applied yet (PostgreSQL 42703 / PostgREST PGRST204), falls back cleanly to base columns
    //     while preserving full itemized data inside `raw_ai_payload`.
    const isMissingColumnErr = (err: { code?: string; message?: string } | null): boolean => {
      if (!err) return false;
      const code = err.code ?? '';
      const msg = (err.message ?? '').toLowerCase();
      return code === '42703' || code === 'PGRST204' || msg.includes('column') && msg.includes('schema cache');
    };

    const writeExtractionRow = async (
      payload: Record<string, unknown>,
    ): Promise<{ data: Record<string, unknown> | null; error: { code?: string; message?: string } | null }> => {
      if (existingExtraction?.id) {
        const res = await adminClient
          .from('document_extractions')
          .update(payload)
          .eq('id', existingExtraction.id)
          .eq('document_id', authorizedDoc.id)
          .eq('client_id', authorizedDoc.client_id)
          .is('reviewed_at', null)
          .is('confirmed_transaction_id', null)
          .select('*')
          .maybeSingle();
        return { data: res.data as Record<string, unknown> | null, error: res.error };
      }
      const res = await adminClient
        .from('document_extractions')
        .insert({
          document_id: authorizedDoc.id,
          client_id: authorizedDoc.client_id,
          ...payload,
        })
        .select('*')
        .single();
      return { data: res.data as Record<string, unknown> | null, error: res.error };
    };

    let writeResult = await writeExtractionRow({
      ...baseWritePayload,
      ...itemizedColumns,
      ...(invoiceColumns ?? {}),
    });
    if (writeResult.error && isMissingColumnErr(writeResult.error) && invoiceColumns) {
      // Fallback if 20261121_invoice_processing.sql is not yet applied (invoice fields remain in raw_ai_payload)
      writeResult = await writeExtractionRow({ ...baseWritePayload, ...itemizedColumns });
    }
    if (writeResult.error && isMissingColumnErr(writeResult.error)) {
      writeResult = await writeExtractionRow(baseWritePayload as unknown as Record<string, unknown>);
    }

    if (writeResult.error) {
      if (writeResult.error.code === '23505') {
        throw new HttpError(
          409,
          'An extraction record was created concurrently; please refresh and retry.',
        );
      }
      throw new HttpError(500, 'Failed to store AI extraction suggestions for review.');
    }
    if (!writeResult.data) {
      throw new HttpError(409, 'Extraction record was reviewed concurrently and is now locked.');
    }
    const savedExtraction = writeResult.data;

    // 12. Transition authorized document status -> Review Required.
    //     Schema v3 trigger `trg_audit_document_events` records the status change in `public.audit_logs`
    //     automatically, so no manual `audit_logs` insert is performed here.
    const { data: finalizedDoc, error: statusErr } = await adminClient
      .from('documents')
      .update({
        status: 'Review Required',
        ...(isStatement && authorizedDoc.document_type !== 'statement'
          ? { document_type: 'statement' }
          : {}),
      })
      .eq('id', authorizedDoc.id)
      .eq('client_id', authorizedDoc.client_id)
      .eq('status', 'Processing')
      .select('id')
      .maybeSingle();

    if (statusErr || !finalizedDoc) {
      throw new HttpError(500, 'Extraction saved, but failed to finalize document review status.');
    }

    return jsonResponse(
      {
        status: 'Review Required',
        extraction: savedExtraction,
      },
      200,
      cors.headers,
    );
  } catch (err) {
    // Roll back Processing -> Failed strictly for this authorized document
    await adminClient
      .from('documents')
      .update({ status: 'Failed' })
      .eq('id', authorizedDoc.id)
      .eq('client_id', authorizedDoc.client_id)
      .eq('status', 'Processing');

    if (err instanceof HttpError) {
      return jsonResponse({ error: err.message }, err.status, cors.headers);
    }

    console.error('extract-document unexpected error:', err instanceof Error ? err.message : err);
    return jsonResponse(
      { error: 'Unexpected error during AI document extraction.' },
      500,
      cors.headers,
    );
  }
});
