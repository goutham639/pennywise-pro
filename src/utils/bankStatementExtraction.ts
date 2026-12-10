import {
  DEDUCTION_CREDIT_CATEGORIES,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
} from '../data/craReferences';
import type {
  BankStatementDirection,
  BankStatementDuplicateInfo,
  BankStatementImportRecord,
  BankStatementMetadata,
  BankStatementTransactionItem,
  DocumentExtraction,
  FinancialDocument,
  Transaction,
  TransactionType,
} from '../types';
import { formatShortDate } from './finance';

export interface BankStatementDetails {
  isBankStatement: boolean;
  isLegacySingleAmountExtraction: boolean;
  metadata: BankStatementMetadata;
  transactions: BankStatementTransactionItem[];
  extractedDepositsSum: number;
  extractedWithdrawalsSum: number;
  reconciliationDiff: number | null;
  reconciliationStatus: 'balanced' | 'mismatch' | 'unavailable';
}

const BALANCE_SUMMARY_PATTERNS: RegExp[] = [
  /\bopening\s+balance\b/i,
  /\bclosing\s+balance\b/i,
  /\bprevious\s+balance\b/i,
  /\bending\s+balance\b/i,
  /\bnew\s+balance\b/i,
  /\bbeginning\s+balance\b/i,
  /\bbalance\s+(brought|carried)?\s*forward\b/i,
  /\bstatement\s+balance\b/i,
  /\btotal\s+(deposits|withdrawals|credits|debits)\b/i,
  /\bsummary\s+of\s+(account|balances)\b/i,
];

const STATEMENT_FILENAME_PATTERN =
  /\b(bank[\s_-]*statement|statement|chequing|checking|savings[\s_-]*account|account[\s_-]*activity|estatement|e-statement|visa[\s_-]*statement|mastercard[\s_-]*statement|amex[\s_-]*statement|credit[\s_-]*card[\s_-]*statement)\b/i;

export function isLikelyBankStatementFileName(fileName: string): boolean {
  return STATEMENT_FILENAME_PATTERN.test(fileName.trim());
}

export function isBalanceOrSummaryRow(description: string): boolean {
  const normalized = description.trim().replace(/\s+/g, ' ');
  if (!normalized) return false;
  return BALANCE_SUMMARY_PATTERNS.some((pattern) => pattern.test(normalized));
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function parseNullableNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return roundMoney(value);
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const cleaned = value.replace(/[$,\s]/g, '');
    const parsed = Number(cleaned);
    if (Number.isFinite(parsed)) return roundMoney(parsed);
  }
  return null;
}

function parsePositiveNumber(value: unknown): number | null {
  const num = parseNullableNumber(value);
  if (num === null) return null;
  const abs = Math.abs(num);
  return abs > 0 ? roundMoney(abs) : null;
}

function parseIsoDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
}

function parseOptionalText(value: unknown, maxLen = 160): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed.slice(0, maxLen) : null;
}

function normalizeDescriptionForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(pos|purchase|debit|credit|visa|mastercard|interac|etransfer|e transfer|online|bill payment|preauthorized|pad|inc|ltd|corp|co)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function suggestBankTransactionCategory(
  description: string,
  type: TransactionType,
  aiCategory?: string | null,
): string {
  const allowed: readonly string[] =
    type === 'income'
      ? INCOME_CATEGORIES
      : [...EXPENSE_CATEGORIES, ...DEDUCTION_CREDIT_CATEGORIES];
  if (aiCategory && allowed.includes(aiCategory.trim())) {
    return aiCategory.trim();
  }

  const lower = description.toLowerCase();

  if (type === 'income') {
    if (/\b(payroll|salary|paycheque|paycheck|direct deposit|employer|wages|adp|ceridian|dayforce)\b/i.test(lower)) {
      return 'Employment Income';
    }
    if (/\b(dividend|interest|tfsa|rrsp|gic|wealthsimple|questrade|rbc direct|td direct|investment|distribution)\b/i.test(lower)) {
      return 'Investment Income';
    }
    if (/\b(rent|tenant|airbnb|lease)\b/i.test(lower)) {
      return 'Rental Income';
    }
    if (/\b(invoice|client|consulting|stripe|square|paypal|freelance|retainer|e-transfer|etransfer)\b/i.test(lower)) {
      return 'Freelance / Consulting';
    }
    return 'Other Income';
  }

  if (/\b(hydro|enbridge|rogers|bell|telus|fido|koodo|freedom mobile|shaw|internet|electric|water|gas bill|utilities|rent|condo|strata)\b/i.test(lower)) {
    return 'Home Office & Utilities';
  }
  if (/\b(aws|amazon web|google workspace|google cloud|microsoft 365|adobe|slack|zoom|github|figma|notion|dropbox|openai|anthropic|vercel|supabase|shopify|quickbooks|xero|netflix|spotify|software|saas|subscription)\b/i.test(lower)) {
    return 'Software & Subscriptions';
  }
  if (/\b(best buy|apple store|canada computers|dell|lenovo|monitor|laptop|keyboard|hardware|equipment)\b/i.test(lower)) {
    return 'Equipment & Hardware';
  }
  if (/\b(staples|grand & toy|office depot|printer|paper|supplies|amazon\.ca|amazon)\b/i.test(lower)) {
    return 'Office Supplies';
  }
  if (/\b(uber|lyft|taxi|transit|presto|ttc|translink|stm|go transit|via rail|air canada|westjet|porter|parking|shell|esso|petro-canada|petro canada|chevron|gas|fuel|hotel|marriott|hilton|expedia)\b/i.test(lower)) {
    return 'Travel & Transit';
  }
  if (/\b(coffee|starbucks|tim hortons|restaurant|cafe|bistro|grill|pizza|sushi|bakery|doordash|ubereats|uber eats|skip the dishes|lunch|dinner|catering)\b/i.test(lower)) {
    return 'Meals & Client Meetings';
  }
  if (/\b(accountant|cpa|legal|lawyer|law firm|notary|consultant|advisory|bookkeep|audit|bank fee|monthly account fee|service charge|nsf|wire fee|overdraft)\b/i.test(lower)) {
    return 'Professional Fees';
  }
  if (/\b(insurance|sun life|manulife|canada life|intact|aviva|desjardins|td insurance|belair|sonnet|license|licensing|permit)\b/i.test(lower)) {
    return 'Insurance & Licensing';
  }
  if (/\b(pharmacy|shoppers drug|rexall|dental|dentist|clinic|optometry|physio|chiro|medical|hospital|health)\b/i.test(lower)) {
    return 'Medical Expenses';
  }
  if (/\b(rrsp|fhsa|retirement)\b/i.test(lower)) {
    return 'RRSP Contributions';
  }
  if (/\b(charity|charitable|donation|red cross|united way|food bank|foundation|sickkids|salvation army)\b/i.test(lower)) {
    return 'Charitable Donations';
  }

  return 'Other Expense';
}

export function buildStatementLineFingerprint(params: {
  documentId: string;
  date: string | null;
  direction: BankStatementDirection | null;
  amount: number | null;
  description: string;
  lineIndex: number;
}): string {
  const normDate = params.date ?? 'undated';
  const normDir = params.direction ?? 'unknown';
  const normAmount = params.amount !== null ? params.amount.toFixed(2) : '0.00';
  const normDesc = params.description
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .slice(0, 80);
  // Deterministic readable fingerprint (length 16..180, matches DB constraint 8..200)
  return `stmt:${params.documentId.slice(0, 8)}:${params.lineIndex}:${normDate}:${normDir}:${normAmount}:${normDesc || 'item'}`;
}

