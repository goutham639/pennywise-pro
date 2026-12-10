import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FileText,
  Landmark,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import {
  DEDUCTION_CREDIT_CATEGORIES,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
} from '../../data/craReferences';
import type {
  BankStatementImportRecord,
  DocumentExtraction,
  DocumentType,
  ExtractedLineItem,
  FinancialDocument,
  InvoicePaymentStatus,
  TaxBreakdownItem,
  Transaction,
  TransactionType,
  UserProfile,
} from '../../types';
import { extractBankStatementDetails } from '../../utils/bankStatementExtraction';
import { formatCAD, formatFileSize, formatShortDate } from '../../utils/finance';
import {
  extractInvoiceDetails,
  extractItemizedDetails,
  parseOptionalNonNegativeNumber,
} from '../../utils/itemizedExtraction';
import { ItemizedReceiptEditor } from '../shared/ItemizedReceiptEditor';
import { PageHeader } from '../shared/PageHeader';
import { PageActionsSlot } from '../layout/TopBarContext';
import { EmptyState, StatusLabel } from '../shared/UiPrimitives';

function formatStatementMoney(amount: number | null, currency?: string | null): string {
  if (amount === null || !Number.isFinite(amount)) return '—';
  const code = currency && /^[A-Z]{3}$/.test(currency.trim().toUpperCase()) ? currency.trim().toUpperCase() : 'CAD';
  if (code === 'CAD') return formatCAD(amount);
  try {
    return new Intl.NumberFormat('en-CA', {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return formatCAD(amount);
  }
}

interface AdminReviewsViewProps {
  assignedClients: UserProfile[];
  documents: FinancialDocument[];
  extractions: DocumentExtraction[];
  transactions: Transaction[];
  statementImports: BankStatementImportRecord[];
  linkedDocumentIds?: Set<string>;
  initialStatusFilter?: 'pending' | 'all' | 'confirmed';
  initialDocumentId?: string | null;
  filterResetKey?: number;
  onRunExtraction: (doc: FinancialDocument) => Promise<boolean | void>;
  onVerifyBankStatement: (doc: FinancialDocument) => Promise<void>;
  onApproveExtraction: (params: {
    document: FinancialDocument;
    extractionId?: string;
    documentType?: DocumentType;
    type: TransactionType;
    date: string;
    amount: number;
    merchant: string;
    category: string;
    income: number | null;
    taxDeducted: number | null;
    subtotal?: number | null;
    taxAmount?: number | null;
    taxBreakdown?: TaxBreakdownItem[];
    currency?: string | null;
    lineItems?: ExtractedLineItem[];
    issueDate?: string | null;
    paymentStatus?: InvoicePaymentStatus | null;
    paymentDate?: string | null;
    createVerifiedTransaction: boolean;
  }) => Promise<void>;
}

export function AdminReviewsView({
  assignedClients,
  documents,
  extractions,
  transactions,
  statementImports,
  linkedDocumentIds,
  initialStatusFilter,
  initialDocumentId,
  filterResetKey,
  onRunExtraction,
  onVerifyBankStatement,
  onApproveExtraction,
}: AdminReviewsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'pending' | 'all' | 'confirmed'>(
    initialStatusFilter ?? 'pending',
  );
  const [selectedDocId, setSelectedDocId] = useState<string | null>(initialDocumentId ?? null);

  useEffect(() => {
    setStatusFilter(initialStatusFilter ?? 'pending');
    if (initialDocumentId !== undefined) {
      setSelectedDocId(initialDocumentId);
    }
  }, [initialStatusFilter, initialDocumentId, filterResetKey]);

  const [extractingId, setExtractingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [approveError, setApproveError] = useState<string | null>(null);

  const [type, setType] = useState<TransactionType>('expense');
  const [date, setDate] = useState('');
  const [amount, setAmount] = useState('');
  const [merchant, setMerchant] = useState('');
  const [category, setCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [income, setIncome] = useState('');
  const [taxDeducted, setTaxDeducted] = useState('');
  const [lineItems, setLineItems] = useState<ExtractedLineItem[]>([]);
  const [subtotal, setSubtotal] = useState('');
  const [taxAmount, setTaxAmount] = useState('');
  const [taxBreakdown, setTaxBreakdown] = useState<TaxBreakdownItem[]>([]);
  const [currency, setCurrency] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<InvoicePaymentStatus>('unknown');
  const [paymentDate, setPaymentDate] = useState('');
  const [createTx, setCreateTx] = useState(true);

  const clientMap = useMemo(
    () => new Map(assignedClients.map((c) => [c.id, c])),
    [assignedClients],
  );
  const extMap = useMemo(
    () => new Map(extractions.map((e) => [e.document_id, e])),
    [extractions],
  );

  const filteredDocs = useMemo(() => {
    return documents.filter((d) => {
      if (statusFilter === 'pending') {
        return (
          d.status === 'Review Required' ||
          d.status === 'Client Confirmed' ||
          d.status === 'Uploaded' ||
          d.status === 'Failed'
        );
      }
      if (statusFilter === 'confirmed') return d.status === 'Confirmed';
      return true;
    });
  }, [documents, statusFilter]);

  const activeDoc = useMemo(
    () => filteredDocs.find((d) => d.id === selectedDocId) ?? filteredDocs[0] ?? null,
    [filteredDocs, selectedDocId],
  );
  const activeExt = activeDoc ? extMap.get(activeDoc.id) ?? null : null;
  const isStatement = activeDoc?.document_type === 'statement';
  const isInvoice = activeDoc?.document_type === 'invoice';
  const existingLinkedTx = useMemo(() => {
    if (!activeDoc) return null;
    return (
      transactions.find(
        (t) => t.receipt_document_id === activeDoc.id && t.client_id === activeDoc.client_id,
      ) ?? null
    );
  }, [activeDoc, transactions]);
  const hasLinkedTx = Boolean(
    activeDoc && (existingLinkedTx || linkedDocumentIds?.has(activeDoc.id) || activeExt?.confirmed_transaction_id),
  );

  const txById = useMemo(() => new Map(transactions.map((t) => [t.id, t])), [transactions]);

  const statementDetails = useMemo(() => {
    if (!activeDoc || !isStatement) return null;
    return extractBankStatementDetails(activeExt, activeDoc);
  }, [activeDoc, activeExt, isStatement]);

  const statementRows = useMemo(() => {
    if (!activeDoc || !isStatement) return [];
    return statementImports
      .filter((imp) => imp.document_id === activeDoc.id)
      .slice()
      .sort((a, b) => {
        if (a.transaction_date !== b.transaction_date) {
          return a.transaction_date.localeCompare(b.transaction_date);
        }
        return a.line_index - b.line_index;
      })
      .map((imp) => ({
        importRecord: imp,
        transaction: txById.get(imp.transaction_id) ?? null,
      }));
  }, [activeDoc, isStatement, statementImports, txById]);

  const linkedStatementCount = useMemo(
    () => statementRows.filter((row) => Boolean(row.transaction)).length,
    [statementRows],
  );
  const verifiedStatementCount = useMemo(
    () => statementRows.filter((row) => row.transaction?.status === 'verified').length,
    [statementRows],
  );
  const importedDepositsTotal = useMemo(
    () =>
      statementRows.reduce((sum, row) => {
        const txType = row.transaction?.type ?? row.importRecord.transaction_type;
        const amt = row.transaction ? row.transaction.amount : row.importRecord.amount;
        return txType === 'income' ? sum + amt : sum;
      }, 0),
    [statementRows],
  );
  const importedWithdrawalsTotal = useMemo(
    () =>
      statementRows.reduce((sum, row) => {
        const txType = row.transaction?.type ?? row.importRecord.transaction_type;
        const amt = row.transaction ? row.transaction.amount : row.importRecord.amount;
        return txType === 'expense' ? sum + amt : sum;
      }, 0),
    [statementRows],
  );

  useEffect(() => {
    if (!activeDoc) return;
    const inferredType: TransactionType =
      activeExt?.suggested_transaction_type ?? (activeDoc.document_type === 't4' ? 'income' : 'expense');
    const itemized = extractItemizedDetails(activeExt);
    const inv = extractInvoiceDetails(activeExt);
    const isInvDoc = activeDoc.document_type === 'invoice';

    setType(inferredType);
    setDate(
      isInvDoc
        ? (inv.issueDate ?? activeExt?.suggested_date ?? new Date().toISOString().slice(0, 10))
        : (activeExt?.suggested_date ?? new Date().toISOString().slice(0, 10)),
    );
    setAmount(activeExt?.suggested_amount !== null && activeExt?.suggested_amount !== undefined ? String(activeExt.suggested_amount) : '');
    setMerchant(activeExt?.suggested_merchant ?? '');
    setCategory(
      activeExt?.suggested_category ?? (inferredType === 'income' ? INCOME_CATEGORIES[0] : EXPENSE_CATEGORIES[0]),
    );
    setIncome(activeExt?.suggested_income !== null && activeExt?.suggested_income !== undefined ? String(activeExt.suggested_income) : '');
    setTaxDeducted(
      activeExt?.suggested_tax_deducted !== null && activeExt?.suggested_tax_deducted !== undefined
        ? String(activeExt.suggested_tax_deducted)
        : '',
    );
    setLineItems(itemized.lineItems);
    setSubtotal(itemized.subtotal !== null ? String(itemized.subtotal) : '');
    setTaxAmount(itemized.taxAmount !== null ? String(itemized.taxAmount) : '');
    setTaxBreakdown(itemized.taxBreakdown);
    setCurrency(itemized.currency ?? '');
    setPaymentStatus(inv.paymentStatus);
    // Never default Actual Payment Date to invoice issue date or today's date.
    // Only pre-populate if a real linked payment transaction was already recorded.
    setPaymentDate(isInvDoc && existingLinkedTx ? existingLinkedTx.transaction_date : '');
    setCreateTx(
      activeDoc.status === 'Confirmed'
        ? false
        : isInvDoc
          ? inv.paymentStatus === 'paid'
          : true,
    );
    setApproveError(null);
  }, [activeDoc, activeExt, existingLinkedTx]);

  const isPaidInvoiceApproval =
    Boolean(isInvoice && activeDoc && activeDoc.status !== 'Confirmed' && paymentStatus === 'paid');
  const hasValidAdminPaymentDate = /^\d{4}-\d{2}-\d{2}$/.test(paymentDate.trim());
  const paidInvoiceRequirementsMissing =
    isPaidInvoiceApproval && (!createTx || !hasValidAdminPaymentDate);

  const handleApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeDoc) return;
    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || !merchant.trim()) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date.trim())) {
      setApproveError('Please enter a valid YYYY-MM-DD document date.');
      return;
    }

    const trimmedPaymentDate = paymentDate.trim();
    if (isPaidInvoiceApproval) {
      if (!createTx) {
        setApproveError(
          'Recording or verifying a paid ledger transaction is required when approving an invoice as Paid in Full. Check the box below or change Payment Status to Unpaid or Unknown.',
        );
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedPaymentDate)) {
        setApproveError(
          'Please select the Actual Payment Date (YYYY-MM-DD) before approving a Paid in Full invoice. The invoice issue date is never used automatically.',
        );
        return;
      }
    }

    const cleanCurrency = /^[A-Z]{3}$/.test(currency.trim().toUpperCase())
      ? currency.trim().toUpperCase()
      : null;

    setSaving(true);
    setApproveError(null);
    try {
      await onApproveExtraction({
        document: activeDoc,
        extractionId: activeExt?.id,
        documentType: activeDoc.document_type,
        type,
        date,
        amount: Math.round(parsedAmount * 100) / 100,
        merchant: merchant.trim(),
        category,
        income: income ? Number(income) : null,
        taxDeducted: taxDeducted ? Number(taxDeducted) : null,
        subtotal: parseOptionalNonNegativeNumber(subtotal),
        taxAmount: parseOptionalNonNegativeNumber(taxAmount),
        taxBreakdown,
        currency: cleanCurrency,
        lineItems: activeDoc.document_type === 't4' ? [] : lineItems,
        issueDate: isInvoice ? date : null,
        paymentStatus: isInvoice ? paymentStatus : null,
        paymentDate:
          isInvoice && paymentStatus === 'paid' && createTx && /^\d{4}-\d{2}-\d{2}$/.test(trimmedPaymentDate)
            ? trimmedPaymentDate
            : null,
        createVerifiedTransaction: isInvoice ? paymentStatus === 'paid' && createTx : createTx,
      });
    } catch (err) {
      setApproveError(
        err instanceof Error && err.message
          ? err.message
          : 'Document approval failed in Supabase. No changes were marked confirmed.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyStatement = async () => {
    if (!activeDoc || activeDoc.document_type !== 'statement') return;
    if (activeDoc.status === 'Confirmed' || linkedStatementCount === 0) return;

    setSaving(true);
    setApproveError(null);
    try {
      await onVerifyBankStatement(activeDoc);
    } catch (err) {
      setApproveError(
        err instanceof Error && err.message
          ? err.message
          : 'Unable to verify imported bank statement transactions.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-end">
        <PageActionsSlot />
      </div>
      <PageHeader
        title="Document Reviews"
        actions={
          <div className="flex items-center gap-1 rounded-xl border border-[#E5E1D8] bg-white p-1 dark:border-[#223A34] dark:bg-[#132420]">
            {(
              [
                { id: 'pending', label: 'Awaiting Review' },
                { id: 'confirmed', label: 'Confirmed' },
                { id: 'all', label: 'All Documents' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setStatusFilter(item.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === item.id
                    ? 'bg-[#173D35] text-white dark:bg-[#D9B66F] dark:text-[#122621]'
                    : 'text-[#56615C] hover:text-[#1E2421] dark:text-[#A5B9A5] dark:hover:text-[#F4F2EC]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="rounded-2xl border border-[#E5E1D8] bg-white shadow-[0_1px_2px_rgba(23,61,53,0.04)] xl:col-span-5 dark:border-[#223A34] dark:bg-[#132420]">
          <div className="border-b border-[#E5E1D8] px-5 py-4 dark:border-[#223A34]">
            <h2 className="font-display text-sm font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
              Assigned Client Queue ({filteredDocs.length})
            </h2>
          </div>

          {filteredDocs.length === 0 ? (
            <div className="p-6">
              <EmptyState
                pennyMood="celebrating"
                title="No documents in this filter"
                description="Switch tabs above to view confirmed or all assigned client documents."
              />
            </div>
          ) : (
            <ul className="divide-y divide-[#EFECE4] dark:divide-[#1E332D]">
              {filteredDocs.map((doc) => (
                <li key={doc.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedDocId(doc.id)}
                    className={`w-full p-4 text-left transition-colors ${
                      activeDoc?.id === doc.id
                        ? 'bg-[#F7F5EF] dark:bg-[#192F2A]'
                        : 'hover:bg-[#FAF8F4] dark:hover:bg-[#192F2A]/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-2 text-sm font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                        <FileText className="h-4 w-4 shrink-0 text-[#173D35] dark:text-[#D9B66F]" />
                        <span className="truncate">{doc.file_name}</span>
                      </span>
                      <StatusLabel status={extractingId === doc.id ? 'Processing' : doc.status} />
                    </div>
                    <p className="mt-1 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                      Client: {clientMap.get(doc.client_id)?.full_name ?? 'Assigned Client'} ·{' '}
                      {formatFileSize(doc.file_size_bytes)} · {formatShortDate(doc.created_at)}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-2xl border border-[#E5E1D8] bg-white p-6 shadow-[0_1px_2px_rgba(23,61,53,0.04)] xl:col-span-7 dark:border-[#223A34] dark:bg-[#132420]">
          {!activeDoc ? (
            <EmptyState
              pennyMood="helpful"
              title="Select a document to review"
              description="Choose a client document from the queue on the left to inspect AI suggestions and approve or correct the record."
            />
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5E1D8] pb-4 dark:border-[#223A34]">
                <div>
                  <h2 className="font-display text-base font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
                    {activeDoc.file_name}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                    Client: {clientMap.get(activeDoc.client_id)?.full_name ?? 'Assigned Client'} · Type:{' '}
                    {activeDoc.document_type.toUpperCase()}
                  </p>
                </div>
                <StatusLabel status={extractingId === activeDoc.id ? 'Processing' : activeDoc.status} />
              </div>

              {activeDoc.demo_preview_text && (
                <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl border border-[#E5E1D8] bg-[#FAF8F4] p-3.5 tabular-nums text-xs leading-relaxed text-[#1E2421] dark:border-[#223A34] dark:bg-[#0D1916] dark:text-[#D5DDD5]">
                  {activeDoc.demo_preview_text}
                </pre>
              )}

              {activeDoc.status === 'Uploaded' || activeDoc.status === 'Failed' ? (
                <div className="rounded-xl border border-dashed border-[#D8D3C6] bg-[#FAF8F4]/70 p-6 text-center dark:border-[#2B473F] dark:bg-[#0D1916]/40">
                  <p className="text-sm font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                    AI extraction has not run for this document yet.
                  </p>
                  <button
                    type="button"
                    disabled={extractingId === activeDoc.id}
                    onClick={async () => {
                      setExtractingId(activeDoc.id);
                      try {
                        await onRunExtraction(activeDoc);
                      } finally {
                        setExtractingId(null);
                      }
                    }}
                    className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#173D35] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1F5146] disabled:opacity-60 dark:bg-[#D9B66F] dark:text-[#122621] dark:hover:bg-[#E4C687]"
                  >
                    {extractingId === activeDoc.id ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Cpu className="h-4 w-4" />
                    )}
                    Run Gemini Extraction
                  </button>
                </div>
              ) : isStatement ? (
                <div className="space-y-4">
                  {activeExt?.summary_note && (
                    <div className="rounded-xl border border-[#DCE5DC] bg-[#F4F8F4] p-3.5 text-xs leading-relaxed text-[#1E2421] dark:border-[#26423A] dark:bg-[#172B26] dark:text-[#E5ECE6]">
                      <span className="font-semibold text-[#173D35] dark:text-[#D9B66F]">AI Summary: </span>
                      {activeExt.summary_note}
                    </div>
                  )}

                  {/* Opening / Closing Balance Summary */}
                  <div className="rounded-xl border border-[#E5E1D8] bg-[#FAF8F4] p-4 dark:border-[#223A34] dark:bg-[#0D1916]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Landmark className="h-4 w-4 text-[#173D35] dark:text-[#D9B66F]" />
                        <h3 className="font-display text-xs font-semibold uppercase tracking-wide text-[#1E2421] dark:text-[#F4F2EC]">
                          Statement Balance Summary
                        </h3>
                      </div>
                      {statementDetails?.reconciliationStatus === 'balanced' && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-[#E7F4EC] px-2 py-0.5 text-[11px] font-medium text-[#1F6A4A] dark:bg-[#1A352A] dark:text-[#7AD4A6]">
                          <CheckCircle2 className="h-3 w-3" />
                          Balances reconciled
                        </span>
                      )}
                      {statementDetails?.reconciliationStatus === 'mismatch' &&
                        statementDetails.reconciliationDiff !== null && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[#FDF4E7] px-2 py-0.5 text-[11px] font-medium text-[#8A5A12] dark:bg-[#332714] dark:text-[#E8C178]">
                            <AlertTriangle className="h-3 w-3" />
                            Diff: {formatStatementMoney(statementDetails.reconciliationDiff, statementDetails.metadata.currency)}
                          </span>
                        )}
                    </div>

                    {(statementDetails?.metadata.institution ||
                      statementDetails?.metadata.account_name ||
                      statementDetails?.metadata.period_start ||
                      statementDetails?.metadata.period_end) && (
                      <p className="mt-1.5 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                        {[
                          statementDetails.metadata.institution,
                          statementDetails.metadata.account_name
                            ? statementDetails.metadata.account_last4
                              ? `${statementDetails.metadata.account_name} (••${statementDetails.metadata.account_last4})`
                              : statementDetails.metadata.account_name
                            : statementDetails.metadata.account_last4
                              ? `Account ••${statementDetails.metadata.account_last4}`
                              : null,
                          statementDetails.metadata.period_start || statementDetails.metadata.period_end
                            ? `${statementDetails.metadata.period_start ?? '?'} to ${statementDetails.metadata.period_end ?? '?'}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}

                    <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div className="rounded-lg border border-[#E5E1D8] bg-white px-3 py-2.5 dark:border-[#223A34] dark:bg-[#132420]">
                        <p className="text-[11px] font-medium text-[#56615C] dark:text-[#A5B9A5]">
                          Opening Balance
                        </p>
                        <p className="mt-0.5 tabular-nums text-sm font-semibold tabular-nums text-[#1E2421] dark:text-[#F4F2EC]">
                          {formatStatementMoney(
                            statementDetails?.metadata.opening_balance ?? null,
                            statementDetails?.metadata.currency,
                          )}
                        </p>
                      </div>
                      <div className="rounded-lg border border-[#E5E1D8] bg-white px-3 py-2.5 dark:border-[#223A34] dark:bg-[#132420]">
                        <p className="text-[11px] font-medium text-[#56615C] dark:text-[#A5B9A5]">
                          Total Deposits
                        </p>
                        <p className="mt-0.5 tabular-nums text-sm font-semibold tabular-nums text-[#1F6A4A] dark:text-[#7AD4A6]">
                          {formatStatementMoney(
                            statementDetails?.metadata.total_deposits ??
                              (statementDetails && statementDetails.extractedDepositsSum > 0
                                ? statementDetails.extractedDepositsSum
                                : statementRows.length > 0
                                  ? importedDepositsTotal
                                  : null),
                            statementDetails?.metadata.currency,
                          )}
                        </p>
                      </div>
                      <div className="rounded-lg border border-[#E5E1D8] bg-white px-3 py-2.5 dark:border-[#223A34] dark:bg-[#132420]">
                        <p className="text-[11px] font-medium text-[#56615C] dark:text-[#A5B9A5]">
                          Total Withdrawals
                        </p>
                        <p className="mt-0.5 tabular-nums text-sm font-semibold tabular-nums text-[#1E2421] dark:text-[#F4F2EC]">
                          {formatStatementMoney(
                            statementDetails?.metadata.total_withdrawals ??
                              (statementDetails && statementDetails.extractedWithdrawalsSum > 0
                                ? statementDetails.extractedWithdrawalsSum
                                : statementRows.length > 0
                                  ? importedWithdrawalsTotal
                                  : null),
                            statementDetails?.metadata.currency,
                          )}
                        </p>
                      </div>
                      <div className="rounded-lg border border-[#E5E1D8] bg-white px-3 py-2.5 dark:border-[#223A34] dark:bg-[#132420]">
                        <p className="text-[11px] font-medium text-[#56615C] dark:text-[#A5B9A5]">
                          Closing Balance
                        </p>
                        <p className="mt-0.5 tabular-nums text-sm font-semibold tabular-nums text-[#1E2421] dark:text-[#F4F2EC]">
                          {formatStatementMoney(
                            statementDetails?.metadata.closing_balance ?? null,
                            statementDetails?.metadata.currency,
                          )}
                        </p>
                      </div>
                    </div>

                    <p className="mt-2.5 text-[11px] text-[#56615C] dark:text-[#A5B9A5]">
                      Opening and closing balances are shown for reconciliation only and are never recorded as ledger transactions.
                    </p>
                  </div>

                  {/* Read-only table of imported lines joined to transactions */}
                  <div className="overflow-hidden rounded-xl border border-[#E5E1D8] dark:border-[#223A34]">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E1D8] bg-[#FAF8F4] px-4 py-3 dark:border-[#223A34] dark:bg-[#0D1916]">
                      <h3 className="font-display text-xs font-semibold uppercase tracking-wide text-[#1E2421] dark:text-[#F4F2EC]">
                        Imported Statement Transactions ({statementRows.length})
                      </h3>
                      {linkedStatementCount > 0 && (
                        <span className="tabular-nums text-xs text-[#56615C] dark:text-[#A5B9A5]">
                          {verifiedStatementCount} of {linkedStatementCount} verified
                        </span>
                      )}
                    </div>

                    {statementRows.length === 0 ? (
                      <div className="p-6 text-center">
                        <p className="text-sm font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                          No imported bank statement transactions yet
                        </p>
                        <p className="mt-1 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                          This bank statement has not had any lines imported into the client ledger yet. Wait for the client to review and import selected lines before verifying.
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="overflow-x-auto">
                          <table className="w-full border-collapse text-left text-xs">
                            <thead>
                              <tr className="border-b border-[#E5E1D8] bg-[#F7F5EF]/70 text-[11px] font-semibold uppercase tracking-wide text-[#56615C] dark:border-[#223A34] dark:bg-[#10201C] dark:text-[#A5B9A5]">
                                <th className="px-3 py-2.5 whitespace-nowrap">Date</th>
                                <th className="px-3 py-2.5">Description</th>
                                <th className="px-3 py-2.5 text-right whitespace-nowrap">Amount</th>
                                <th className="px-3 py-2.5 whitespace-nowrap">Type</th>
                                <th className="px-3 py-2.5">Category</th>
                                <th className="px-3 py-2.5 text-right whitespace-nowrap">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#EFECE4] bg-white dark:divide-[#1E332D] dark:bg-[#132420]">
                              {statementRows.map(({ importRecord, transaction }) => {
                                const displayDate =
                                  transaction?.transaction_date ?? importRecord.transaction_date;
                                const displayType =
                                  transaction?.type ?? importRecord.transaction_type;
                                const displayAmount = transaction
                                  ? transaction.amount
                                  : importRecord.amount;
                                const displayCategory =
                                  transaction?.category ?? importRecord.category;
                                const displayMerchantNote =
                                  transaction?.merchant &&
                                  transaction.merchant.trim().toLowerCase() !==
                                    importRecord.description.trim().toLowerCase()
                                    ? transaction.merchant
                                    : null;

                                return (
                                  <tr
                                    key={importRecord.id}
                                    className="hover:bg-[#FAF8F4]/70 dark:hover:bg-[#192F2A]/40"
                                  >
                                    <td className="px-3 py-2.5 tabular-nums text-xs tabular-nums text-[#56615C] whitespace-nowrap dark:text-[#A5B9A5]">
                                      {formatShortDate(displayDate)}
                                    </td>
                                    <td className="px-3 py-2.5 text-[#1E2421] dark:text-[#F4F2EC]">
                                      <p className="font-medium leading-snug">
                                        {importRecord.description}
                                      </p>
                                      {displayMerchantNote && (
                                        <p className="mt-0.5 text-[11px] text-[#56615C] dark:text-[#A5B9A5]">
                                          Ledger merchant: {displayMerchantNote}
                                        </p>
                                      )}
                                    </td>
                                    <td
                                      className={`px-3 py-2.5 text-right tabular-nums text-xs font-semibold tabular-nums whitespace-nowrap ${
                                        displayType === 'income'
                                          ? 'text-[#1F6A4A] dark:text-[#7AD4A6]'
                                          : 'text-[#1E2421] dark:text-[#F4F2EC]'
                                      }`}
                                    >
                                      {displayType === 'income' ? '+' : '−'}
                                      {formatStatementMoney(
                                        displayAmount,
                                        statementDetails?.metadata.currency,
                                      )}
                                    </td>
                                    <td className="px-3 py-2.5 whitespace-nowrap">
                                      <span
                                        className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-medium ${
                                          displayType === 'income'
                                            ? 'bg-[#E7F4EC] text-[#1F6A4A] dark:bg-[#1A352A] dark:text-[#7AD4A6]'
                                            : 'bg-[#F2EFE8] text-[#45504B] dark:bg-[#1E332D] dark:text-[#C5D1C8]'
                                        }`}
                                      >
                                        {displayType === 'income' ? 'Income' : 'Expense'}
                                      </span>
                                    </td>
                                    <td className="px-3 py-2.5 text-[#3F4B45] dark:text-[#C9D5CC]">
                                      {displayCategory}
                                    </td>
                                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                      {transaction ? (
                                        <StatusLabel status={transaction.status} />
                                      ) : (
                                        <span className="text-[11px] font-medium text-[#8C2D25] dark:text-[#F09A94]">
                                          Unlinked
                                        </span>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E1D8] bg-[#FAF8F4] px-4 py-2.5 text-xs text-[#56615C] dark:border-[#223A34] dark:bg-[#0D1916] dark:text-[#A5B9A5]">
                          <span>Imported ledger totals (read-only)</span>
                          <div className="flex flex-wrap items-center gap-4 tabular-nums tabular-nums">
                            <span className="text-[#1F6A4A] dark:text-[#7AD4A6]">
                              Deposits:{' '}
                              {formatStatementMoney(
                                importedDepositsTotal,
                                statementDetails?.metadata.currency,
                              )}
                            </span>
                            <span className="text-[#1E2421] dark:text-[#F4F2EC]">
                              Withdrawals:{' '}
                              {formatStatementMoney(
                                importedWithdrawalsTotal,
                                statementDetails?.metadata.currency,
                              )}
                            </span>
                          </div>
                        </div>
                      </>
                    )}
                  </div>

                  {approveError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-[#DFB6B2] bg-[#FDF4F3] p-3 text-xs leading-relaxed text-[#8C2D25] dark:border-[#632E2B] dark:bg-[#2B1716] dark:text-[#F09A94]"
                    >
                      <span className="font-semibold">Verification failed: </span>
                      {approveError}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E1D8] pt-4 dark:border-[#223A34]">
                    {activeDoc.status === 'Confirmed' ? (
                      <div className="inline-flex items-center gap-2 text-xs font-medium text-[#1F6A4A] dark:text-[#7AD4A6]">
                        <ShieldCheck className="h-4 w-4 shrink-0" />
                        <span>
                          Statement Confirmed · {verifiedStatementCount} of {linkedStatementCount} imported transaction
                          {linkedStatementCount === 1 ? '' : 's'} verified without amount changes.
                        </span>
                      </div>
                    ) : (
                      <>
                        <p className="text-xs text-[#56615C] dark:text-[#A5B9A5]">
                          Marks all linked imported transactions verified without altering amounts, marks the statement Confirmed, and records an audit log entry.
                        </p>
                        <button
                          type="button"
                          disabled={saving || linkedStatementCount === 0}
                          onClick={handleVerifyStatement}
                          className="inline-flex items-center gap-2 rounded-xl bg-[#173D35] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1F5146] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#D9B66F] dark:text-[#122621] dark:hover:bg-[#E4C687]"
                        >
                          {saving ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <CheckCircle2 className="h-4 w-4" />
                          )}
                          {saving ? 'Verifying...' : 'Verify all imported transactions'}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ) : (
                <form onSubmit={handleApprove} className="space-y-4">
                  {activeExt?.summary_note && (
                    <div className="rounded-xl border border-[#DCE5DC] bg-[#F4F8F4] p-3.5 text-xs leading-relaxed text-[#1E2421] dark:border-[#26423A] dark:bg-[#172B26] dark:text-[#E5ECE6]">
                      <span className="font-semibold text-[#173D35] dark:text-[#D9B66F]">AI Summary: </span>
                      {activeExt.summary_note}
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-medium text-[#1E2421] dark:text-[#D5DDD5]">Type</label>
                      <select
                        value={type}
                        onChange={(e) => setType(e.target.value as TransactionType)}
                        className="mt-1 w-full rounded-xl border border-[#D8D3C6] bg-[#FAF8F4] px-3 py-2 text-sm text-[#1E2421] outline-none focus:border-[#173D35] focus:bg-white dark:border-[#2B473F] dark:bg-[#0D1916] dark:text-[#F4F2EC]"
                      >
                        <option value="expense">Expense</option>
                        <option value="income">Income</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#1E2421] dark:text-[#D5DDD5]">
                        {isInvoice ? 'Issue Date' : 'Date'}
                      </label>
                      <input
                        type="date"
                        required
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[#D8D3C6] bg-[#FAF8F4] px-3 py-2 tabular-nums text-sm text-[#1E2421] outline-none focus:border-[#173D35] focus:bg-white dark:border-[#2B473F] dark:bg-[#0D1916] dark:text-[#F4F2EC]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#1E2421] dark:text-[#D5DDD5]">
                        {isInvoice ? 'Vendor / Issuer' : 'Merchant / Employer'}
                      </label>
                      <input
                        type="text"
                        required
                        value={merchant}
                        onChange={(e) => setMerchant(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[#D8D3C6] bg-[#FAF8F4] px-3 py-2 text-sm text-[#1E2421] outline-none focus:border-[#173D35] focus:bg-white dark:border-[#2B473F] dark:bg-[#0D1916] dark:text-[#F4F2EC]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#1E2421] dark:text-[#D5DDD5]">
                        Amount (CAD)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[#D8D3C6] bg-[#FAF8F4] px-3 py-2 tabular-nums text-sm text-[#1E2421] outline-none focus:border-[#173D35] focus:bg-white dark:border-[#2B473F] dark:bg-[#0D1916] dark:text-[#F4F2EC]"
                      />
                    </div>
                    {isInvoice && (
                      <div>
                        <label className="block text-xs font-medium text-[#1E2421] dark:text-[#D5DDD5]">
                          Payment Status
                        </label>
                        <select
                          value={paymentStatus}
                          disabled={activeDoc.status === 'Confirmed'}
                          onChange={(e) => {
                            const nextStatus = e.target.value as InvoicePaymentStatus;
                            setPaymentStatus(nextStatus);
                            if (nextStatus === 'paid') {
                              setCreateTx(true);
                            } else {
                              setCreateTx(false);
                              setPaymentDate('');
                            }
                          }}
                          className="mt-1 w-full rounded-xl border border-[#D8D3C6] bg-[#FAF8F4] px-3 py-2 text-sm text-[#1E2421] outline-none focus:border-[#173D35] focus:bg-white disabled:opacity-60 dark:border-[#2B473F] dark:bg-[#0D1916] dark:text-[#F4F2EC]"
                        >
                          <option value="unpaid">Unpaid (Balance Due)</option>
                          <option value="partially_paid">Partially Paid</option>
                          <option value="paid">Paid in Full</option>
                          <option value="unknown">Unknown (Verify Later)</option>
                        </select>
                      </div>
                    )}
                    <div className={isInvoice ? '' : 'sm:col-span-2'}>
                      <label className="block text-xs font-medium text-[#1E2421] dark:text-[#D5DDD5]">Category</label>
                      <select
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[#D8D3C6] bg-[#FAF8F4] px-3 py-2 text-sm text-[#1E2421] outline-none focus:border-[#173D35] focus:bg-white dark:border-[#2B473F] dark:bg-[#0D1916] dark:text-[#F4F2EC]"
                      >
                        {type === 'income' ? (
                          INCOME_CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))
                        ) : (
                          <>
                            <optgroup label="Expenses">
                              {EXPENSE_CATEGORIES.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </optgroup>
                            <optgroup label="Deductions & credits">
                              {DEDUCTION_CREDIT_CATEGORIES.map((c) => (
                                <option key={c} value={c}>
                                  {c}
                                </option>
                              ))}
                            </optgroup>
                          </>
                        )}
                      </select>
                    </div>
                  </div>

                  {activeDoc.document_type !== 't4' && (
                    <ItemizedReceiptEditor
                      documentType={activeDoc.document_type}
                      paymentStatus={isInvoice ? paymentStatus : null}
                      lineItems={lineItems}
                      subtotal={subtotal}
                      taxAmount={taxAmount}
                      taxBreakdown={taxBreakdown}
                      grandTotal={amount}
                      currency={currency}
                      readOnly={activeDoc.status === 'Confirmed'}
                      onLineItemsChange={setLineItems}
                      onSubtotalChange={setSubtotal}
                      onTaxAmountChange={setTaxAmount}
                      onTaxBreakdownChange={setTaxBreakdown}
                      onGrandTotalChange={setAmount}
                      onCurrencyChange={setCurrency}
                    />
                  )}

                  {activeDoc.status !== 'Confirmed' && (
                    isInvoice ? (
                      paymentStatus === 'paid' ? (
                        <div className="space-y-3 rounded-xl border border-[#E5E1D8] bg-[#FAF8F4]/70 p-3.5 dark:border-[#223A34] dark:bg-[#0D1916]/60">
                          <label className="flex items-start gap-2 text-xs leading-relaxed text-[#56615C] dark:text-[#A5B9A5]">
                            <input
                              type="checkbox"
                              checked={createTx}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setCreateTx(checked);
                                if (!checked) {
                                  setPaymentDate('');
                                }
                              }}
                              className="mt-0.5 h-4 w-4 shrink-0 rounded border-[#D8D3C6] accent-[#173D35] dark:accent-[#D9B66F]"
                            />
                            <span>
                              {hasLinkedTx
                                ? 'Update and verify the 1 existing linked payment transaction for this paid invoice (no duplicate transactions created). '
                                : 'Post 1 single verified paid transaction for the final grand total to the client’s confirmed ledger (line items are not counted as separate expenses). '}
                              <span className="font-medium text-[#173D35] dark:text-[#D9B66F]">
                                Required when approving an invoice as Paid in Full.
                              </span>{' '}
                              To approve without posting a full payment, change Payment Status above to <strong>Unpaid</strong> or <strong>Unknown</strong>.
                            </span>
                          </label>

                          {createTx ? (
                            <div className="border-t border-[#E5E1D8] pt-3 dark:border-[#223A34]">
                              <label
                                htmlFor={`admin-actual-payment-date-${activeDoc.id}`}
                                className="block text-xs font-medium text-[#1E2421] dark:text-[#D5DDD5]"
                              >
                                Actual Payment Date <span className="text-[#B5413B] dark:text-[#F4A28C]">*</span>
                              </label>
                              <input
                                id={`admin-actual-payment-date-${activeDoc.id}`}
                                type="date"
                                required
                                value={paymentDate}
                                onChange={(e) => setPaymentDate(e.target.value)}
                                className="mt-1 w-full rounded-xl border border-[#D8D3C6] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] outline-none focus:border-[#173D35] sm:max-w-xs dark:border-[#2B473F] dark:bg-[#0D1916] dark:text-[#F4F2EC]"
                              />
                              <p className="mt-1 text-[11px] leading-relaxed text-[#56615C] dark:text-[#A5B9A5]">
                                Required. Confirm the actual date payment was made — the invoice issue date is never used automatically.
                              </p>
                            </div>
                          ) : (
                            <div className="flex items-start gap-2 rounded-lg border border-[#E6D7B7] bg-[#FDF7EC] px-3 py-2 text-[11px] leading-relaxed text-[#7F4D12] dark:border-[#4C3B1F] dark:bg-[#241D11] dark:text-[#E5C989]">
                              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                              <span>
                                Recording or verifying the ledger transaction and providing an Actual Payment Date are required to approve an invoice as <strong>Paid in Full</strong>. Check the box above or switch Payment Status to <strong>Unpaid</strong> or <strong>Unknown</strong>.
                              </span>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="flex items-start gap-2.5 rounded-xl border border-[#E6D7B7] bg-[#FDF7EC] px-3.5 py-2.5 text-xs text-[#7F4D12] dark:border-[#4C3B1F] dark:bg-[#241D11] dark:text-[#E5C989]">
                          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                          <div>
                            <p className="font-semibold">
                              Financial obligation only — no full paid ledger transaction will be posted
                            </p>
                            <p className="mt-0.5 leading-relaxed opacity-95">
                              Because this invoice is marked{' '}
                              <strong>
                                {paymentStatus === 'unpaid'
                                  ? 'Unpaid'
                                  : paymentStatus === 'partially_paid'
                                    ? 'Partially Paid'
                                    : 'Payment Status Unknown'}
                              </strong>
                              , approving marks the document Confirmed without creating or overwriting a full-amount paid transaction.
                            </p>
                          </div>
                        </div>
                      )
                    ) : (
                      <label className="flex items-start gap-2 text-xs leading-relaxed text-[#56615C] dark:text-[#A5B9A5]">
                        <input
                          type="checkbox"
                          checked={createTx}
                          onChange={(e) => setCreateTx(e.target.checked)}
                          className="mt-0.5 h-4 w-4 shrink-0 rounded border-[#D8D3C6] accent-[#173D35] dark:accent-[#D9B66F]"
                        />
                        <span>
                          {hasLinkedTx
                            ? 'Update and verify the 1 existing linked transaction for this document’s grand total (no duplicate transactions created).'
                            : 'Post 1 single verified transaction for the final grand total to the client’s confirmed ledger (line items are not counted as separate expenses).'}
                        </span>
                      </label>
                    )
                  )}

                  {approveError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-[#DFB6B2] bg-[#FDF4F3] p-3 text-xs leading-relaxed text-[#8C2D25] dark:border-[#632E2B] dark:bg-[#2B1716] dark:text-[#F09A94]"
                    >
                      <span className="font-semibold">Approval failed: </span>
                      {approveError}
                    </div>
                  )}

                  <div className="flex justify-end border-t border-[#E5E1D8] pt-4 dark:border-[#223A34]">
                    <button
                      type="submit"
                      disabled={saving || paidInvoiceRequirementsMissing}
                      className="inline-flex items-center gap-2 rounded-xl bg-[#173D35] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1F5146] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#D9B66F] dark:text-[#122621] dark:hover:bg-[#E4C687]"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      {saving
                        ? 'Saving...'
                        : activeDoc.status === 'Confirmed'
                          ? 'Save Admin Corrections'
                          : 'Approve & Mark Confirmed'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
