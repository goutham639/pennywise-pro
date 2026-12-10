import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Cpu,
  Landmark,
  Loader2,
  Lock,
  Search,
  ShieldAlert,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  DEDUCTION_CREDIT_CATEGORIES,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
} from '../../data/craReferences';
import type { BankStatementImportItemPayload } from '../../services/dataService';
import type {
  AppMode,
  BankStatementDirection,
  BankStatementImportRecord,
  BankStatementMetadata,
  DocumentExtraction,
  FinancialDocument,
  Transaction,
  TransactionType,
} from '../../types';
import {
  buildStatementLineFingerprint,
  evaluateStatementRowDuplicate,
  extractBankStatementDetails,
  isBalanceOrSummaryRow,
  suggestBankTransactionCategory,
} from '../../utils/bankStatementExtraction';
import { formatDate, formatMoney, translateCategory } from '../../utils/finance';

interface EditableStatementRow {
  id: string;
  line_index: number;
  line_fingerprint: string;
  date: string;
  description: string;
  amount: string;
  transaction_type: TransactionType;
  category: string;
  selected: boolean;
  uncertain_fields: string[];
  backend_duplicate: {
    status: 'none' | 'exact_existing' | 'possible_existing' | 'intra_statement_duplicate';
    matched_transaction_id?: string | null;
    matched_date?: string | null;
    matched_merchant?: string | null;
    matched_amount?: number | null;
    reason?: string | null;
  } | null;
}

type RowFilter = 'all' | 'selected' | 'duplicates' | 'needs_review';

export interface BankStatementReviewPanelProps {
  mode: AppMode;
  doc: FinancialDocument;
  extraction: DocumentExtraction | null;
  existingTransactions: Transaction[];
  linkedTransactions: Transaction[];
  statementImports: BankStatementImportRecord[];
  bankStatementImportReady: boolean;
  isExtracting: boolean;
  onRunExtraction: (doc: FinancialDocument) => Promise<boolean | void>;
  onImportTransactions: (params: {
    document: FinancialDocument;
    batchIdempotencyKey: string;
    statementMetadata: BankStatementMetadata;
    selectedItems: BankStatementImportItemPayload[];
  }) => Promise<void>;
  onViewLinkedTransaction: (tx: Transaction) => void;
  onNavigateToTransactions?: () => void;
  onCollapse: () => void;
}