export function extractBankStatementDetails(
  extraction: DocumentExtraction | null | undefined,
  doc?: FinancialDocument | null,
): BankStatementDetails {
  const payload =
    extraction?.raw_ai_payload && typeof extraction.raw_ai_payload === 'object'
      ? (extraction.raw_ai_payload as Record<string, unknown>)
      : null;

  const extractionMode =
    typeof payload?.extraction_mode === 'string' ? payload.extraction_mode : null;
  const detectedDocType =
    typeof payload?.detected_document_type === 'string' ? payload.detected_document_type : null;
  const rawStatementTxs = Array.isArray(payload?.statement_transactions)
    ? payload.statement_transactions
    : null;
  const rawMeta =
    payload?.statement_metadata && typeof payload.statement_metadata === 'object'
      ? (payload.statement_metadata as Record<string, unknown>)
      : null;

  const hasStatementPayload =
    extractionMode === 'statement_multi' ||
    detectedDocType === 'statement' ||
    rawStatementTxs !== null ||
    rawMeta !== null;

  const isBankStatement =
    doc?.document_type === 'statement' ||
    hasStatementPayload ||
    (doc ? isLikelyBankStatementFileName(doc.file_name) && extractionMode === 'statement_multi' : false);

  const currency =
    parseOptionalText(rawMeta?.currency, 10)?.toUpperCase() ||
    parseOptionalText(extraction?.suggested_currency, 10)?.toUpperCase() ||
    'CAD';

  const metadata: BankStatementMetadata = {
    institution:
      parseOptionalText(rawMeta?.institution ?? payload?.statement_institution, 120) ||
      parseOptionalText(extraction?.suggested_merchant, 120) ||
      null,
    account_name: parseOptionalText(rawMeta?.account_name ?? payload?.account_name, 120),
    account_last4: parseOptionalText(rawMeta?.account_last4 ?? payload?.account_last4, 16),
    period_start: parseIsoDate(rawMeta?.period_start ?? payload?.statement_period_start),
    period_end: parseIsoDate(rawMeta?.period_end ?? payload?.statement_period_end),
    currency: /^[A-Z]{3}$/.test(currency) ? currency : 'CAD',
    opening_balance: parseNullableNumber(rawMeta?.opening_balance ?? payload?.opening_balance),
    closing_balance: parseNullableNumber(rawMeta?.closing_balance ?? payload?.closing_balance),
    total_deposits: parseNullableNumber(rawMeta?.total_deposits ?? payload?.total_deposits),
    total_withdrawals: parseNullableNumber(rawMeta?.total_withdrawals ?? payload?.total_withdrawals),
  };

  const docId = doc?.id ?? extraction?.document_id ?? 'statement';
  const transactions: BankStatementTransactionItem[] = [];

  if (rawStatementTxs) {
    for (let idx = 0; idx < rawStatementTxs.length; idx++) {
      const entry = rawStatementTxs[idx];
      if (!entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      const description = parseOptionalText(obj.description ?? obj.merchant, 240) ?? '';
      if (!description) continue;
      // Never include statement balance/summary rows as transactions
      if (isBalanceOrSummaryRow(description)) continue;

      const rawDeposit = parsePositiveNumber(obj.deposit);
      const rawWithdrawal = parsePositiveNumber(obj.withdrawal);
      const rawAmount = parsePositiveNumber(obj.amount);

      let direction: BankStatementDirection | null =
        obj.direction === 'credit' || obj.direction === 'debit'
          ? obj.direction
          : null;

      if (!direction) {
        if (rawDeposit !== null && rawWithdrawal === null) direction = 'credit';
        else if (rawWithdrawal !== null && rawDeposit === null) direction = 'debit';
        else if (obj.transaction_type === 'income') direction = 'credit';
        else if (obj.transaction_type === 'expense') direction = 'debit';
      }

      const amount = rawDeposit ?? rawWithdrawal ?? rawAmount;
      const deposit = direction === 'credit' ? (rawDeposit ?? amount) : null;
      const withdrawal = direction === 'debit' ? (rawWithdrawal ?? amount) : null;

      const transactionType: TransactionType | null =
        obj.transaction_type === 'income' || obj.transaction_type === 'expense'
          ? obj.transaction_type
          : direction === 'credit'
            ? 'income'
            : direction === 'debit'
              ? 'expense'
              : null;

      const date = parseIsoDate(obj.date);
      const suggestedCategory = transactionType
        ? suggestBankTransactionCategory(
            description,
            transactionType,
            parseOptionalText(obj.category, 100),
          )
        : parseOptionalText(obj.category, 100);

      const lineIndex =
        typeof obj.line_index === 'number' && Number.isInteger(obj.line_index) && obj.line_index >= 0
          ? obj.line_index
          : idx;

      const existingFp = parseOptionalText(obj.dedupe_fingerprint ?? obj.line_fingerprint, 180);
      const lineFingerprint =
        existingFp && existingFp.length >= 8
          ? existingFp
          : buildStatementLineFingerprint({
              documentId: docId,
              date,
              direction,
              amount,
              description,
              lineIndex,
            });

      const rawDup =
        obj.duplicate_check && typeof obj.duplicate_check === 'object'
          ? (obj.duplicate_check as Record<string, unknown>)
          : null;

      const duplicateCheck: BankStatementDuplicateInfo | null =
        rawDup && typeof rawDup.status === 'string' && rawDup.status !== 'none'
          ? {
              status:
                rawDup.status === 'exact_existing' ||
                rawDup.status === 'possible_existing' ||
                rawDup.status === 'intra_statement_duplicate'
                  ? rawDup.status
                  : 'possible_existing',
              matched_transaction_id: parseOptionalText(rawDup.matched_transaction_id, 64),
              matched_date: parseIsoDate(rawDup.matched_date),
              matched_merchant: parseOptionalText(rawDup.matched_merchant, 140),
              matched_amount: parsePositiveNumber(rawDup.matched_amount),
              reason: parseOptionalText(rawDup.reason, 220),
            }
          : null;

      const uncertainFields = Array.isArray(obj.uncertain_fields)
        ? obj.uncertain_fields.filter((f): f is string => typeof f === 'string')
        : [];

      transactions.push({
        id: `stmt-row-${lineIndex}-${idx}`,
        line_index: lineIndex,
        date,
        description,
        deposit,
        withdrawal,
        amount,
        direction,
        transaction_type: transactionType,
        category: suggestedCategory,
        currency: parseOptionalText(obj.currency, 10)?.toUpperCase() || metadata.currency,
        uncertain_fields: uncertainFields,
        line_fingerprint: lineFingerprint,
        duplicate_check: duplicateCheck,
      });
    }
  }

  const extractedDepositsSum = roundMoney(
    transactions.reduce((sum, tx) => sum + (tx.deposit ?? 0), 0),
  );
  const extractedWithdrawalsSum = roundMoney(
    transactions.reduce((sum, tx) => sum + (tx.withdrawal ?? 0), 0),
  );

  // Use reported totals when provided, otherwise fall back to extracted sums
  const depositsForReconcile = metadata.total_deposits ?? (transactions.length > 0 ? extractedDepositsSum : null);
  const withdrawalsForReconcile =
    metadata.total_withdrawals ?? (transactions.length > 0 ? extractedWithdrawalsSum : null);

  let reconciliationDiff: number | null = null;
  let reconciliationStatus: 'balanced' | 'mismatch' | 'unavailable' = 'unavailable';

  if (
    metadata.opening_balance !== null &&
    metadata.closing_balance !== null &&
    depositsForReconcile !== null &&
    withdrawalsForReconcile !== null
  ) {
    const expectedClosing = roundMoney(
      metadata.opening_balance + depositsForReconcile - withdrawalsForReconcile,
    );
    reconciliationDiff = roundMoney(expectedClosing - metadata.closing_balance);
    reconciliationStatus = Math.abs(reconciliationDiff) <= 0.02 ? 'balanced' : 'mismatch';
  }

  // Detect legacy single-amount extraction on a bank statement (where closing balance was extracted as suggested_amount)
  const isLegacySingleAmountExtraction =
    isBankStatement &&
    Boolean(extraction) &&
    extractionMode !== 'statement_multi' &&
    transactions.length === 0;

  return {
    isBankStatement,
    isLegacySingleAmountExtraction,
    metadata,
    transactions,
    extractedDepositsSum,
    extractedWithdrawalsSum,
    reconciliationDiff,
    reconciliationStatus,
  };
}

function dateDiffDays(isoA: string, isoB: string): number {
  const a = new Date(`${isoA}T00:00:00Z`).getTime();
  const b = new Date(`${isoB}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 9999;
  return Math.abs(Math.round((a - b) / 86_400_000));
}

function descriptionsOverlap(descA: string, descB: string): boolean {
  const a = normalizeDescriptionForMatch(descA);
  const b = normalizeDescriptionForMatch(descB);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  const tokensA = new Set(a.split(' ').filter((t) => t.length >= 3));
  const tokensB = new Set(b.split(' ').filter((t) => t.length >= 3));
  if (tokensA.size === 0 || tokensB.size === 0) return false;
  let overlap = 0;
  for (const token of tokensA) {
    if (tokensB.has(token)) overlap++;
  }
  return overlap / Math.min(tokensA.size, tokensB.size) >= 0.5;
}

export interface EvaluatedDuplicateResult {
  alreadyImportedRecord: BankStatementImportRecord | null;
  duplicate: BankStatementDuplicateInfo;
}

export function evaluateStatementRowDuplicate(
  row: {
    id: string;
    date: string | null;
    description: string;
    amount: number | null;
    transaction_type: TransactionType | null;
    line_fingerprint: string;
    duplicate_check?: BankStatementDuplicateInfo | null;
  },
  allRows: Array<{
    id: string;
    date: string | null;
    description: string;
    amount: number | null;
    transaction_type: TransactionType | null;
  }>,
  existingTransactions: Transaction[],
  statementImportsForDoc: BankStatementImportRecord[],
  currentDocId: string,
): EvaluatedDuplicateResult {
  // 1. Check if already imported from this exact bank statement
  const alreadyImported =
    statementImportsForDoc.find((imp) => imp.line_fingerprint === row.line_fingerprint) ?? null;
  if (alreadyImported) {
    return {
      alreadyImportedRecord: alreadyImported,
      duplicate: {
        status: 'exact_existing',
        matched_transaction_id: alreadyImported.transaction_id,
        matched_date: alreadyImported.transaction_date,
        matched_merchant: alreadyImported.description,
        matched_amount: alreadyImported.amount,
        reason: 'Already imported from this bank statement.',
      },
    };
  }

  // 2. Check against existing ledger transactions in the user's account
  if (row.date && row.amount !== null && row.amount > 0) {
    let bestPossible: BankStatementDuplicateInfo | null = null;

    for (const tx of existingTransactions) {
      if (tx.receipt_document_id === currentDocId && tx.statement_import_id) {
        continue;
      }
      if (Math.abs(tx.amount - row.amount) > 0.01) continue;
      if (row.transaction_type && tx.type !== row.transaction_type) continue;

      const dayGap = dateDiffDays(row.date, tx.transaction_date);
      if (dayGap > 3) continue;

      const descMatches =
        descriptionsOverlap(row.description, tx.merchant) ||
        descriptionsOverlap(row.description, tx.description);

      if (dayGap === 0 && descMatches) {
        return {
          alreadyImportedRecord: null,
          duplicate: {
            status: 'exact_existing',
            matched_transaction_id: tx.id,
            matched_date: tx.transaction_date,
            matched_merchant: tx.merchant,
            matched_amount: tx.amount,
            reason: `Matches recorded ledger entry "${tx.merchant}" on ${formatShortDate(tx.transaction_date)} ($${tx.amount.toFixed(2)}).`,
          },
        };
      }

      if ((dayGap === 0 || descMatches) && !bestPossible) {
        bestPossible = {
          status: 'possible_existing',
          matched_transaction_id: tx.id,
          matched_date: tx.transaction_date,
          matched_merchant: tx.merchant,
          matched_amount: tx.amount,
          reason:
            dayGap === 0
              ? `Same date and amount as "${tx.merchant}" ($${tx.amount.toFixed(2)}).`
              : `Similar merchant and amount to "${tx.merchant}" on ${formatShortDate(tx.transaction_date)} ($${tx.amount.toFixed(2)}).`,
        };
      }
    }

    if (bestPossible) {
      return { alreadyImportedRecord: null, duplicate: bestPossible };
    }
  }

  // 3. Check for duplicate rows within the same statement
  if (row.date && row.amount !== null && row.amount > 0) {
    const intraMatches = allRows.filter(
      (other) =>
        other.id !== row.id &&
        other.date === row.date &&
        other.amount !== null &&
        Math.abs(other.amount - row.amount!) <= 0.01 &&
        other.transaction_type === row.transaction_type &&
        normalizeDescriptionForMatch(other.description) ===
          normalizeDescriptionForMatch(row.description),
    );
    if (intraMatches.length > 0) {
      return {
        alreadyImportedRecord: null,
        duplicate: {
          status: 'intra_statement_duplicate',
          matched_date: row.date,
          matched_merchant: row.description,
          matched_amount: row.amount,
          reason: 'Appears more than once in this statement (same date, description, and amount).',
        },
      };
    }
  }

  // 4. Preserve backend duplicate_check hint if still relevant
  if (row.duplicate_check && row.duplicate_check.status !== 'none') {
    return { alreadyImportedRecord: null, duplicate: row.duplicate_check };
  }

  return {
    alreadyImportedRecord: null,
    duplicate: { status: 'none' },
  };
}