function formatStatementMoney(amount: number | null, currency: string, language?: string): string {
  if (amount === null || !Number.isFinite(amount)) return '—';
  if (currency === 'CAD') return formatMoney(amount);
  const locale = language?.startsWith('fr') ? 'fr-CA' : 'en-CA';
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${formatMoney(amount)} (${currency})`;
  }
}

function hashSelectionForIdempotency(docId: string, items: BankStatementImportItemPayload[]): string {
  const canonical = JSON.stringify(
    items.map((item) => [
      item.line_index,
      item.line_fingerprint,
      item.date,
      item.description,
      item.direction,
      item.transaction_type,
      item.amount.toFixed(2),
      item.category,
    ]),
  );
  // Deterministic 64-bit FNV-1a hex digest (two 32-bit halves) for client-side retry idempotency
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < canonical.length; i++) {
    const ch = canonical.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `stmt-imp-${docId.slice(0, 12)}-${items.length}-${hex1}${hex2}`;
}

function parsePositiveAmount(val: string): number | null {
  const trimmed = val.trim().replace(/[$,\s]/g, '');
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.round(parsed * 100) / 100;
}

export function BankStatementReviewPanel({
  mode,
  doc,
  extraction,
  existingTransactions,
  linkedTransactions,
  statementImports,
  bankStatementImportReady,
  isExtracting,
  onRunExtraction,
  onImportTransactions,
  onViewLinkedTransaction,
  onNavigateToTransactions,
  onCollapse,
}: BankStatementReviewPanelProps) {
  const { t, i18n } = useTranslation();
  const statementDetails = useMemo(
    () => extractBankStatementDetails(extraction, doc),
    [extraction, doc],
  );
  const { metadata, isLegacySingleAmountExtraction, reconciliationStatus, reconciliationDiff } =
    statementDetails;

  const isConfirmed = doc.status === 'Client Confirmed' || doc.status === 'Confirmed';
  const currency = metadata.currency || 'CAD';

  const docStatementImports = useMemo(
    () => statementImports.filter((imp) => imp.document_id === doc.id),
    [statementImports, doc.id],
  );

  const [rows, setRows] = useState<EditableStatementRow[]>([]);
  const [rowFilter, setRowFilter] = useState<RowFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmingStep, setConfirmingStep] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importSuccessMessage, setImportSuccessMessage] = useState<string | null>(null);

  // Initialize editable table whenever extraction changes
  useEffect(() => {
    const initialRows: EditableStatementRow[] = statementDetails.transactions.map((item, idx) => {
      const txType: TransactionType =
        item.transaction_type ?? (item.direction === 'credit' ? 'income' : 'expense');
      const suggestedCat = suggestBankTransactionCategory(item.description, txType, item.category);
      return {
        id: item.id || `stmt-row-${idx}`,
        line_index: item.line_index,
        line_fingerprint: item.line_fingerprint,
        date: item.date ?? '',
        description: item.description,
        amount: item.amount !== null ? item.amount.toFixed(2) : '',
        transaction_type: txType,
        category: suggestedCat,
        selected: false,
        uncertain_fields: item.uncertain_fields ?? [],
        backend_duplicate: item.duplicate_check ?? null,
      };
    });

    // Default-select clean, non-duplicate rows that have date, description, and amount > 0
    const evaluated = initialRows.map((row) => {
      const parsedAmt = parsePositiveAmount(row.amount);
      const dupEval = evaluateStatementRowDuplicate(
        {
          id: row.id,
          date: /^\d{4}-\d{2}-\d{2}$/.test(row.date) ? row.date : null,
          description: row.description,
          amount: parsedAmt,
          transaction_type: row.transaction_type,
          line_fingerprint: row.line_fingerprint,
          duplicate_check: row.backend_duplicate,
        },
        initialRows.map((r) => ({
          id: r.id,
          date: /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : null,
          description: r.description,
          amount: parsePositiveAmount(r.amount),
          transaction_type: r.transaction_type,
        })),
        existingTransactions,
        docStatementImports,
        doc.id,
      );

      const hasValidFields =
        /^\d{4}-\d{2}-\d{2}$/.test(row.date) &&
        row.description.trim().length > 0 &&
        !isBalanceOrSummaryRow(row.description) &&
        parsedAmt !== null &&
        parsedAmt > 0;

      const isDupOrImported =
        Boolean(dupEval.alreadyImportedRecord) || dupEval.duplicate.status !== 'none';

      return {
        ...row,
        selected: hasValidFields && !isDupOrImported,
      };
    });

    setRows(evaluated);
    setConfirmingStep(false);
    setImportError(null);
  }, [extraction?.id, doc.id, statementDetails.transactions, existingTransactions, docStatementImports]);

  // Live duplicate and validation evaluation for every row
  const evaluatedRows = useMemo(() => {
    const normalizedForDup = rows.map((r) => ({
      id: r.id,
      date: /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : null,
      description: r.description,
      amount: parsePositiveAmount(r.amount),
      transaction_type: r.transaction_type,
    }));

    return rows.map((row) => {
      const parsedAmt = parsePositiveAmount(row.amount);
      const validDate = /^\d{4}-\d{2}-\d{2}$/.test(row.date);
      const cleanDesc = row.description.trim();
      const isBalanceRow = isBalanceOrSummaryRow(cleanDesc);
      const allowedCats: readonly string[] =
        row.transaction_type === 'income'
          ? INCOME_CATEGORIES
          : [...EXPENSE_CATEGORIES, ...DEDUCTION_CREDIT_CATEGORIES];
      const validCategory = allowedCats.includes(row.category);

      const issues: string[] = [];
      if (!validDate) issues.push(t('documentsPage.bankStatement.rowIssues.dateRequired'));
      if (!cleanDesc) issues.push(t('documentsPage.bankStatement.rowIssues.descriptionRequired'));
      if (isBalanceRow) issues.push(t('documentsPage.bankStatement.rowIssues.balanceSummaryRow'));
      if (parsedAmt === null) issues.push(t('documentsPage.bankStatement.rowIssues.amountPositive'));
      if (!validCategory) issues.push(t('documentsPage.bankStatement.rowIssues.selectCategory'));

      const dupEval = evaluateStatementRowDuplicate(
        {
          id: row.id,
          date: validDate ? row.date : null,
          description: cleanDesc,
          amount: parsedAmt,
          transaction_type: row.transaction_type,
          line_fingerprint: row.line_fingerprint,
          duplicate_check: row.backend_duplicate,
        },
        normalizedForDup,
        existingTransactions,
        docStatementImports,
        doc.id,
      );

      return {
        row,
        parsedAmount: parsedAmt,
        deposit: row.transaction_type === 'income' ? parsedAmt : null,
        withdrawal: row.transaction_type === 'expense' ? parsedAmt : null,
        issues,
        isValid: issues.length === 0,
        alreadyImported: dupEval.alreadyImportedRecord,
        duplicate: dupEval.duplicate,
      };
    });
  }, [rows, existingTransactions, docStatementImports, doc.id, t]);

  const counts = useMemo(() => {
    let selected = 0;
    let duplicates = 0;
    let needsReview = 0;
    let selectedDeposits = 0;
    let selectedWithdrawals = 0;
    let selectedInvalid = 0;
    let selectedDuplicates = 0;

    for (const item of evaluatedRows) {
      if (item.duplicate.status !== 'none' && !item.alreadyImported) duplicates++;
      if (!item.isValid || item.row.uncertain_fields.length > 0) needsReview++;
      if (item.row.selected && !item.alreadyImported) {
        selected++;
        if (item.deposit) selectedDeposits += item.deposit;
        if (item.withdrawal) selectedWithdrawals += item.withdrawal;
        if (!item.isValid) selectedInvalid++;
        if (item.duplicate.status !== 'none') selectedDuplicates++;
      }
    }

    return {
      total: evaluatedRows.length,
      selected,
      duplicates,
      needsReview,
      selectedDeposits: Math.round(selectedDeposits * 100) / 100,
      selectedWithdrawals: Math.round(selectedWithdrawals * 100) / 100,
      selectedInvalid,
      selectedDuplicates,
    };
  }, [evaluatedRows]);

  const filteredEvaluatedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return evaluatedRows.filter((item) => {
      if (rowFilter === 'selected' && (!item.row.selected || item.alreadyImported)) return false;
      if (rowFilter === 'duplicates' && (item.duplicate.status === 'none' || item.alreadyImported)) {
        return false;
      }
      if (rowFilter === 'needs_review' && item.isValid && item.row.uncertain_fields.length === 0) {
        return false;
      }
      if (q) {
        const hay = `${item.row.date} ${item.row.description} ${item.row.category} ${translateCategory(item.row.category, t)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [evaluatedRows, rowFilter, searchQuery, t]);

  const updateRow = (id: string, patch: Partial<EditableStatementRow>) => {
    setConfirmingStep(false);
    setImportError(null);
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        const next: EditableStatementRow = { ...row, ...patch };
        if (patch.transaction_type && patch.transaction_type !== row.transaction_type) {
          const allowed: readonly string[] =
            patch.transaction_type === 'income'
              ? INCOME_CATEGORIES
              : [...EXPENSE_CATEGORIES, ...DEDUCTION_CREDIT_CATEGORIES];
          if (!allowed.includes(next.category)) {
            next.category = suggestBankTransactionCategory(
              next.description,
              patch.transaction_type,
              null,
            );
          }
        }
        return next;
      }),
    );
  };

  const handleSelectAllValid = () => {
    setConfirmingStep(false);
    setImportError(null);
    const validIds = new Set(
      evaluatedRows
        .filter((e) => e.isValid && !e.alreadyImported && e.duplicate.status === 'none')
        .map((e) => e.row.id),
    );
    setRows((prev) => prev.map((r) => ({ ...r, selected: validIds.has(r.id) })));
  };

  const handleExcludeDuplicates = () => {
    setConfirmingStep(false);
    const dupIds = new Set(
      evaluatedRows
        .filter((e) => e.duplicate.status !== 'none' || Boolean(e.alreadyImported))
        .map((e) => e.row.id),
    );
    setRows((prev) => prev.map((r) => (dupIds.has(r.id) ? { ...r, selected: false } : r)));
  };

  const handleClearSelection = () => {
    setConfirmingStep(false);
    setRows((prev) => prev.map((r) => ({ ...r, selected: false })));
  };

  const canBackendImport = mode === 'live' && bankStatementImportReady;

  const handleRequestImport = () => {
    setImportError(null);
    setImportSuccessMessage(null);

    if (!canBackendImport) {
      setImportError(
        mode === 'demo'
          ? t('documentsPage.bankStatement.errors.demoBackendRequired')
          : t('documentsPage.bankStatement.errors.liveBackendRequired'),
      );
      return;
    }

    if (counts.selected === 0) {
      setImportError(t('documentsPage.bankStatement.errors.selectAtLeastOne'));
      return;
    }

    if (counts.selectedInvalid > 0) {
      setImportError(
        t('documentsPage.bankStatement.errors.selectedInvalid', { count: counts.selectedInvalid }),
      );
      return;
    }

    setConfirmingStep(true);
  };

  const handleExecuteImport = async () => {
    setImportError(null);
    setImportSuccessMessage(null);

    const selectedEntries = evaluatedRows.filter(
      (item) => item.row.selected && !item.alreadyImported && item.isValid && item.parsedAmount !== null,
    );

    if (selectedEntries.length === 0) {
      setImportError(t('documentsPage.bankStatement.errors.noValidSelected'));
      setConfirmingStep(false);
      return;
    }

    const payloadItems: BankStatementImportItemPayload[] = selectedEntries.map((item) => {
      const direction: BankStatementDirection =
        item.row.transaction_type === 'income' ? 'credit' : 'debit';
      const fingerprint =
        item.row.line_fingerprint && item.row.line_fingerprint.length >= 8
          ? item.row.line_fingerprint
          : buildStatementLineFingerprint({
              documentId: doc.id,
              date: item.row.date,
              direction,
              amount: item.parsedAmount,
              description: item.row.description.trim(),
              lineIndex: item.row.line_index,
            });

      return {
        line_index: item.row.line_index,
        line_fingerprint: fingerprint,
        date: item.row.date,
        description: item.row.description.trim(),
        direction,
        transaction_type: item.row.transaction_type,
        amount: item.parsedAmount!,
        category: item.row.category,
      };
    });

    const batchIdempotencyKey = hashSelectionForIdempotency(doc.id, payloadItems);

    setImporting(true);
    try {
      await onImportTransactions({
        document: doc,
        batchIdempotencyKey,
        statementMetadata: metadata,
        selectedItems: payloadItems,
      });
      setConfirmingStep(false);
      setImportSuccessMessage(
        t('documentsPage.bankStatement.importedSuccess', { count: payloadItems.length }),
      );
      onCollapse();
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : t('documentsPage.bankStatement.errors.importFailed'),
      );
    } finally {
      setImporting(false);
    }
  };

  const displayTotalDeposits =
    metadata.total_deposits ?? (statementDetails.transactions.length > 0 ? statementDetails.extractedDepositsSum : null);
  const displayTotalWithdrawals =
    metadata.total_withdrawals ?? (statementDetails.transactions.length > 0 ? statementDetails.extractedWithdrawalsSum : null);

  return (
    <div className="space-y-4">
      {/* Statement Summary Balances Strip — Strictly Separated from Transactions */}
      <div className="rounded-2xl border border-[#E5E1D8] bg-white p-4 dark:border-[#223A34] dark:bg-[#132420]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE3] pb-3 dark:border-[#1E352F]">
          <div className="flex items-center gap-2">
            <Landmark className="h-4 w-4 text-[#173D35] dark:text-[#D9B66F]" />
            <div>
              <p className="text-xs font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                {t('documentsPage.bankStatement.summaryHeading')}
                {metadata.institution ? ` · ${metadata.institution}` : ''}
                {metadata.account_name ? ` (${metadata.account_name})` : ''}
                {metadata.account_last4 ? ` •••• ${metadata.account_last4}` : ''}
              </p>
              <p className="text-[11px] text-[#6B7671] dark:text-[#9AA9A2]">
                {metadata.period_start || metadata.period_end
                  ? t('documentsPage.bankStatement.periodPrefix', {
                      start: metadata.period_start ? formatDate(metadata.period_start) : '—',
                      end: metadata.period_end ? formatDate(metadata.period_end) : '—',
                    })
                  : ''}
                {t('documentsPage.bankStatement.summaryDisclaimer')}
              </p>
            </div>
          </div>

          {reconciliationStatus === 'balanced' && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1E6B52] dark:text-[#7CD4B2]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {t('documentsPage.bankStatement.balancesReconcile')}
            </span>
          )}
          {reconciliationStatus === 'mismatch' && reconciliationDiff !== null && (
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#A06218] dark:text-[#D9B66F]">
              <AlertTriangle className="h-3.5 w-3.5" />
              {t('documentsPage.bankStatement.checkMath', {
                diff: formatStatementMoney(Math.abs(reconciliationDiff), currency, i18n.language),
              })}
            </span>
          )}
        </div>

        <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-[#EFECE3] bg-[#FAF8F4]/70 px-3 py-2.5 dark:border-[#1E352F] dark:bg-[#0E1C18]">
            <dt className="text-[11px] font-medium text-[#6B7671] dark:text-[#9AA9A2]">
              {t('documentsPage.bankStatement.openingBalance')}
            </dt>
            <dd className="mt-1 tabular-nums text-sm font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
              {formatStatementMoney(metadata.opening_balance, currency, i18n.language)}
            </dd>
          </div>
          <div className="rounded-xl border border-[#EFECE3] bg-[#FAF8F4]/70 px-3 py-2.5 dark:border-[#1E352F] dark:bg-[#0E1C18]">
            <dt className="text-[11px] font-medium text-[#6B7671] dark:text-[#9AA9A2]">
              {t('documentsPage.bankStatement.totalDeposits')}
            </dt>
            <dd className="mt-1 tabular-nums text-sm font-semibold text-[#1E6B52] dark:text-[#7CD4B2]">
              {formatStatementMoney(displayTotalDeposits, currency, i18n.language)}
            </dd>
          </div>
          <div className="rounded-xl border border-[#EFECE3] bg-[#FAF8F4]/70 px-3 py-2.5 dark:border-[#1E352F] dark:bg-[#0E1C18]">
            <dt className="text-[11px] font-medium text-[#6B7671] dark:text-[#9AA9A2]">
              {t('documentsPage.bankStatement.totalWithdrawals')}
            </dt>
            <dd className="mt-1 tabular-nums text-sm font-semibold text-[#98362B] dark:text-[#F4A28C]">
              {formatStatementMoney(displayTotalWithdrawals, currency, i18n.language)}
            </dd>
          </div>
          <div className="rounded-xl border border-[#EFECE3] bg-[#FAF8F4]/70 px-3 py-2.5 dark:border-[#1E352F] dark:bg-[#0E1C18]">
            <dt className="text-[11px] font-medium text-[#6B7671] dark:text-[#9AA9A2]">
              {t('documentsPage.bankStatement.closingBalance')}
            </dt>
            <dd className="mt-1 tabular-nums text-sm font-semibold text-[#173D35] dark:text-[#D9B66F]">
              {formatStatementMoney(metadata.closing_balance, currency, i18n.language)}
            </dd>
          </div>
        </dl>
      </div>

      {extraction?.summary_note && (
        <div className="rounded-2xl border border-[#D4E0D4] bg-[#F2F6F2] p-3.5 text-xs leading-relaxed text-[#1E2421] dark:border-[#25443A] dark:bg-[#122621] dark:text-[#DCE8E2]">
          <span className="font-semibold text-[#173D35] dark:text-[#D9B66F]">
            {t('documentsPage.bankStatement.reviewNotePrefix')}{' '}
          </span>
          {extraction.summary_note}
        </div>
      )}

      {/* Legacy Single-Amount Bank Statement Guard */}
      {isLegacySingleAmountExtraction && !isConfirmed && (
        <div className="rounded-2xl border border-[#E6D7B7] bg-[#FDF7EC] p-4 text-xs text-[#7F4D12] dark:border-[#4C3B1F] dark:bg-[#241D11] dark:text-[#E5C989]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-semibold">{t('documentsPage.bankStatement.legacyTitle')}</p>
                <p className="mt-1 leading-relaxed opacity-95">
                  {t('documentsPage.bankStatement.legacyDesc')}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={isExtracting}
              onClick={() => void onRunExtraction(doc)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#173D35] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1F5146] disabled:opacity-60 dark:bg-[#2A6B5C]"
            >
              {isExtracting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Cpu className="h-3.5 w-3.5" />}
              {isExtracting
                ? t('documentsPage.bankStatement.extracting')
                : t('documentsPage.bankStatement.reRunStatementExtraction')}
            </button>
          </div>
        </div>
      )}

      {/* Confirmed / Imported Read-Only View */}
      {isConfirmed ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#CBE0CE] bg-[#EFF7F0] px-4 py-3 text-xs text-[#1B513D] dark:border-[#244E3D] dark:bg-[#122B22] dark:text-[#9FD6B9]">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-semibold">
                  {doc.status === 'Confirmed'
                    ? t('documentsPage.bankStatement.confirmedVerifiedTitle')
                    : t('documentsPage.bankStatement.confirmedImportedTitle')}
                </p>
                <p className="mt-0.5 text-[11px] opacity-90">
                  {linkedTransactions.length > 0
                    ? t('documentsPage.bankStatement.confirmedLinkedCount', {
                        count: linkedTransactions.length,
                      })
                    : t('documentsPage.bankStatement.confirmedReadOnlyDesc')}
                </p>
              </div>
            </div>
            {onNavigateToTransactions && linkedTransactions.length > 0 && (
              <button
                type="button"
                onClick={onNavigateToTransactions}
                className="inline-flex items-center gap-1 rounded-lg border border-[#1E6B52]/30 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#173D35] hover:bg-[#F7F5EF] dark:border-[#7CD4B2]/30 dark:bg-[#132420] dark:text-[#9FD6B9]"
              >
                {t('documentsPage.bankStatement.openLedger')}
                <ArrowUpRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {linkedTransactions.length > 0 && (
            <div className="overflow-x-auto rounded-2xl border border-[#E5E1D8] bg-white dark:border-[#223A34] dark:bg-[#132420]">
              <table className="w-full min-w-[640px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#EFECE3] bg-[#FAF8F4] text-[11px] font-semibold text-[#56615C] dark:border-[#1E352F] dark:bg-[#0E1C18] dark:text-[#9AA9A2]">
                    <th className="px-3.5 py-2.5">{t('documentsPage.bankStatement.columns.date')}</th>
                    <th className="px-3.5 py-2.5">{t('documentsPage.bankStatement.columns.description')}</th>
                    <th className="px-3.5 py-2.5">{t('documentsPage.bankStatement.columns.category')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('documentsPage.bankStatement.columns.deposit')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('documentsPage.bankStatement.columns.withdrawal')}</th>
                    <th className="px-3.5 py-2.5 text-right">{t('documentsPage.bankStatement.columns.ledger')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2EFE8] dark:divide-[#1B312B]">
                  {linkedTransactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-[#FAF8F4]/60 dark:hover:bg-[#172B26]/60">
                      <td className="px-3.5 py-2.5 tabular-nums text-[#3C4641] dark:text-[#C5D2CB]">
                        {formatDate(tx.transaction_date)}
                      </td>
                      <td className="px-3.5 py-2.5 font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                        {tx.merchant}
                      </td>
                      <td className="px-3.5 py-2.5 text-[#56615C] dark:text-[#A5B9A5]">
                        {translateCategory(tx.category, t)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums text-[#1E6B52] dark:text-[#7CD4B2]">
                        {tx.type === 'income' ? formatMoney(tx.amount) : '—'}
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums text-[#98362B] dark:text-[#F4A28C]">
                        {tx.type === 'expense' ? formatMoney(tx.amount) : '—'}
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => onViewLinkedTransaction(tx)}
                          className="font-semibold text-[#173D35] hover:underline dark:text-[#D9B66F]"
                        >
                          {t('documentsPage.bankStatement.inspect')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : !isLegacySingleAmountExtraction ? (
        /* Reviewable Bank Statement Transactions Table */
        <div className="space-y-3">
          {/* Review Guidance */}
          <div className="flex items-start gap-2.5 rounded-2xl border border-[#EAE6DD] bg-white p-3.5 text-xs leading-relaxed text-[#46524D] dark:border-[#223A34] dark:bg-[#132420] dark:text-[#B3C1BA]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#173D35] dark:text-[#D9B66F]" />
            <p>{t('documentsPage.bankStatement.reviewGuidance')}</p>
          </div>

          {importError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#F0C7BF] bg-[#FDF3F0] p-3.5 text-xs text-[#98362B] dark:border-[#5C2D26] dark:bg-[#2A1714] dark:text-[#F4A28C]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-semibold">{t('documentsPage.bankStatement.importErrorHeading')}</p>
                <p className="mt-0.5 leading-relaxed">{importError}</p>
              </div>
            </div>
          )}

          {importSuccessMessage && (
            <div className="flex items-start gap-2 rounded-xl border border-[#CBE0CE] bg-[#EFF7F0] p-3.5 text-xs text-[#1B513D] dark:border-[#244E3D] dark:bg-[#122B22] dark:text-[#9FD6B9]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <p className="font-medium">{importSuccessMessage}</p>
            </div>
          )}

          {/* Filter & Bulk Selection Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[#E5E1D8] bg-white p-1 dark:border-[#223A34] dark:bg-[#132420]">
              {(
                [
                  { id: 'all', label: t('documentsPage.bankStatement.filters.all', { count: counts.total }) },
                  { id: 'selected', label: t('documentsPage.bankStatement.filters.selected', { count: counts.selected }) },
                  { id: 'duplicates', label: t('documentsPage.bankStatement.filters.duplicates', { count: counts.duplicates }) },
                  { id: 'needs_review', label: t('documentsPage.bankStatement.filters.needsReview', { count: counts.needsReview }) },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRowFilter(tab.id)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    rowFilter === tab.id
                      ? 'bg-[#173D35] text-white dark:bg-[#2A6B5C]'
                      : 'text-[#56615C] hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:text-[#F4F2EC]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#7B8681]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('documentsPage.bankStatement.searchPlaceholder')}
                  aria-label={t('documentsPage.bankStatement.searchAria')}
                  className="w-40 rounded-xl border border-[#DDD8CE] bg-white py-1.5 pr-2.5 pl-8 text-xs text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                />
              </div>

              <button
                type="button"
                onClick={handleSelectAllValid}
                className="rounded-lg border border-[#DDD8CE] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#173D35] hover:bg-[#F7F5EF] dark:border-[#29443C] dark:bg-[#132420] dark:text-[#F4F2EC]"
              >
                {t('documentsPage.bankStatement.selectCleanRows')}
              </button>
              {counts.duplicates > 0 && (
                <button
                  type="button"
                  onClick={handleExcludeDuplicates}
                  className="rounded-lg border border-[#DDD8CE] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#A06218] hover:bg-[#FDF4E6] dark:border-[#29443C] dark:bg-[#132420] dark:text-[#D9B66F]"
                >
                  {t('documentsPage.bankStatement.excludeDuplicates')}
                </button>
              )}
              <button
                type="button"
                onClick={handleClearSelection}
                className="rounded-lg px-2 py-1.5 text-[11px] font-medium text-[#56615C] hover:text-[#173D35] dark:text-[#A5B9A5]"
              >
                {t('documentsPage.bankStatement.clear')}
              </button>
            </div>
          </div>

          {/* Reviewable Transactions Table */}
          {evaluatedRows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#D8D3C8] bg-white p-6 text-center dark:border-[#264039] dark:bg-[#132420]">
              <p className="text-sm font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                {t('documentsPage.bankStatement.noRowsTitle')}
              </p>
              <p className="mt-1 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                {t('documentsPage.bankStatement.noRowsDesc')}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-2xl border border-[#E5E1D8] bg-white dark:border-[#223A34] dark:bg-[#132420]">
              <table className="w-full min-w-[920px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#EFECE3] bg-[#FAF8F4] text-[11px] font-semibold text-[#56615C] dark:border-[#1E352F] dark:bg-[#0E1C18] dark:text-[#9AA9A2]">
                    <th className="w-10 px-3 py-2.5 text-center">{t('documentsPage.bankStatement.columns.import')}</th>
                    <th className="w-36 px-2.5 py-2.5">{t('documentsPage.bankStatement.columns.date')}</th>
                    <th className="min-w-[210px] px-2.5 py-2.5">{t('documentsPage.bankStatement.columns.description')}</th>
                    <th className="w-28 px-2.5 py-2.5 text-right">{t('documentsPage.bankStatement.columns.deposit')}</th>
                    <th className="w-28 px-2.5 py-2.5 text-right">{t('documentsPage.bankStatement.columns.withdrawal')}</th>
                    <th className="w-36 px-2.5 py-2.5">{t('documentsPage.bankStatement.columns.amountType')}</th>
                    <th className="w-48 px-2.5 py-2.5">{t('documentsPage.bankStatement.columns.category')}</th>
                    <th className="w-44 px-3 py-2.5">{t('documentsPage.bankStatement.columns.reviewStatus')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2EFE8] dark:divide-[#1B312B]">
                  {filteredEvaluatedRows.map((item) => {
                    const { row, deposit, withdrawal, duplicate, alreadyImported, issues } = item;
                    const isDup = duplicate.status !== 'none' && !alreadyImported;
                    const isIncomeRow = row.transaction_type === 'income';

                    return (
                      <tr
                        key={row.id}
                        className={`align-top transition-colors ${
                          alreadyImported
                            ? 'bg-[#EFF7F0]/50 opacity-75 dark:bg-[#122B22]/40'
                            : !row.selected
                              ? 'bg-[#FAF8F4]/40 opacity-70 dark:bg-[#0D1916]/40'
                              : isDup
                                ? 'bg-[#FDF7EC]/60 dark:bg-[#241D11]/50'
                                : 'hover:bg-[#FAF8F4]/50 dark:hover:bg-[#172B26]/50'
                        }`}
                      >
                        <td className="px-3 py-2.5 text-center">
                          <input
                            type="checkbox"
                            disabled={Boolean(alreadyImported) || importing}
                            checked={Boolean(alreadyImported) ? false : row.selected}
                            onChange={(e) => updateRow(row.id, { selected: e.target.checked })}
                            aria-label={t('documentsPage.bankStatement.aria.selectTx', {
                              label: row.description || row.line_index + 1,
                            })}
                            className="mt-1.5 h-4 w-4 rounded border-[#DDD8CE] accent-[#173D35]"
                          />
                        </td>

                        <td className="px-2.5 py-2">
                          <input
                            type="date"
                            disabled={Boolean(alreadyImported) || importing}
                            value={row.date}
                            onChange={(e) => updateRow(row.id, { date: e.target.value })}
                            aria-label={t('documentsPage.bankStatement.aria.date')}
                            className={`w-full rounded-lg border px-2 py-1.5 tabular-nums text-xs focus:outline-none dark:bg-[#0E1C18] dark:text-white ${
                              !/^\d{4}-\d{2}-\d{2}$/.test(row.date)
                                ? 'border-[#D97757] bg-[#FDF3F0]'
                                : 'border-[#DDD8CE] bg-white focus:border-[#173D35] dark:border-[#29443C]'
                            }`}
                          />
                        </td>

                        <td className="px-2.5 py-2">
                          <input
                            type="text"
                            disabled={Boolean(alreadyImported) || importing}
                            value={row.description}
                            onChange={(e) => updateRow(row.id, { description: e.target.value })}
                            aria-label={t('documentsPage.bankStatement.aria.description')}
                            className={`w-full rounded-lg border px-2.5 py-1.5 text-xs focus:outline-none dark:bg-[#0E1C18] dark:text-white ${
                              !row.description.trim() || isBalanceOrSummaryRow(row.description)
                                ? 'border-[#D97757] bg-[#FDF3F0]'
                                : 'border-[#DDD8CE] bg-white focus:border-[#173D35] dark:border-[#29443C]'
                            }`}
                          />
                        </td>

                        <td className="px-2.5 py-3 text-right tabular-nums text-[#1E6B52] dark:text-[#7CD4B2]">
                          {deposit !== null ? formatStatementMoney(deposit, currency, i18n.language) : '—'}
                        </td>

                        <td className="px-2.5 py-3 text-right tabular-nums text-[#98362B] dark:text-[#F4A28C]">
                          {withdrawal !== null ? formatStatementMoney(withdrawal, currency, i18n.language) : '—'}
                        </td>

                        <td className="px-2.5 py-2">
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              step="0.01"
                              min="0.01"
                              disabled={Boolean(alreadyImported) || importing}
                              value={row.amount}
                              onChange={(e) => updateRow(row.id, { amount: e.target.value })}
                              aria-label={t('documentsPage.bankStatement.aria.amount')}
                              className={`w-20 rounded-lg border px-2 py-1.5 text-right tabular-nums text-xs focus:outline-none dark:bg-[#0E1C18] dark:text-white ${
                                item.parsedAmount === null
                                  ? 'border-[#D97757] bg-[#FDF3F0]'
                                  : 'border-[#DDD8CE] bg-white focus:border-[#173D35] dark:border-[#29443C]'
                              }`}
                            />
                            <select
                              disabled={Boolean(alreadyImported) || importing}
                              value={row.transaction_type}
                              onChange={(e) =>
                                updateRow(row.id, {
                                  transaction_type: e.target.value as TransactionType,
                                })
                              }
                              aria-label={t('documentsPage.bankStatement.aria.direction')}
                              className="rounded-lg border border-[#DDD8CE] bg-white px-1.5 py-1.5 text-[11px] text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                            >
                              <option value="expense">{t('documentsPage.review.fields.expense')}</option>
                              <option value="income">{t('documentsPage.review.fields.income')}</option>
                            </select>
                          </div>
                        </td>

                        <td className="px-2.5 py-2">
                          <select
                            disabled={Boolean(alreadyImported) || importing}
                            value={row.category}
                            onChange={(e) => updateRow(row.id, { category: e.target.value })}
                            aria-label={t('documentsPage.bankStatement.aria.category')}
                            className="w-full rounded-lg border border-[#DDD8CE] bg-white px-2 py-1.5 text-xs text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                          >
                            {isIncomeRow ? (
                              INCOME_CATEGORIES.map((cat) => (
                                <option key={cat} value={cat}>
                                  {translateCategory(cat, t)}
                                </option>
                              ))
                            ) : (
                              <>
                                <optgroup label={t('documentsPage.review.fields.expensesGroup')}>
                                  {EXPENSE_CATEGORIES.map((cat) => (
                                    <option key={cat} value={cat}>
                                      {translateCategory(cat, t)}
                                    </option>
                                  ))}
                                </optgroup>
                                <optgroup label={t('documentsPage.review.fields.deductionsGroup')}>
                                  {DEDUCTION_CREDIT_CATEGORIES.map((cat) => (
                                    <option key={cat} value={cat}>
                                      {translateCategory(cat, t)}
                                    </option>
                                  ))}
                                </optgroup>
                              </>
                            )}
                          </select>
                        </td>

                        <td className="px-3 py-2.5">
                          {alreadyImported ? (
                            <span className="inline-flex items-center gap-1 font-medium text-[#1E6B52] dark:text-[#7CD4B2]">
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                              {t('documentsPage.bankStatement.rowStatus.imported')}
                            </span>
                          ) : issues.length > 0 ? (
                            <span className="inline-flex items-start gap-1 text-[11px] font-medium text-[#B5413B] dark:text-[#F4A28C]">
                              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                              <span>{issues[0]}</span>
                            </span>
                          ) : isDup ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#A06218] dark:text-[#D9B66F]">
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                {duplicate.status === 'intra_statement_duplicate'
                                  ? t('documentsPage.bankStatement.rowStatus.repeatedLine')
                                  : t('documentsPage.bankStatement.rowStatus.possibleDuplicate')}
                              </span>
                              {duplicate.reason && (
                                <p className="text-[10px] leading-snug text-[#6B7671] dark:text-[#9AA9A2]">
                                  {duplicate.reason}
                                </p>
                              )}
                            </div>
                          ) : row.selected ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1E6B52] dark:text-[#7CD4B2]">
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                              {t('documentsPage.bankStatement.rowStatus.readyToImport')}
                            </span>
                          ) : (
                            <span className="text-[11px] text-[#6B7671] dark:text-[#9AA9A2]">
                              {t('documentsPage.bankStatement.rowStatus.excluded')}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Backend Readiness Warning when Safe Bulk Import RPC/Migration is Not Installed */}
          {!canBackendImport && (
            <div className="flex items-start gap-2.5 rounded-2xl border border-[#E6D7B7] bg-[#FDF7EC] p-3.5 text-xs text-[#7F4D12] dark:border-[#4C3B1F] dark:bg-[#241D11] dark:text-[#E5C989]">
              <Lock className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-semibold">
                  {t('documentsPage.bankStatement.backendDisabledTitle')}
                </p>
                <p className="mt-0.5 leading-relaxed opacity-95">
                  {mode === 'demo'
                    ? t('documentsPage.bankStatement.backendDisabledDemo')
                    : t('documentsPage.bankStatement.backendDisabledLive')}
                </p>
              </div>
            </div>
          )}

          {/* Explicit Confirmation Bar before Atomic Import */}
          {confirmingStep && canBackendImport && (
            <div className="rounded-2xl border border-[#173D35]/30 bg-[#F2F6F2] p-4 text-xs text-[#1E2421] dark:border-[#7CD4B2]/30 dark:bg-[#122621] dark:text-[#DCE8E2]">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-[#173D35] dark:text-[#7CD4B2]">
                    {t('documentsPage.bankStatement.confirmBarTitle', { count: counts.selected })}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#46524D] dark:text-[#B3C1BA]">
                    {t('documentsPage.bankStatement.confirmBarDeposits')}{' '}
                    <strong className="tabular-nums">
                      {formatStatementMoney(counts.selectedDeposits, currency, i18n.language)}
                    </strong>{' '}
                    · {t('documentsPage.bankStatement.confirmBarWithdrawals')}{' '}
                    <strong className="tabular-nums">
                      {formatStatementMoney(counts.selectedWithdrawals, currency, i18n.language)}
                    </strong>
                    .{' '}
                    {counts.selectedDuplicates > 0
                      ? t('documentsPage.bankStatement.confirmBarDupWarning', {
                          count: counts.selectedDuplicates,
                        })
                      : t('documentsPage.bankStatement.confirmBarBalanceNote')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => setConfirmingStep(false)}
                    className="rounded-xl border border-[#DDD8CE] bg-white px-3 py-1.5 text-xs font-medium text-[#3C4641] hover:bg-[#FAF8F4] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-[#DCE8E2]"
                  >
                    {t('documentsPage.bankStatement.cancel')}
                  </button>
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => void handleExecuteImport()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#173D35] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#1F5146] disabled:opacity-60 dark:bg-[#2A6B5C]"
                  >
                    {importing ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    {importing
                      ? t('documentsPage.bankStatement.importing')
                      : t('documentsPage.bankStatement.confirmImport', { count: counts.selected })}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Action Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E1D8] pt-4 dark:border-[#1E352F]">
            <div className="flex flex-wrap items-center gap-3 text-xs text-[#56615C] dark:text-[#A5B9A5]">
              <button
                type="button"
                disabled={isExtracting || importing}
                onClick={() => void onRunExtraction(doc)}
                className="inline-flex items-center gap-1.5 font-medium text-[#56615C] hover:text-[#173D35] disabled:opacity-50 dark:text-[#A5B9A5] dark:hover:text-white"
              >
                <Cpu className="h-3.5 w-3.5" />
                {t('documentsPage.bankStatement.reRunAiExtraction')}
              </button>
              <span>·</span>
              <span className="tabular-nums">
                {t('documentsPage.bankStatement.selectedCounter', {
                  selected: counts.selected,
                  total: counts.total,
                })}
              </span>
              {counts.selected > 0 && (
                <>
                  <span>·</span>
                  <span className="tabular-nums text-[#1E6B52] dark:text-[#7CD4B2]">
                    +{formatStatementMoney(counts.selectedDeposits, currency, i18n.language)}
                  </span>
                  <span className="tabular-nums text-[#98362B] dark:text-[#F4A28C]">
                    -{formatStatementMoney(counts.selectedWithdrawals, currency, i18n.language)}
                  </span>
                </>
              )}
            </div>

            <button
              type="button"
              disabled={!canBackendImport || importing || isExtracting || counts.selected === 0}
              title={
                !canBackendImport
                  ? t('documentsPage.bankStatement.importUnavailableTooltip')
                  : undefined
              }
              onClick={handleRequestImport}
              className="inline-flex items-center gap-2 rounded-xl bg-[#173D35] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1F5146] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#2A6B5C] dark:hover:bg-[#34806E]"
            >
              {importing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : !canBackendImport ? (
                <Lock className="h-3.5 w-3.5" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              {importing
                ? t('documentsPage.bankStatement.importing')
                : !canBackendImport
                  ? t('documentsPage.bankStatement.importUnavailable')
                  : t('documentsPage.bankStatement.importSelected', { count: counts.selected })}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
