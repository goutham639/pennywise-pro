import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cpu,
  CreditCard,
  Download,
  Eye,
  FileText,
  Layers,
  Loader2,
  MoreVertical,
  Pencil,
  Receipt,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  DEDUCTION_CREDIT_CATEGORIES,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
} from '../../data/craReferences';
import {
  downloadLiveDocumentBlob,
  getSignedDocumentUrl,
  type BankStatementImportItemPayload,
} from '../../services/dataService';
import type {
  AppMode,
  BankStatementImportRecord,
  BankStatementMetadata,
  DocumentExtraction,
  DocumentType,
  ExtractedLineItem,
  FinancialDocument,
  InvoicePaymentStatus,
  TaxBreakdownItem,
  Transaction,
  TransactionType,
} from '../../types';
import {
  extractBankStatementDetails,
  isLikelyBankStatementFileName,
} from '../../utils/bankStatementExtraction';
import { formatDate, formatFileSize, formatMoney, translateCategory } from '../../utils/finance';
import {
  extractInvoiceDetails,
  extractItemizedDetails,
  parseOptionalNonNegativeNumber,
} from '../../utils/itemizedExtraction';
import { BankStatementReviewPanel } from '../shared/BankStatementReviewPanel';
import { ItemizedReceiptEditor } from '../shared/ItemizedReceiptEditor';
import { PennyNote } from '../shared/PennyMascot';
import { ExtractionProgress, ScanningDocIcon } from '../shared/ExtractionProgress';
import {
  EmptyState,
  PaymentStatusLabel,
  StatusLabel,
} from '../shared/UiPrimitives';

interface DocumentsViewProps {
  mode: AppMode;
  documents: FinancialDocument[];
  extractions: DocumentExtraction[];
  transactions: Transaction[];
  statementImports: BankStatementImportRecord[];
  bankStatementImportReady: boolean;
  onUploadDocument: (file: File, docType: DocumentType, notes: string) => Promise<void>;
  onRunExtraction: (doc: FinancialDocument) => Promise<boolean | void>;
  onImportBankStatementTransactions: (params: {
    document: FinancialDocument;
    batchIdempotencyKey: string;
    statementMetadata: BankStatementMetadata;
    selectedItems: BankStatementImportItemPayload[];
  }) => Promise<void>;
  onConfirmExtraction: (params: {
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
    invoiceNumber?: string | null;
    customerName?: string | null;
    issueDate?: string | null;
    dueDate?: string | null;
    paymentStatus?: InvoicePaymentStatus | null;
    amountPaid?: number | null;
    balanceDue?: number | null;
    paymentDate?: string | null;
    createVerifiedTransaction: boolean;
  }) => Promise<void>;
  onRecordInvoicePayment: (params: {
    document: FinancialDocument;
    paymentDate: string;
    paymentAmount: number;
    paymentStatus: 'paid' | 'partially_paid';
    paymentNote?: string;
  }) => Promise<void>;
  onReconcileInvoice: (params: {
    document: FinancialDocument;
    invoiceNumber: string | null;
    customerName: string | null;
    issueDate: string | null;
    dueDate: string | null;
    paymentStatus: 'unpaid' | 'partially_paid' | 'unknown';
    amountPaid: number;
    linkedTxAction: 'unlink_keep' | 'remove_recorded_unpaid';
  }) => Promise<void>;
  onUpdateConfirmedDocument: (params: {
    document: FinancialDocument;
    documentType: DocumentType;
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
    invoiceNumber?: string | null;
    customerName?: string | null;
    issueDate?: string | null;
    dueDate?: string | null;
    paymentStatus?: InvoicePaymentStatus | null;
    amountPaid?: number | null;
    balanceDue?: number | null;
    linkedTxAction: 'sync_update' | 'unlink_keep' | 'remove_recorded_unpaid';
  }) => Promise<void>;
  onDeleteDocument: (
    doc: FinancialDocument,
    linkedTxAction: 'unlink_keep' | 'delete_linked_recorded',
  ) => Promise<void>;
  onNavigateToTransactions?: () => void;
}

const ALLOWED_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

type DocFilter = 'all' | 'review' | 'confirmed' | 'uploaded';

function isConfirmedStatus(status: FinancialDocument['status']): boolean {
  return status === 'Confirmed' || status === 'Client Confirmed';
}

function formatDocMoney(
  amount: number,
  currency: string | null | undefined,
  language: string,
): string {
  const code = (currency || 'CAD').toUpperCase();
  if (code === 'CAD') {
    return formatMoney(amount);
  }
  const locale = language.startsWith('fr') ? 'fr-CA' : 'en-CA';
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${formatMoney(amount)} (${code})`;
  }
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType || 'application/octet-stream' });
}

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface DocumentCardProps {
  mode: AppMode;
  doc: FinancialDocument;
  extraction: DocumentExtraction | null;
  allTransactions: Transaction[];
  statementImports: BankStatementImportRecord[];
  bankStatementImportReady: boolean;
  linkedTransaction: Transaction | null;
  linkedTransactions: Transaction[];
  isExpanded: boolean;
  isExtracting: boolean;
  isMenuOpen: boolean;
  onToggleExpand: () => void;
  onCollapse: () => void;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  onRunExtraction: (doc: FinancialDocument) => Promise<void>;
  onConfirmExtraction: DocumentsViewProps['onConfirmExtraction'];
  onImportBankStatementTransactions: DocumentsViewProps['onImportBankStatementTransactions'];
  onOpenRecordPayment: (doc: FinancialDocument) => void;
  onOpenReconcileInvoice: (doc: FinancialDocument) => void;
  onOpenEditDetails: (doc: FinancialDocument) => void;
  onViewOriginal: (doc: FinancialDocument) => void;
  onDownload: (doc: FinancialDocument) => void;
  onViewLinkedTransaction: (tx: Transaction) => void;
  onNavigateToTransactions?: () => void;
  onRequestDelete: (doc: FinancialDocument) => void;
}

function DocumentCard({
  mode,
  doc,
  extraction,
  allTransactions,
  statementImports,
  bankStatementImportReady,
  linkedTransaction,
  linkedTransactions,
  isExpanded,
  isExtracting,
  isMenuOpen,
  onToggleExpand,
  onCollapse,
  onToggleMenu,
  onCloseMenu,
  onRunExtraction,
  onConfirmExtraction,
  onImportBankStatementTransactions,
  onOpenRecordPayment,
  onOpenReconcileInvoice,
  onOpenEditDetails,
  onViewOriginal,
  onDownload,
  onViewLinkedTransaction,
  onNavigateToTransactions,
  onRequestDelete,
}: DocumentCardProps) {
  const { t, i18n } = useTranslation();

  // Close the ⋮ menu on any click outside it (header and sidebar included) or on Escape.
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isMenuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onCloseMenu();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMenu();
    };
    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMenuOpen, onCloseMenu]);
  const confirmed = isConfirmedStatus(doc.status);
  const hasVerifiedLinkedTx = linkedTransactions.some((t) => t.status === 'verified');
  const hasRecordedLinkedTx = linkedTransactions.some((t) => t.status === 'recorded');
  const isProfessionallyVerified =
    doc.status === 'Confirmed' ||
    hasVerifiedLinkedTx ||
    Boolean(extraction?.reviewed_at || extraction?.confirmed_transaction_id);

  const itemizedSnapshot = useMemo(() => extractItemizedDetails(extraction), [extraction]);
  const invoiceSnapshot = useMemo(() => extractInvoiceDetails(extraction), [extraction]);
  const statementSnapshot = useMemo(
    () => extractBankStatementDetails(extraction, doc),
    [extraction, doc],
  );
  const isBankStatement = statementSnapshot.isBankStatement;
  const isSavedInvoice = doc.document_type === 'invoice' && !isBankStatement;
  const canRecordInvoicePayment =
    confirmed &&
    isSavedInvoice &&
    invoiceSnapshot.paymentStatus !== 'paid' &&
    !isProfessionallyVerified;
  // Strictly show "Reconcile as Unpaid Invoice" ONLY for appropriate invoice records — never for receipts or statements
  const canReconcileAsInvoice =
    isSavedInvoice &&
    doc.status === 'Client Confirmed' &&
    !isProfessionallyVerified &&
    Boolean(extraction) &&
    hasRecordedLinkedTx &&
    invoiceSnapshot.paymentStatus !== 'unpaid';
  const canEditConfirmedDetails =
    !isBankStatement &&
    doc.status === 'Client Confirmed' &&
    !isProfessionallyVerified &&
    Boolean(extraction);
  const canDeleteDocument = !isProfessionallyVerified && doc.status !== 'Processing';

  // Per-card editable form state (only used when Review Required & expanded)
  const [reviewDocType, setReviewDocType] = useState<DocumentType>(doc.document_type);
  const [reviewType, setReviewType] = useState<TransactionType>('expense');
  const [reviewDate, setReviewDate] = useState('');
  const [reviewAmount, setReviewAmount] = useState('');
  const [reviewMerchant, setReviewMerchant] = useState('');
  const [reviewCategory, setReviewCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [reviewIncome, setReviewIncome] = useState('');
  const [reviewTaxDeducted, setReviewTaxDeducted] = useState('');
  const [reviewLineItems, setReviewLineItems] = useState<ExtractedLineItem[]>([]);
  const [reviewSubtotal, setReviewSubtotal] = useState('');
  const [reviewTaxAmount, setReviewTaxAmount] = useState('');
  const [reviewTaxBreakdown, setReviewTaxBreakdown] = useState<TaxBreakdownItem[]>([]);
  const [reviewCurrency, setReviewCurrency] = useState('');
  // Invoice-specific editable state
  const [reviewInvoiceNumber, setReviewInvoiceNumber] = useState('');
  const [reviewCustomerName, setReviewCustomerName] = useState('');
  const [reviewDueDate, setReviewDueDate] = useState('');
  const [reviewPaymentStatus, setReviewPaymentStatus] = useState<InvoicePaymentStatus>('unknown');
  const [reviewAmountPaid, setReviewAmountPaid] = useState('');
  const [reviewPaymentDate, setReviewPaymentDate] = useState('');
  const [createLinkedTx, setCreateLinkedTx] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  useEffect(() => {
    const inferredType: TransactionType =
      extraction?.suggested_transaction_type ?? (doc.document_type === 't4' ? 'income' : 'expense');
    const itemized = extractItemizedDetails(extraction);
    const inv = extractInvoiceDetails(extraction);
    const initialDocType = doc.document_type;

    setReviewDocType(initialDocType);
    setReviewType(inferredType);
    setReviewDate(inv.issueDate ?? extraction?.suggested_date ?? new Date().toISOString().slice(0, 10));
    setReviewAmount(
      extraction?.suggested_amount !== null && extraction?.suggested_amount !== undefined
        ? String(extraction.suggested_amount)
        : '',
    );
    setReviewMerchant(extraction?.suggested_merchant ?? '');
    setReviewCategory(
      extraction?.suggested_category ??
        (inferredType === 'income' ? INCOME_CATEGORIES[0] : EXPENSE_CATEGORIES[0]),
    );
    setReviewIncome(
      extraction?.suggested_income !== null && extraction?.suggested_income !== undefined
        ? String(extraction.suggested_income)
        : '',
    );
    setReviewTaxDeducted(
      extraction?.suggested_tax_deducted !== null && extraction?.suggested_tax_deducted !== undefined
        ? String(extraction.suggested_tax_deducted)
        : '',
    );
    setReviewLineItems(itemized.lineItems);
    setReviewSubtotal(itemized.subtotal !== null ? String(itemized.subtotal) : '');
    setReviewTaxAmount(itemized.taxAmount !== null ? String(itemized.taxAmount) : '');
    setReviewTaxBreakdown(itemized.taxBreakdown);
    setReviewCurrency(itemized.currency ?? '');
    setReviewInvoiceNumber(inv.invoiceNumber ?? '');
    setReviewCustomerName(inv.customerName ?? '');
    setReviewDueDate(inv.dueDate ?? '');
    setReviewPaymentStatus(inv.paymentStatus);
    setReviewAmountPaid(inv.amountPaid !== null ? String(inv.amountPaid) : '');
    // Actual Payment Date must always be entered explicitly (never defaulted to issue date or today's date)
    setReviewPaymentDate('');
    // Receipts default to creating 1 ledger transaction (unchanged); paid invoices require recording payment, while unpaid/unknown/partial default off
    setCreateLinkedTx(
      initialDocType === 'invoice' ? inv.paymentStatus === 'paid' && !confirmed : !confirmed,
    );
    setReviewError(null);
  }, [
    doc.id,
    doc.document_type,
    doc.status,
    confirmed,
    linkedTransaction?.id,
    extraction?.id,
    extraction?.suggested_amount,
    extraction?.suggested_merchant,
    extraction?.suggested_date,
    extraction?.suggested_category,
    extraction?.suggested_subtotal,
    extraction?.suggested_tax_amount,
    extraction?.line_items?.length,
    extraction?.invoice_number,
    extraction?.customer_name,
    extraction?.issue_date,
    extraction?.due_date,
    extraction?.payment_status,
    extraction?.amount_paid,
    extraction?.balance_due,
  ]);

  const handleConfirmSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setReviewError(null);

    const parsedAmount = Number(reviewAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setReviewError(t('documentsPage.review.validation.amountPositive'));
      return;
    }
    if (!reviewMerchant.trim()) {
      setReviewError(t('documentsPage.review.validation.merchantRequired'));
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(reviewDate)) {
      setReviewError(t('documentsPage.review.validation.dateRequired'));
      return;
    }

    if (!reviewCategory.trim()) {
      setReviewError(t('documentsPage.review.validation.categoryRequired'));
      return;
    }

    const parsedSubtotal =
      reviewSubtotal.trim() === '' ? null : parseOptionalNonNegativeNumber(reviewSubtotal);
    if (reviewSubtotal.trim() !== '' && parsedSubtotal === null) {
      setReviewError(t('documentsPage.review.validation.subtotalInvalid'));
      return;
    }
    const parsedTaxAmount =
      reviewTaxAmount.trim() === '' ? null : parseOptionalNonNegativeNumber(reviewTaxAmount);
    if (reviewTaxAmount.trim() !== '' && parsedTaxAmount === null) {
      setReviewError(t('documentsPage.review.validation.taxInvalid'));
      return;
    }
    const parsedIncome =
      reviewIncome.trim() === '' ? null : parseOptionalNonNegativeNumber(reviewIncome);
    if (reviewIncome.trim() !== '' && parsedIncome === null) {
      setReviewError(t('documentsPage.review.validation.incomeInvalid'));
      return;
    }
    const parsedTaxDeducted =
      reviewTaxDeducted.trim() === '' ? null : parseOptionalNonNegativeNumber(reviewTaxDeducted);
    if (reviewTaxDeducted.trim() !== '' && parsedTaxDeducted === null) {
      setReviewError(t('documentsPage.review.validation.taxDeductedInvalid'));
      return;
    }

    if (reviewDocType !== 't4') {
      const invalidLineItem = reviewLineItems.find(
        (item) =>
          (item.quantity !== null && (!Number.isFinite(item.quantity) || item.quantity < 0)) ||
          (item.unit_price !== null && (!Number.isFinite(item.unit_price) || item.unit_price < 0)) ||
          (item.line_total !== null && (!Number.isFinite(item.line_total) || item.line_total < 0)),
      );
      if (invalidLineItem) {
        setReviewError(t('documentsPage.review.validation.lineItemsInvalid'));
        return;
      }
    }

    const isInvoiceForm = reviewDocType === 'invoice';
    if (isInvoiceForm && reviewDueDate.trim() !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(reviewDueDate.trim())) {
      setReviewError(t('documentsPage.review.validation.dueDateInvalid'));
      return;
    }

    const parsedAmountPaid =
      isInvoiceForm && reviewAmountPaid.trim() !== ''
        ? parseOptionalNonNegativeNumber(reviewAmountPaid)
        : null;
    if (isInvoiceForm && reviewAmountPaid.trim() !== '' && parsedAmountPaid === null) {
      setReviewError(t('documentsPage.review.validation.amountPaidInvalid'));
      return;
    }
    if (isInvoiceForm && parsedAmountPaid !== null && parsedAmountPaid > parsedAmount) {
      setReviewError(t('documentsPage.review.validation.amountPaidExceedsTotal'));
      return;
    }

    const cleanCurrency = /^[A-Z]{3}$/.test(reviewCurrency.trim().toUpperCase())
      ? reviewCurrency.trim().toUpperCase()
      : null;

    const cleanTotal = Math.round(parsedAmount * 100) / 100;
    const computedAmountPaid = !isInvoiceForm
      ? null
      : reviewPaymentStatus === 'paid'
        ? cleanTotal
        : reviewPaymentStatus === 'unpaid'
          ? 0
          : reviewPaymentStatus === 'partially_paid'
            ? (parsedAmountPaid ?? 0)
            : parsedAmountPaid;
    const computedBalanceDue = !isInvoiceForm
      ? null
      : reviewPaymentStatus === 'paid'
        ? 0
        : Math.max(Math.round((cleanTotal - (computedAmountPaid ?? 0)) * 100) / 100, 0);

    // Unpaid, partially paid, or unknown invoices NEVER auto-create a paid expense transaction
    const shouldCreateOrUpdateTx = isInvoiceForm
      ? reviewPaymentStatus === 'paid' && createLinkedTx
      : linkedTransaction
        ? linkedTransaction.status === 'recorded'
        : createLinkedTx;

    const trimmedPaymentDate = reviewPaymentDate.trim();
    if (isInvoiceForm && reviewPaymentStatus === 'paid' && !linkedTransaction) {
      if (!createLinkedTx) {
        setReviewError(t('documentsPage.review.validation.paidRequiresLedgerTx'));
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmedPaymentDate)) {
        setReviewError(t('documentsPage.review.validation.paymentDateRequired'));
        return;
      }
    }

    const explicitPaymentDate =
      isInvoiceForm && reviewPaymentStatus === 'paid' && shouldCreateOrUpdateTx && /^\d{4}-\d{2}-\d{2}$/.test(trimmedPaymentDate)
        ? trimmedPaymentDate
        : null;

    setConfirming(true);
    try {
      await onConfirmExtraction({
        document: doc,
        extractionId: extraction?.id,
        documentType: reviewDocType,
        type: reviewType,
        date: reviewDate,
        amount: cleanTotal,
        merchant: reviewMerchant.trim(),
        category: reviewCategory.trim(),
        income: parsedIncome,
        taxDeducted: parsedTaxDeducted,
        subtotal: parsedSubtotal,
        taxAmount: parsedTaxAmount,
        taxBreakdown: reviewTaxBreakdown,
        currency: cleanCurrency,
        lineItems: reviewDocType === 't4' ? [] : reviewLineItems,
        invoiceNumber: isInvoiceForm ? reviewInvoiceNumber.trim() || null : null,
        customerName: isInvoiceForm ? reviewCustomerName.trim() || null : null,
        issueDate: isInvoiceForm ? reviewDate : null,
        dueDate: isInvoiceForm ? reviewDueDate.trim() || null : null,
        paymentStatus: isInvoiceForm ? reviewPaymentStatus : null,
        amountPaid: computedAmountPaid,
        balanceDue: computedBalanceDue,
        paymentDate: explicitPaymentDate,
        createVerifiedTransaction: shouldCreateOrUpdateTx,
      });
      // Collapse details only after the database confirmation succeeds
      onCollapse();
    } catch (err) {
      // Preserve actual backend error and keep card expanded in Ready for Confirmation
      setReviewError(
        err instanceof Error ? err.message : t('documentsPage.review.validation.confirmFailed'),
      );
    } finally {
      setConfirming(false);
    }
  };

  const isPaidInvoiceConfirmation =
    reviewDocType === 'invoice' && reviewPaymentStatus === 'paid' && !linkedTransaction;
  const hasValidReviewPaymentDate = /^\d{4}-\d{2}-\d{2}$/.test(reviewPaymentDate.trim());
  const paidInvoiceRequirementsMissing =
    isPaidInvoiceConfirmation && (!createLinkedTx || !hasValidReviewPaymentDate);

  const primaryTitle = extraction?.suggested_merchant?.trim() || doc.file_name;
  const showFileSubtitle = Boolean(extraction?.suggested_merchant?.trim());
  const displayDate = extraction?.suggested_date || doc.created_at;
  const displayAmount =
    extraction?.suggested_amount !== null && extraction?.suggested_amount !== undefined
      ? extraction.suggested_amount
      : linkedTransaction
        ? linkedTransaction.amount
        : null;
  const displayCurrency = itemizedSnapshot.currency || 'CAD';
  const itemCount = doc.document_type === 't4' ? 0 : itemizedSnapshot.lineItems.length;

  const iconTileClass = confirmed
    ? 'bg-[#EAF5EE] text-[#1E6B52] dark:bg-[#142F25] dark:text-[#7CD4B2]'
    : doc.status === 'Review Required'
      ? 'bg-[#FDF4E6] text-[#A06218] dark:bg-[#2B2214] dark:text-[#D9B66F]'
      : doc.status === 'Failed'
        ? 'bg-[#FDF1EE] text-[#B5413B] dark:bg-[#2B1714] dark:text-[#F4A28C]'
        : 'bg-[#F3EFE6] text-[#173D35] dark:bg-[#192F2A] dark:text-[#A5B9A5]';

  const activeStatus = isExtracting ? 'Processing' : doc.status;

  return (
    <article
      className={`rounded-2xl border bg-white transition-all dark:bg-[#132420] ${
        isExpanded
          ? 'border-[#173D35]/35 shadow-sm dark:border-[#D9B66F]/40'
          : 'border-[#E5E1D8] shadow-xs hover:border-[#D4CFC3] dark:border-[#223A34] dark:hover:border-[#2E4F46]'
      }`}
    >
      {/* Compact Document Card Header */}
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        {/* Left: Icon, Merchant/Filename, Metadata */}
        <div className="flex min-w-0 flex-1 items-start gap-3.5">
          {activeStatus === 'Processing' ? (
            <ScanningDocIcon />
          ) : (
            <div
              className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${iconTileClass}`}
            >
              {confirmed ? <ShieldCheck className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
            </div>
          )}

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <h3 className="truncate font-display text-sm font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
                {primaryTitle}
              </h3>
              <StatusLabel
                status={activeStatus}
                label={t(`documentsPage.status.${activeStatus}`)}
              />
            </div>

            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#56615C] dark:text-[#A5B9A5]">
              <span className="inline-flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5 text-[#7B8681]" />
                {isSavedInvoice && invoiceSnapshot.issueDate
                  ? t('documentsPage.card.issuedOn', {
                      date: formatDate(invoiceSnapshot.issueDate),
                    })
                  : formatDate(displayDate)}
              </span>
              <span>·</span>
              <span className={isSavedInvoice || isBankStatement ? 'font-medium text-[#173D35] dark:text-[#D9B66F]' : ''}>
                {isBankStatement
                  ? t('documentsPage.docTypes.statement')
                  : t(`documentsPage.docTypes.${doc.document_type}`)}
              </span>
            </div>
          </div>
        </div>

        {/* Right: Total Amount, Primary Actions, View/Hide Details, Three-dot Menu */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-[#F2EFE8] pt-3 sm:justify-end sm:border-t-0 sm:pt-0 dark:border-[#1B312B]">
          <div className="text-left sm:mr-2 sm:text-right">
            <p className="text-[10px] font-medium uppercase tracking-wider text-[#7B8681] dark:text-[#89A096]">
              {isBankStatement
                ? t('documentsPage.card.closingBalance')
                : isSavedInvoice && invoiceSnapshot.paymentStatus !== 'paid'
                  ? t('documentsPage.card.amountDue')
                  : t('documentsPage.card.total')}
            </p>
            <p className="tabular-nums text-sm font-semibold text-[#173D35] dark:text-[#F4F2EC]">
              {isBankStatement
                ? statementSnapshot.metadata.closing_balance !== null
                  ? formatDocMoney(
                      statementSnapshot.metadata.closing_balance,
                      statementSnapshot.metadata.currency,
                      i18n.language,
                    )
                  : '—'
                : displayAmount !== null
                  ? formatDocMoney(
                      isSavedInvoice &&
                        invoiceSnapshot.paymentStatus === 'partially_paid' &&
                        invoiceSnapshot.balanceDue !== null
                        ? invoiceSnapshot.balanceDue
                        : displayAmount,
                      displayCurrency,
                      i18n.language,
                    )
                  : '—'}
            </p>
          </div>

          <div className="flex items-center gap-1.5">
            {(doc.status === 'Uploaded' || doc.status === 'Failed') && (
              <button
                type="button"
                disabled={isExtracting}
                onClick={() => void onRunExtraction(doc)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#173D35] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#1F5146] disabled:opacity-50 dark:bg-[#2A6B5C] dark:hover:bg-[#34806E] whitespace-nowrap"
              >
                {isExtracting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Cpu className="h-3.5 w-3.5" />
                )}
                {isExtracting
                  ? t('documentsPage.card.extracting')
                  : t('documentsPage.card.extract')}
              </button>
            )}

            {canRecordInvoicePayment && (
              <button
                type="button"
                onClick={() => onOpenRecordPayment(doc)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#173D35] px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-[#1F5146] dark:bg-[#2A6B5C] dark:hover:bg-[#34806E] whitespace-nowrap"
              >
                <CreditCard className="h-3.5 w-3.5" />
                {t('documentsPage.card.recordPayment')}
              </button>
            )}

            <button
              type="button"
              onClick={onToggleExpand}
              aria-expanded={isExpanded}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD8CE] bg-[#FAF8F4] px-3 py-1.5 text-xs font-medium text-[#173D35] transition-colors hover:bg-[#EFECE3] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-[#F4F2EC] dark:hover:bg-[#1B332D] whitespace-nowrap"
            >
              {isExpanded ? (
                <>
                  {t('documentsPage.card.hideDetails')}
                  <ChevronUp className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  {t('documentsPage.card.viewDetails')}
                  <ChevronDown className="h-3.5 w-3.5" />
                </>
              )}
            </button>

            {/* Three-dot Menu */}
            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={onToggleMenu}
                aria-label={t('documentsPage.card.moreActions', { file: doc.file_name })}
                aria-haspopup="menu"
                aria-expanded={isMenuOpen}
                className="rounded-xl border border-[#E5E1D8] p-1.5 text-[#56615C] transition-colors hover:bg-[#F7F5EF] hover:text-[#173D35] dark:border-[#29443C] dark:text-[#A5B9A5] dark:hover:bg-[#1B332D] dark:hover:text-white"
              >
                <MoreVertical className="h-4 w-4" />
              </button>

              {isMenuOpen && (
                <>
                  <div
                    role="menu"
                    className="absolute right-0 z-30 mt-1.5 w-60 rounded-2xl border border-[#E5E1D8] bg-white p-1.5 shadow-lg dark:border-[#26413A] dark:bg-[#132420]"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onCloseMenu();
                        onViewOriginal(doc);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#1E2421] transition-colors hover:bg-[#F7F5EF] dark:text-[#F4F2EC] dark:hover:bg-[#1A312B]"
                    >
                      <Eye className="h-3.5 w-3.5 text-[#173D35] dark:text-[#D9B66F]" />
                      {t('documentsPage.card.menu.viewOriginal')}
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        onCloseMenu();
                        onDownload(doc);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#1E2421] transition-colors hover:bg-[#F7F5EF] dark:text-[#F4F2EC] dark:hover:bg-[#1A312B]"
                    >
                      <Download className="h-3.5 w-3.5 text-[#173D35] dark:text-[#D9B66F]" />
                      {t('documentsPage.card.menu.download')}
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      disabled={!linkedTransaction}
                      onClick={() => {
                        onCloseMenu();
                        if (linkedTransaction) onViewLinkedTransaction(linkedTransaction);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#1E2421] transition-colors hover:bg-[#F7F5EF] disabled:cursor-not-allowed disabled:opacity-45 dark:text-[#F4F2EC] dark:hover:bg-[#1A312B]"
                    >
                      <Receipt className="h-3.5 w-3.5 text-[#173D35] dark:text-[#D9B66F]" />
                      <span className="truncate">
                        {linkedTransaction
                          ? t('documentsPage.card.menu.viewLinkedTx')
                          : t('documentsPage.card.menu.noLinkedTx')}
                      </span>
                    </button>

                    {canEditConfirmedDetails && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onCloseMenu();
                          onOpenEditDetails(doc);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#1E2421] transition-colors hover:bg-[#F7F5EF] dark:text-[#F4F2EC] dark:hover:bg-[#1A312B]"
                      >
                        <Pencil className="h-3.5 w-3.5 text-[#173D35] dark:text-[#D9B66F]" />
                        {t('documentsPage.card.menu.editDetails')}
                      </button>
                    )}

                    {canRecordInvoicePayment && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onCloseMenu();
                          onOpenRecordPayment(doc);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#173D35] transition-colors hover:bg-[#F7F5EF] dark:text-[#7CD4B2] dark:hover:bg-[#1A312B]"
                      >
                        <CreditCard className="h-3.5 w-3.5" />
                        {t('documentsPage.card.menu.recordInvoicePayment')}
                      </button>
                    )}

                    {canReconcileAsInvoice && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          onCloseMenu();
                          onOpenReconcileInvoice(doc);
                        }}
                        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#A06218] transition-colors hover:bg-[#FDF4E6] dark:text-[#D9B66F] dark:hover:bg-[#2B2214]"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        {t('documentsPage.card.menu.reconcileAsUnpaid')}
                      </button>
                    )}

                    <div className="my-1 border-t border-[#EFECE3] dark:border-[#1E352F]" />

                    <button
                      type="button"
                      role="menuitem"
                      disabled={!canDeleteDocument}
                      title={
                        isProfessionallyVerified
                          ? t('documentsPage.card.menu.verifiedLockTooltip')
                          : doc.status === 'Processing'
                            ? t('documentsPage.card.menu.processingLockTooltip')
                            : undefined
                      }
                      onClick={() => {
                        onCloseMenu();
                        onRequestDelete(doc);
                      }}
                      className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-[#B5413B] transition-colors hover:bg-[#FDF3F0] disabled:cursor-not-allowed disabled:opacity-45 dark:text-[#F4A28C] dark:hover:bg-[#2A1714]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {isProfessionallyVerified
                        ? t('documentsPage.card.menu.verifiedByCpaLocked')
                        : doc.status === 'Processing'
                          ? t('documentsPage.card.menu.processing')
                          : t('documentsPage.card.menu.deleteDocument')}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {activeStatus === 'Processing' && <ExtractionProgress />}

      {/* Collapsible Expanded Details Section */}
      {isExpanded && (
        <div className="border-t border-[#EFECE3] bg-[#FAF8F4]/45 p-5 dark:border-[#1E352F] dark:bg-[#0F1E1A]/45">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[#EFECE3] pb-3 text-xs text-[#56615C] dark:border-[#1E352F] dark:text-[#A5B9A5]">
              <span>
                {t('documentsPage.card.meta.fileName')}{' '}
                <strong className="font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                  {doc.file_name}
                </strong>
              </span>
              <span>
                {t('documentsPage.card.meta.fileSize')}{' '}
                <strong className="tabular-nums">{formatFileSize(doc.file_size_bytes)}</strong>
              </span>
              {itemCount > 0 && (
                <span>
                  {t('documentsPage.card.meta.items')}{' '}
                  <strong className="tabular-nums">{itemCount}</strong>
                </span>
              )}
              {linkedTransactions.length > 0 && (
                <span>
                  {t('documentsPage.card.meta.linkedTransactions')}{' '}
                  <button
                    type="button"
                    onClick={() =>
                      onNavigateToTransactions
                        ? onNavigateToTransactions()
                        : onViewLinkedTransaction(linkedTransactions[0])
                    }
                    className="font-medium text-[#173D35] hover:underline dark:text-[#D9B66F]"
                  >
                    {t('documentsPage.card.meta.linkedCount', {
                      count: linkedTransactions.length,
                    })}
                  </button>
                </span>
              )}
            </div>

            {/* Storage path & optional notes metadata */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B7671] dark:text-[#9AA9A2]">
              <span>
                {t('documentsPage.card.meta.privatePath')}{' '}
                <code className="tabular-nums">{doc.storage_path}</code>
              </span>
              {doc.notes && (
                <span className="italic text-[#46524D] dark:text-[#B3C1BA]">
                  {t('documentsPage.card.meta.note')} {doc.notes}
                </span>
              )}
            </div>

            {doc.demo_preview_text && (
              <div>
                <p className="text-xs font-medium text-[#56615C] dark:text-[#A5B9A5]">
                  {t('documentsPage.card.meta.samplePreviewHeading')}
                </p>
                <pre className="mt-1.5 overflow-x-auto whitespace-pre-wrap rounded-2xl border border-[#E5E1D8] bg-white p-3.5 tabular-nums text-xs leading-relaxed text-[#1E2421] dark:border-[#223A34] dark:bg-[#0D1916] dark:text-[#E5ECE8]">
                  {doc.demo_preview_text}
                </pre>
              </div>
            )}

            {/* Case 1: Uploaded or Failed — prompt to run AI extraction */}
            {doc.status === 'Uploaded' || doc.status === 'Failed' ? (
              <div className="rounded-2xl border border-dashed border-[#D8D3C8] bg-white p-6 text-center dark:border-[#264039] dark:bg-[#132420]">
                <p className="font-display text-sm font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                  {doc.status === 'Failed'
                    ? t('documentsPage.review.failedTitle')
                    : t('documentsPage.review.notExtractedTitle')}
                </p>
                <p className="mt-1 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                  {doc.status === 'Failed'
                    ? t('documentsPage.review.failedDesc')
                    : t('documentsPage.review.notExtractedDesc')}
                </p>
                <button
                  type="button"
                  disabled={isExtracting}
                  onClick={() => void onRunExtraction(doc)}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl bg-[#173D35] px-4 py-2 text-xs font-medium text-white hover:bg-[#1F5146] disabled:opacity-60 dark:bg-[#2A6B5C] dark:hover:bg-[#34806E]"
                >
                  {isExtracting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Cpu className="h-4 w-4" />
                  )}
                  {isExtracting
                    ? t('documentsPage.review.buttons.extracting')
                    : t('documentsPage.review.buttons.runExtraction')}
                </button>
              </div>
            ) : isBankStatement ? (
              /* Bank Statement Workflow: Summary Balances + Individual Transaction Review Table */
              <BankStatementReviewPanel
                mode={mode}
                doc={doc}
                extraction={extraction}
                existingTransactions={allTransactions}
                linkedTransactions={linkedTransactions}
                statementImports={statementImports}
                bankStatementImportReady={bankStatementImportReady}
                isExtracting={isExtracting}
                onRunExtraction={onRunExtraction}
                onImportTransactions={onImportBankStatementTransactions}
                onViewLinkedTransaction={onViewLinkedTransaction}
                onNavigateToTransactions={onNavigateToTransactions}
                onCollapse={onCollapse}
              />
            ) : confirmed ? (
              /* Case 2: Confirmed or Client Confirmed — Strict Read-Only Saved View */
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#CBE0CE] bg-[#EFF7F0] px-4 py-3 text-xs text-[#1B513D] dark:border-[#244E3D] dark:bg-[#122B22] dark:text-[#9FD6B9]">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p className="font-semibold">
                        {doc.status === 'Confirmed'
                          ? t('documentsPage.review.cpaVerifiedBannerTitle')
                          : isSavedInvoice
                            ? invoiceSnapshot.paymentStatus === 'paid'
                              ? t('documentsPage.review.confirmedInvoicePaidTitle')
                              : t('documentsPage.review.confirmedInvoiceUnpaidTitle')
                            : t('documentsPage.review.confirmedCompleteTitle')}
                      </p>
                      <p className="mt-0.5 text-[11px] opacity-90">
                        {doc.status === 'Confirmed'
                          ? t('documentsPage.review.confirmedCpaReadOnlyDesc')
                          : isSavedInvoice && invoiceSnapshot.paymentStatus !== 'paid'
                            ? t('documentsPage.review.confirmedUnpaidDesc')
                            : t('documentsPage.review.confirmedReceiptDesc')}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canRecordInvoicePayment && (
                      <button
                        type="button"
                        onClick={() => onOpenRecordPayment(doc)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#173D35] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#1F5146] dark:bg-[#2A6B5C] dark:hover:bg-[#34806E]"
                      >
                        <CreditCard className="h-3.5 w-3.5" />
                        {t('documentsPage.review.buttons.recordPayment')}
                      </button>
                    )}
                    {linkedTransaction && (
                      <button
                        type="button"
                        onClick={() => onViewLinkedTransaction(linkedTransaction)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#1E6B52]/30 bg-white px-2.5 py-1 text-xs font-semibold text-[#173D35] hover:bg-[#F7F5EF] dark:border-[#7CD4B2]/30 dark:bg-[#132420] dark:text-[#9FD6B9]"
                      >
                        {t('documentsPage.review.buttons.viewLinkedTx')}
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {canEditConfirmedDetails && (
                      <button
                        type="button"
                        onClick={() => onOpenEditDetails(doc)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#1E6B52]/30 bg-white px-2.5 py-1 text-xs font-semibold text-[#173D35] hover:bg-[#F7F5EF] dark:border-[#7CD4B2]/30 dark:bg-[#132420] dark:text-[#9FD6B9]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        {t('documentsPage.review.buttons.editDetails')}
                      </button>
                    )}
                    {canReconcileAsInvoice && (
                      <button
                        type="button"
                        onClick={() => onOpenReconcileInvoice(doc)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#D9B66F]/50 bg-white px-2.5 py-1 text-xs font-semibold text-[#A06218] hover:bg-[#FDF4E6] dark:border-[#D9B66F]/40 dark:bg-[#132420] dark:text-[#D9B66F]"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        {t('documentsPage.review.buttons.reconcileUnpaid')}
                      </button>
                    )}
                  </div>
                </div>

                {extraction?.summary_note && (
                  <div className="rounded-2xl border border-[#D4E0D4] bg-white p-3.5 text-xs leading-relaxed text-[#1E2421] dark:border-[#25443A] dark:bg-[#132420] dark:text-[#DCE8E2]">
                    <span className="font-semibold text-[#173D35] dark:text-[#D9B66F]">
                      {t('documentsPage.review.savedReviewNote')}{' '}
                    </span>
                    {extraction.summary_note}
                  </div>
                )}

                {/* Read-Only Summary Grid */}
                <dl className="grid grid-cols-1 gap-3 rounded-2xl border border-[#E5E1D8] bg-white p-4 sm:grid-cols-2 lg:grid-cols-3 dark:border-[#223A34] dark:bg-[#132420]">
                  <div>
                    <dt className="text-[11px] font-medium text-[#6B7671] dark:text-[#9AA9A2]">
                      {t('documentsPage.review.fields.documentType')}
                    </dt>
                    <dd className="mt-0.5 text-sm font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
                      {t(`documentsPage.docTypes.${doc.document_type}`)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-medium text-[#6B7671] dark:text-[#9AA9A2]">
                      {isSavedInvoice
                        ? t('documentsPage.review.fields.merchantIssuer')
                        : doc.document_type === 't4'
                          ? t('documentsPage.review.fields.employer')
                          : t('documentsPage.review.fields.merchant')}
                    </dt>
                    <dd className="mt-0.5 text-sm font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
                      {extraction?.suggested_merchant || '—'}
                    </dd>
                  </div>
                  {isSavedInvoice && (
                    <>
                      <div>
                        <dt className="text-[11px] font-medium text-[#6B7671] dark:text-[#9AA9A2]">
                          {t('documentsPage.review.fields.invoiceNumber')}
                        </dt>
                        <dd className="mt-0.5 tabular-nums text-sm text-[#1E2421] dark:text-[#F4F2EC]">
                          {invoiceSnapshot.invoiceNumber || '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] font-medium text-[#6B7671] dark:text-[#9AA9A2]">
                          {t('documentsPage.review.fields.customerName')}
                        </dt>
                        <dd className="mt-0.5 text-sm text-[#1E2421] dark:text-[#F4F2EC]">
                          {invoiceSnapshot.customerName || '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] font-medium text-[#6B7671] dark:text-[#9AA9A2]">
                          {t('documentsPage.review.fields.issueDate')}
                        </dt>
                        <dd className="mt-0.5 tabular-nums text-sm text-[#1E2421] dark:text-[#F4F2EC]">
                          {invoiceSnapshot.issueDate || extraction?.suggested_date
                            ? formatDate(invoiceSnapshot.issueDate || extraction?.suggested_date || '')
                            : '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] font-medium text-[#6B7671] dark:text-[#9AA9A2]">
                          {t('documentsPage.review.fields.dueDate')}
                        </dt>
                        <dd className="mt-0.5 tabular-nums text-sm text-[#1E2421] dark:text-[#F4F2EC]">
                          {invoiceSnapshot.dueDate ? formatDate(invoiceSnapshot.dueDate) : '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] font-medium text-[#6B7671] dark:text-[#9AA9A2]">
                          {t('documentsPage.review.fields.paymentStatus')}
                        </dt>
                        <dd className="mt-1">
                          <PaymentStatusLabel
                            status={invoiceSnapshot.paymentStatus}
                            label={t(`documentsPage.paymentStatus.${invoiceSnapshot.paymentStatus}`)}
                          />
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] font-medium text-[#6B7671] dark:text-[#9AA9A2]">
                          {t('documentsPage.review.fields.amountPaid')}
                        </dt>
                        <dd className="mt-0.5 tabular-nums text-sm text-[#1E2421] dark:text-[#F4F2EC]">
                          {invoiceSnapshot.amountPaid !== null
                            ? formatDocMoney(invoiceSnapshot.amountPaid, displayCurrency, i18n.language)
                            : '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] font-medium text-[#6B7671] dark:text-[#9AA9A2]">
                          {t('documentsPage.review.fields.balanceDue')}
                        </dt>
                        <dd className="mt-0.5 tabular-nums text-sm font-semibold text-[#173D35] dark:text-[#D9B66F]">
                          {invoiceSnapshot.balanceDue !== null
                            ? formatDocMoney(invoiceSnapshot.balanceDue, displayCurrency, i18n.language)
                            : '—'}
                        </dd>
                      </div>
                    </>
                  )}
                  {!isSavedInvoice && (
                    <div>
                      <dt className="text-[11px] font-medium text-[#6B7671] dark:text-[#9AA9A2]">
                        {t('documentsPage.review.fields.date')}
                      </dt>
                      <dd className="mt-0.5 tabular-nums text-sm text-[#1E2421] dark:text-[#F4F2EC]">
                        {extraction?.suggested_date ? formatDate(extraction.suggested_date) : '—'}
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt className="text-[11px] font-medium text-[#6B7671] dark:text-[#9AA9A2]">
                      {t('documentsPage.review.fields.totalWithCurrency', {
                        currency: displayCurrency,
                      })}
                    </dt>
                    <dd className="mt-0.5 tabular-nums text-sm font-bold text-[#173D35] dark:text-[#7CD4B2]">
                      {displayAmount !== null
                        ? formatDocMoney(displayAmount, displayCurrency, i18n.language)
                        : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-medium text-[#6B7671] dark:text-[#9AA9A2]">
                      {t('documentsPage.review.fields.transactionType')}
                    </dt>
                    <dd className="mt-0.5 text-sm text-[#1E2421] dark:text-[#F4F2EC]">
                      {extraction?.suggested_transaction_type
                        ? t(`documentsPage.review.fields.${extraction.suggested_transaction_type}`)
                        : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-medium text-[#6B7671] dark:text-[#9AA9A2]">
                      {t('documentsPage.review.fields.category')}
                    </dt>
                    <dd className="mt-0.5 text-sm text-[#1E2421] dark:text-[#F4F2EC]">
                      {extraction?.suggested_category
                        ? translateCategory(extraction.suggested_category, t)
                        : '—'}
                    </dd>
                  </div>
                  {doc.document_type === 't4' && (
                    <>
                      <div>
                        <dt className="text-[11px] font-medium text-[#6B7671] dark:text-[#9AA9A2]">
                          {t('documentsPage.review.fields.box14Income')}
                        </dt>
                        <dd className="mt-0.5 tabular-nums text-sm text-[#1E2421] dark:text-[#F4F2EC]">
                          {extraction?.suggested_income !== null &&
                          extraction?.suggested_income !== undefined
                            ? formatMoney(extraction.suggested_income)
                            : '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] font-medium text-[#6B7671] dark:text-[#9AA9A2]">
                          {t('documentsPage.review.fields.box22Tax')}
                        </dt>
                        <dd className="mt-0.5 tabular-nums text-sm text-[#1E2421] dark:text-[#F4F2EC]">
                          {extraction?.suggested_tax_deducted !== null &&
                          extraction?.suggested_tax_deducted !== undefined
                            ? formatMoney(extraction.suggested_tax_deducted)
                            : '—'}
                        </dd>
                      </div>
                    </>
                  )}
                </dl>

                {/* Read-Only Itemized Line Items, Tax Breakdown & Totals */}
                {doc.document_type !== 't4' && (
                  <ItemizedReceiptEditor
                    documentType={doc.document_type}
                    paymentStatus={isSavedInvoice ? invoiceSnapshot.paymentStatus : null}
                    lineItems={itemizedSnapshot.lineItems}
                    subtotal={
                      itemizedSnapshot.subtotal !== null ? String(itemizedSnapshot.subtotal) : ''
                    }
                    taxAmount={
                      itemizedSnapshot.taxAmount !== null ? String(itemizedSnapshot.taxAmount) : ''
                    }
                    taxBreakdown={itemizedSnapshot.taxBreakdown}
                    grandTotal={displayAmount !== null ? String(displayAmount) : ''}
                    currency={itemizedSnapshot.currency ?? ''}
                    readOnly
                    onLineItemsChange={() => {}}
                    onSubtotalChange={() => {}}
                    onTaxAmountChange={() => {}}
                    onTaxBreakdownChange={() => {}}
                    onGrandTotalChange={() => {}}
                    onCurrencyChange={() => {}}
                  />
                )}
              </div>
            ) : (
              /* Case 3: Review Required (or Processing) — Editable Extraction Form */
              <form onSubmit={handleConfirmSubmit} className="space-y-4">
                <div className="flex items-start gap-2.5 rounded-2xl border border-[#EAE6DD] bg-white p-3.5 text-xs leading-relaxed text-[#46524D] dark:border-[#223A34] dark:bg-[#132420] dark:text-[#B3C1BA]">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#173D35] dark:text-[#D9B66F]" />
                  <p>
                    {reviewDocType === 'invoice'
                      ? t('documentsPage.review.reviewGuidanceInvoice')
                      : t('documentsPage.review.reviewGuidanceDefault')}
                  </p>
                </div>

                {extraction?.summary_note && (
                  <div className="rounded-2xl border border-[#D4E0D4] bg-[#F2F6F2] p-3.5 text-xs leading-relaxed text-[#1E2421] dark:border-[#25443A] dark:bg-[#122621] dark:text-[#DCE8E2]">
                    <span className="font-semibold text-[#173D35] dark:text-[#D9B66F]">
                      {t('documentsPage.review.aiSummaryNote')}{' '}
                    </span>
                    {extraction.summary_note}
                  </div>
                )}

                {reviewError && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-xl border border-[#F0C7BF] bg-[#FDF3F0] p-3.5 text-xs text-[#98362B] dark:border-[#5C2D26] dark:bg-[#2A1714] dark:text-[#F4A28C]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p className="font-semibold">
                        {t('documentsPage.review.confirmationFailedHeading')}
                      </p>
                      <p className="mt-0.5 leading-relaxed">{reviewError}</p>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-4 rounded-2xl border border-[#E5E1D8] bg-white p-4 sm:grid-cols-2 dark:border-[#223A34] dark:bg-[#132420]">
                  <div>
                    <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                      {t('documentsPage.review.fields.documentType')}
                    </label>
                    <select
                      value={reviewDocType}
                      onChange={(e) => {
                        const nextDocType = e.target.value as DocumentType;
                        setReviewDocType(nextDocType);
                        if (nextDocType === 'invoice') {
                          setCreateLinkedTx(reviewPaymentStatus === 'paid');
                          if (reviewPaymentStatus !== 'paid') {
                            setReviewPaymentDate('');
                          }
                        } else {
                          setReviewPaymentDate('');
                          if (!confirmed) {
                            setCreateLinkedTx(true);
                          }
                        }
                      }}
                      className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                    >
                      <option value="receipt">{t('documentsPage.docTypes.receipt')}</option>
                      <option value="invoice">{t('documentsPage.docTypes.invoice')}</option>
                      <option value="t4">{t('documentsPage.docTypes.t4')}</option>
                      <option value="statement">{t('documentsPage.docTypes.statement')}</option>
                      <option value="other">{t('documentsPage.docTypes.other')}</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                      {t('documentsPage.review.fields.transactionType')}
                    </label>
                    <select
                      value={reviewType}
                      onChange={(e) => {
                        const next = e.target.value as TransactionType;
                        setReviewType(next);
                        const list: readonly string[] =
                          next === 'income'
                            ? INCOME_CATEGORIES
                            : [...EXPENSE_CATEGORIES, ...DEDUCTION_CREDIT_CATEGORIES];
                        if (!list.includes(reviewCategory)) setReviewCategory(list[0]);
                      }}
                      className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                    >
                      <option value="expense">{t('documentsPage.review.fields.expense')}</option>
                      <option value="income">{t('documentsPage.review.fields.income')}</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                      {reviewDocType === 'invoice'
                        ? t('documentsPage.review.fields.merchantIssuer')
                        : reviewDocType === 't4'
                          ? t('documentsPage.review.fields.employer')
                          : t('documentsPage.review.fields.merchant')}
                    </label>
                    <input
                      type="text"
                      required
                      value={reviewMerchant}
                      onChange={(e) => setReviewMerchant(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                      {reviewDocType === 'invoice'
                        ? t('documentsPage.review.fields.issueDate')
                        : t('documentsPage.review.fields.date')}
                    </label>
                    <input
                      type="date"
                      required
                      value={reviewDate}
                      onChange={(e) => setReviewDate(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                    />
                  </div>

                  {reviewDocType === 'invoice' && (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                          {t('documentsPage.review.fields.invoiceNumber')}
                        </label>
                        <input
                          type="text"
                          value={reviewInvoiceNumber}
                          onChange={(e) => setReviewInvoiceNumber(e.target.value)}
                          placeholder={t('documentsPage.review.fields.invoiceNumberPlaceholder')}
                          className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                          {t('documentsPage.review.fields.customerName')}
                        </label>
                        <input
                          type="text"
                          value={reviewCustomerName}
                          onChange={(e) => setReviewCustomerName(e.target.value)}
                          placeholder={t('documentsPage.review.fields.customerPlaceholder')}
                          className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                          {t('documentsPage.review.fields.dueDate')}
                        </label>
                        <input
                          type="date"
                          value={reviewDueDate}
                          onChange={(e) => setReviewDueDate(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                          {t('documentsPage.review.fields.paymentStatus')}
                        </label>
                        <select
                          value={reviewPaymentStatus}
                          onChange={(e) => {
                            const nextStatus = e.target.value as InvoicePaymentStatus;
                            setReviewPaymentStatus(nextStatus);
                            if (nextStatus === 'paid') {
                              setCreateLinkedTx(true);
                            } else {
                              setCreateLinkedTx(false);
                              setReviewPaymentDate('');
                            }
                          }}
                          className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                        >
                          <option value="unpaid">
                            {t('documentsPage.review.fields.unpaidOption')}
                          </option>
                          <option value="partially_paid">
                            {t('documentsPage.paymentStatus.partially_paid')}
                          </option>
                          <option value="paid">
                            {t('documentsPage.paymentStatus.paidInFull')}
                          </option>
                          <option value="unknown">
                            {t('documentsPage.review.fields.unknownVerifyLater')}
                          </option>
                        </select>
                      </div>

                      {reviewPaymentStatus === 'partially_paid' && (
                        <div>
                          <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                            {t('documentsPage.review.fields.amountPaidSoFar', {
                              currency: reviewCurrency || 'CAD',
                            })}
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            value={reviewAmountPaid}
                            onChange={(e) => setReviewAmountPaid(e.target.value)}
                            placeholder="0.00"
                            className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                          />
                        </div>
                      )}
                    </>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                      {t('documentsPage.review.fields.totalWithCurrency', {
                        currency: reviewCurrency || 'CAD',
                      })}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      required
                      value={reviewAmount}
                      onChange={(e) => setReviewAmount(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                    />
                  </div>

                  <div className={reviewDocType === 't4' || reviewDocType === 'invoice' ? '' : 'sm:col-span-2'}>
                    <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                      {t('documentsPage.review.fields.category')}
                    </label>
                    <select
                      value={reviewCategory}
                      onChange={(e) => setReviewCategory(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                    >
                      {reviewType === 'income' ? (
                        INCOME_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {translateCategory(c, t)}
                          </option>
                        ))
                      ) : (
                        <>
                          <optgroup label={t('documentsPage.review.fields.expensesGroup')}>
                            {EXPENSE_CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {translateCategory(c, t)}
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label={t('documentsPage.review.fields.deductionsGroup')}>
                            {DEDUCTION_CREDIT_CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {translateCategory(c, t)}
                              </option>
                            ))}
                          </optgroup>
                        </>
                      )}
                    </select>
                  </div>

                  {reviewDocType === 't4' && (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                          {t('documentsPage.review.fields.box14Income')}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={reviewIncome}
                          onChange={(e) => setReviewIncome(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                          {t('documentsPage.review.fields.box22Tax')}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          value={reviewTaxDeducted}
                          onChange={(e) => setReviewTaxDeducted(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                        />
                      </div>
                    </>
                  )}
                </div>

                {/* Editable Itemized Line Items, Tax Breakdown & Totals */}
                {reviewDocType !== 't4' && (
                  <ItemizedReceiptEditor
                    documentType={reviewDocType}
                    paymentStatus={reviewDocType === 'invoice' ? reviewPaymentStatus : null}
                    lineItems={reviewLineItems}
                    subtotal={reviewSubtotal}
                    taxAmount={reviewTaxAmount}
                    taxBreakdown={reviewTaxBreakdown}
                    grandTotal={reviewAmount}
                    currency={reviewCurrency}
                    readOnly={false}
                    onLineItemsChange={setReviewLineItems}
                    onSubtotalChange={setReviewSubtotal}
                    onTaxAmountChange={setReviewTaxAmount}
                    onTaxBreakdownChange={setReviewTaxBreakdown}
                    onGrandTotalChange={setReviewAmount}
                    onCurrencyChange={setReviewCurrency}
                  />
                )}

                {/* Transaction Creation vs. Unpaid Invoice Obligation Safeguard */}
                {linkedTransaction ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#CBE0CE] bg-[#EFF7F0] px-3.5 py-2.5 text-xs text-[#1B513D] dark:border-[#244E3D] dark:bg-[#122B22] dark:text-[#9FD6B9]">
                    <span className="inline-flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      {linkedTransaction.status === 'verified'
                        ? t('documentsPage.review.linkedTxVerifiedNotice', {
                            amount: formatMoney(linkedTransaction.amount),
                          })
                        : reviewDocType === 'invoice' && reviewPaymentStatus !== 'paid'
                          ? t('documentsPage.review.linkedTxUnpaidNotice', {
                              amount: formatMoney(linkedTransaction.amount),
                            })
                          : t('documentsPage.review.linkedTxUpdateNotice', {
                              amount: formatMoney(linkedTransaction.amount),
                            })}
                    </span>
                    <button
                      type="button"
                      onClick={() => onViewLinkedTransaction(linkedTransaction)}
                      className="font-semibold underline underline-offset-2"
                    >
                      {t('documentsPage.review.inspect')}
                    </button>
                  </div>
                ) : reviewDocType === 'invoice' && reviewPaymentStatus !== 'paid' ? (
                  <div className="flex items-start gap-2.5 rounded-xl border border-[#E6D7B7] bg-[#FDF7EC] px-3.5 py-2.5 text-xs text-[#7F4D12] dark:border-[#4C3B1F] dark:bg-[#241D11] dark:text-[#E5C989]">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p className="font-semibold">
                        {t('documentsPage.review.obligationOnlyTitle')}
                      </p>
                      <p className="mt-0.5 leading-relaxed opacity-95">
                        {t('documentsPage.review.obligationOnlyDesc', {
                          status: t(`documentsPage.paymentStatus.${reviewPaymentStatus}`),
                        })}
                      </p>
                    </div>
                  </div>
                ) : reviewDocType === 'invoice' && reviewPaymentStatus === 'paid' ? (
                  <div className="space-y-3 rounded-xl border border-[#E5E1D8] bg-[#FAF8F4]/70 p-3.5 dark:border-[#223A34] dark:bg-[#0E1C18]/60">
                    <label className="flex items-start gap-2.5 text-xs leading-relaxed text-[#3C4641] dark:text-[#C5D2CB]">
                      <input
                        type="checkbox"
                        checked={createLinkedTx}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setCreateLinkedTx(checked);
                          if (!checked) {
                            setReviewPaymentDate('');
                          }
                        }}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded border-[#DDD8CE] accent-[#173D35]"
                      />
                      <span>
                        {t('documentsPage.review.paidInvoiceTxCheckbox', {
                          amount: reviewAmount ? formatMoney(Number(reviewAmount)) : formatMoney(0),
                        })}
                      </span>
                    </label>

                    {createLinkedTx ? (
                      <div className="border-t border-[#E5E1D8] pt-3 dark:border-[#223A34]">
                        <label
                          htmlFor={`actual-payment-date-${doc.id}`}
                          className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]"
                        >
                          {t('documentsPage.review.fields.actualPaymentDate')}{' '}
                          <span className="text-[#B5413B] dark:text-[#F4A28C]">*</span>
                        </label>
                        <input
                          id={`actual-payment-date-${doc.id}`}
                          type="date"
                          required
                          value={reviewPaymentDate}
                          onChange={(e) => setReviewPaymentDate(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] sm:max-w-xs dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                        />
                        <p className="mt-1 text-[11px] leading-relaxed text-[#56615C] dark:text-[#A5B9A5]">
                          {t('documentsPage.review.fields.paymentDateHint')}
                        </p>
                      </div>
                    ) : (
                      <div className="flex items-start gap-2 rounded-lg border border-[#E6D7B7] bg-[#FDF7EC] px-3 py-2 text-[11px] leading-relaxed text-[#7F4D12] dark:border-[#4C3B1F] dark:bg-[#241D11] dark:text-[#E5C989]">
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{t('documentsPage.review.paidInvoiceCheckboxUncheckedWarn')}</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <label className="flex items-start gap-2.5 text-xs leading-relaxed text-[#3C4641] dark:text-[#C5D2CB]">
                    <input
                      type="checkbox"
                      checked={createLinkedTx}
                      onChange={(e) => setCreateLinkedTx(e.target.checked)}
                      className="mt-0.5 h-4 w-4 shrink-0 rounded border-[#DDD8CE] accent-[#173D35]"
                    />
                    <span>
                      {t('documentsPage.review.receiptTxCheckbox', {
                        amount: reviewAmount ? formatMoney(Number(reviewAmount)) : formatMoney(0),
                      })}
                    </span>
                  </label>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E1D8] pt-4 dark:border-[#1E352F]">
                  <button
                    type="button"
                    disabled={isExtracting || confirming}
                    onClick={() => void onRunExtraction(doc)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#56615C] hover:text-[#173D35] disabled:opacity-50 dark:text-[#A5B9A5] dark:hover:text-white"
                  >
                    <Cpu className="h-3.5 w-3.5" />
                    {t('documentsPage.review.buttons.reRunExtraction')}
                  </button>

                  <button
                    type="submit"
                    disabled={confirming || isExtracting || paidInvoiceRequirementsMissing}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#173D35] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1F5146] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-[#2A6B5C] dark:hover:bg-[#34806E]"
                  >
                    {confirming ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    {confirming
                      ? t('documentsPage.review.buttons.confirming')
                      : t('documentsPage.review.buttons.confirmSave')}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </article>
  );
}

export function DocumentsView({
  mode,
  documents,
  extractions,
  transactions,
  statementImports,
  bankStatementImportReady,
  onUploadDocument,
  onRunExtraction,
  onImportBankStatementTransactions,
  onConfirmExtraction,
  onRecordInvoicePayment,
  onReconcileInvoice,
  onUpdateConfirmedDocument,
  onDeleteDocument,
  onNavigateToTransactions,
}: DocumentsViewProps) {
  const { t } = useTranslation();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [docType, setDocType] = useState<DocumentType>('receipt');
  const [autoDetectedTypeHint, setAutoDetectedTypeHint] = useState<'invoice' | 'statement' | null>(null);
  const [notes, setNotes] = useState('');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const [filter, setFilter] = useState<DocFilter>('all');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [openMenuDocId, setOpenMenuDocId] = useState<string | null>(null);
  const [extractingId, setExtractingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FinancialDocument | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Original document preview modal state
  const [previewDoc, setPreviewDoc] = useState<FinancialDocument | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);

  // Linked transaction modal state
  const [linkedTxModal, setLinkedTxModal] = useState<Transaction | null>(null);

  // Explicit Record Invoice Payment modal state
  const [paymentModalDoc, setPaymentModalDoc] = useState<FinancialDocument | null>(null);
  const [paymentDate, setPaymentDate] = useState('');
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentStatusChoice, setPaymentStatusChoice] = useState<'paid' | 'partially_paid'>('paid');
  const [paymentNote, setPaymentNote] = useState('');
  const [paymentSubmitting, setPaymentSubmitting] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  // Safe opt-in Reconcile Confirmed Invoice modal state
  const [reconcileModalDoc, setReconcileModalDoc] = useState<FinancialDocument | null>(null);
  const [reconcileInvoiceNumber, setReconcileInvoiceNumber] = useState('');
  const [reconcileCustomerName, setReconcileCustomerName] = useState('');
  const [reconcileIssueDate, setReconcileIssueDate] = useState('');
  const [reconcileDueDate, setReconcileDueDate] = useState('');
  const [reconcilePaymentStatus, setReconcilePaymentStatus] = useState<'unpaid' | 'partially_paid' | 'unknown'>('unpaid');
  const [reconcileAmountPaid, setReconcileAmountPaid] = useState('0');
  const [reconcileTxAction, setReconcileTxAction] = useState<'unlink_keep' | 'remove_recorded_unpaid'>('unlink_keep');
  const [reconcileSubmitting, setReconcileSubmitting] = useState(false);
  const [reconcileError, setReconcileError] = useState<string | null>(null);

  // Controlled Delete Document modal state (with linked transaction options)
  const [deleteTxAction, setDeleteTxAction] = useState<'unlink_keep' | 'delete_linked_recorded'>('unlink_keep');
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Controlled Edit Details / Correct Record modal state (Client Confirmed only)
  const [editModalDoc, setEditModalDoc] = useState<FinancialDocument | null>(null);
  const [editDocType, setEditDocType] = useState<DocumentType>('receipt');
  const [editType, setEditType] = useState<TransactionType>('expense');
  const [editDate, setEditDate] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editMerchant, setEditMerchant] = useState('');
  const [editCategory, setEditCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [editIncome, setEditIncome] = useState('');
  const [editTaxDeducted, setEditTaxDeducted] = useState('');
  const [editLineItems, setEditLineItems] = useState<ExtractedLineItem[]>([]);
  const [editSubtotal, setEditSubtotal] = useState('');
  const [editTaxAmount, setEditTaxAmount] = useState('');
  const [editTaxBreakdown, setEditTaxBreakdown] = useState<TaxBreakdownItem[]>([]);
  const [editCurrency, setEditCurrency] = useState('CAD');
  const [editInvoiceNumber, setEditInvoiceNumber] = useState('');
  const [editCustomerName, setEditCustomerName] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editPaymentStatus, setEditPaymentStatus] = useState<InvoicePaymentStatus>('unknown');
  const [editAmountPaid, setEditAmountPaid] = useState('');
  const [editLinkedTxAction, setEditLinkedTxAction] = useState<
    'sync_update' | 'unlink_keep' | 'remove_recorded_unpaid'
  >('sync_update');
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Clean up object URLs when closing demo file preview
  useEffect(() => {
    return () => {
      if (previewUrl && previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  // Close menus/modals on Escape key
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenuDocId(null);
        setPreviewDoc(null);
        setLinkedTxModal(null);
        if (!paymentSubmitting) setPaymentModalDoc(null);
        if (!reconcileSubmitting) setReconcileModalDoc(null);
        if (!deleteSubmitting) setDeleteTarget(null);
        if (!editSubmitting) setEditModalDoc(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paymentSubmitting, reconcileSubmitting, deleteSubmitting, editSubmitting]);

  const extractionByDoc = useMemo(
    () => new Map(extractions.map((e) => [e.document_id, e])),
    [extractions],
  );

  const linkedTransactionsByDoc = useMemo(() => {
    const map = new Map<string, Transaction[]>();
    for (const tx of transactions) {
      if (tx.receipt_document_id) {
        const list = map.get(tx.receipt_document_id) ?? [];
        list.push(tx);
        map.set(tx.receipt_document_id, list);
      }
    }
    for (const ext of extractions) {
      if (ext.confirmed_transaction_id) {
        const match = transactions.find((t) => t.id === ext.confirmed_transaction_id);
        if (match) {
          const list = map.get(ext.document_id) ?? [];
          if (!list.some((t) => t.id === match.id)) {
            list.push(match);
            map.set(ext.document_id, list);
          }
        }
      }
    }
    return map;
  }, [transactions, extractions]);

  const transactionByDoc = useMemo(() => {
    const map = new Map<string, Transaction>();
    for (const [docId, list] of linkedTransactionsByDoc.entries()) {
      if (list.length > 0) {
        map.set(docId, list[0]);
      }
    }
    return map;
  }, [linkedTransactionsByDoc]);

  const counts = useMemo(() => {
    let review = 0;
    let confirmed = 0;
    let uploaded = 0;
    for (const d of documents) {
      if (isConfirmedStatus(d.status)) confirmed++;
      else if (d.status === 'Review Required') review++;
      else uploaded++;
    }
    return { all: documents.length, review, confirmed, uploaded };
  }, [documents]);

  const filteredDocuments = useMemo(() => {
    return documents.filter((d) => {
      if (filter === 'review') return d.status === 'Review Required';
      if (filter === 'confirmed') return isConfirmedStatus(d.status);
      if (filter === 'uploaded') {
        return d.status === 'Uploaded' || d.status === 'Processing' || d.status === 'Failed';
      }
      return true;
    });
  }, [documents, filter]);

  const toggleExpand = (docId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(docId)) next.delete(docId);
      else next.add(docId);
      return next;
    });
  };

  const collapseDoc = (docId: string) => {
    setExpandedIds((prev) => {
      if (!prev.has(docId)) return prev;
      const next = new Set(prev);
      next.delete(docId);
      return next;
    });
  };

  const expandDoc = (docId: string) => {
    setExpandedIds((prev) => {
      if (prev.has(docId)) return prev;
      const next = new Set(prev);
      next.add(docId);
      return next;
    });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setUploadError(null);
    setAutoDetectedTypeHint(null);
    const file = e.target.files?.[0];
    if (!file) {
      setSelectedFile(null);
      return;
    }
    if (!ALLOWED_MIME_TYPES.includes(file.type)) {
      setUploadError(t('documentsPage.upload.errors.unsupportedType'));
      setSelectedFile(null);
      return;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      setUploadError(t('documentsPage.upload.errors.fileTooLarge'));
      setSelectedFile(null);
      return;
    }
    setSelectedFile(file);
    // Auto-select Statement or Invoice when filename clearly indicates it (user can still override)
    if (isLikelyBankStatementFileName(file.name)) {
      setDocType('statement');
      setAutoDetectedTypeHint('statement');
    } else if (/\binvoice\b|^inv[_-\s]/i.test(file.name)) {
      setDocType('invoice');
      setAutoDetectedTypeHint('invoice');
    }
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError(null);
    if (!selectedFile) {
      setUploadError(t('documentsPage.upload.errors.selectFirst'));
      return;
    }

    setUploading(true);
    try {
      await onUploadDocument(selectedFile, docType, notes.trim());
      setSelectedFile(null);
      setAutoDetectedTypeHint(null);
      setNotes('');
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : t('documentsPage.upload.errors.uploadFailed'),
      );
    } finally {
      setUploading(false);
    }
  };

  const openRecordPaymentModal = (doc: FinancialDocument) => {
    const ext = extractionByDoc.get(doc.id) ?? null;
    const inv = extractInvoiceDetails(ext);
    const total = ext?.suggested_amount ?? 0;
    const remaining = inv.balanceDue !== null && inv.balanceDue > 0 ? inv.balanceDue : total;

    setPaymentModalDoc(doc);
    setPaymentDate(new Date().toISOString().slice(0, 10));
    setPaymentAmount(remaining > 0 ? remaining.toFixed(2) : '');
    setPaymentStatusChoice('paid');
    setPaymentNote('');
    setPaymentError(null);
  };

  const handleRecordPaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!paymentModalDoc) return;
    setPaymentError(null);

    if (!/^\d{4}-\d{2}-\d{2}$/.test(paymentDate)) {
      setPaymentError(t('documentsPage.modals.recordPayment.errors.dateRequired'));
      return;
    }
    const parsedAmt = Number(paymentAmount);
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
      setPaymentError(t('documentsPage.modals.recordPayment.errors.amountPositive'));
      return;
    }

    setPaymentSubmitting(true);
    try {
      await onRecordInvoicePayment({
        document: paymentModalDoc,
        paymentDate,
        paymentAmount: Math.round(parsedAmt * 100) / 100,
        paymentStatus: paymentStatusChoice,
        paymentNote: paymentNote.trim() || undefined,
      });
      setPaymentModalDoc(null);
    } catch (err) {
      setPaymentError(
        err instanceof Error
          ? err.message
          : t('documentsPage.modals.recordPayment.errors.failed'),
      );
    } finally {
      setPaymentSubmitting(false);
    }
  };

  const openReconcileModal = (doc: FinancialDocument) => {
    const ext = extractionByDoc.get(doc.id) ?? null;
    const inv = extractInvoiceDetails(ext);

    setReconcileModalDoc(doc);
    setReconcileInvoiceNumber(inv.invoiceNumber ?? '');
    setReconcileCustomerName(inv.customerName ?? '');
    setReconcileIssueDate(inv.issueDate ?? ext?.suggested_date ?? '');
    setReconcileDueDate(inv.dueDate ?? '');
    setReconcilePaymentStatus('unpaid');
    setReconcileAmountPaid('0');
    setReconcileTxAction('unlink_keep');
    setReconcileError(null);
  };

  const handleReconcileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reconcileModalDoc) return;
    setReconcileError(null);

    if (reconcileIssueDate.trim() !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(reconcileIssueDate.trim())) {
      setReconcileError(t('documentsPage.modals.reconcile.errors.issueDateInvalid'));
      return;
    }
    if (reconcileDueDate.trim() !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(reconcileDueDate.trim())) {
      setReconcileError(t('documentsPage.modals.reconcile.errors.dueDateInvalid'));
      return;
    }

    const parsedPaid =
      reconcilePaymentStatus === 'partially_paid'
        ? parseOptionalNonNegativeNumber(reconcileAmountPaid) ?? 0
        : 0;

    setReconcileSubmitting(true);
    try {
      await onReconcileInvoice({
        document: reconcileModalDoc,
        invoiceNumber: reconcileInvoiceNumber.trim() || null,
        customerName: reconcileCustomerName.trim() || null,
        issueDate: reconcileIssueDate.trim() || null,
        dueDate: reconcileDueDate.trim() || null,
        paymentStatus: reconcilePaymentStatus,
        amountPaid: parsedPaid,
        linkedTxAction:
          reconcilePaymentStatus === 'unpaid' ? reconcileTxAction : 'unlink_keep',
      });
      setReconcileModalDoc(null);
    } catch (err) {
      setReconcileError(
        err instanceof Error ? err.message : t('documentsPage.modals.reconcile.errors.failed'),
      );
    } finally {
      setReconcileSubmitting(false);
    }
  };

  const openDeleteModal = (doc: FinancialDocument) => {
    setDeleteTarget(doc);
    setDeleteTxAction('unlink_keep');
    setDeleteError(null);
  };

  const handleConfirmDeleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget) return;
    setDeleteError(null);
    setDeleteSubmitting(true);
    try {
      await onDeleteDocument(deleteTarget, deleteTxAction);
      setDeleteTarget(null);
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : t('documentsPage.modals.delete.errors.failed'),
      );
    } finally {
      setDeleteSubmitting(false);
    }
  };

  const openEditDetailsModal = (doc: FinancialDocument) => {
    const ext = extractionByDoc.get(doc.id) ?? null;
    const itemSnap = extractItemizedDetails(ext);
    const invSnap = extractInvoiceDetails(ext);
    const inferredType: TransactionType =
      ext?.suggested_transaction_type ?? (doc.document_type === 't4' ? 'income' : 'expense');
    const categories: readonly string[] =
      inferredType === 'income'
        ? INCOME_CATEGORIES
        : [...EXPENSE_CATEGORIES, ...DEDUCTION_CREDIT_CATEGORIES];
    const initialCategory =
      ext?.suggested_category && categories.includes(ext.suggested_category)
        ? ext.suggested_category
        : categories[0];

    setEditModalDoc(doc);
    setEditDocType(doc.document_type);
    setEditType(inferredType);
    setEditDate(
      doc.document_type === 'invoice'
        ? (invSnap.issueDate ?? ext?.suggested_date ?? new Date().toISOString().slice(0, 10))
        : (ext?.suggested_date ?? new Date().toISOString().slice(0, 10)),
    );
    setEditAmount(
      ext?.suggested_amount != null
        ? String(ext.suggested_amount)
        : ext?.suggested_income != null
          ? String(ext.suggested_income)
          : '',
    );
    setEditMerchant(ext?.suggested_merchant ?? '');
    setEditCategory(initialCategory);
    setEditIncome(ext?.suggested_income != null ? String(ext.suggested_income) : '');
    setEditTaxDeducted(
      ext?.suggested_tax_deducted != null ? String(ext.suggested_tax_deducted) : '',
    );
    setEditLineItems(itemSnap.lineItems);
    setEditSubtotal(itemSnap.subtotal != null ? String(itemSnap.subtotal) : '');
    setEditTaxAmount(itemSnap.taxAmount != null ? String(itemSnap.taxAmount) : '');
    setEditTaxBreakdown(itemSnap.taxBreakdown);
    setEditCurrency(itemSnap.currency ?? 'CAD');
    setEditInvoiceNumber(invSnap.invoiceNumber ?? '');
    setEditCustomerName(invSnap.customerName ?? '');
    setEditDueDate(invSnap.dueDate ?? '');
    setEditPaymentStatus(invSnap.paymentStatus);
    setEditAmountPaid(invSnap.amountPaid != null ? String(invSnap.amountPaid) : '');
    setEditLinkedTxAction('sync_update');
    setEditError(null);
  };

  const handleEditDetailsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editModalDoc) return;
    setEditError(null);

    const parsedAmount = Number(editAmount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setEditError(t('documentsPage.modals.editDetails.errors.amountPositive'));
      return;
    }
    if (!editMerchant.trim()) {
      setEditError(t('documentsPage.modals.editDetails.errors.merchantRequired'));
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(editDate)) {
      setEditError(t('documentsPage.modals.editDetails.errors.dateRequired'));
      return;
    }
    if (editDocType === 'invoice' && editDueDate.trim() !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(editDueDate.trim())) {
      setEditError(t('documentsPage.modals.editDetails.errors.dueDateInvalid'));
      return;
    }

    const parsedSubtotal = parseOptionalNonNegativeNumber(editSubtotal);
    const parsedTax = parseOptionalNonNegativeNumber(editTaxAmount);
    if (editSubtotal.trim() !== '' && parsedSubtotal === null) {
      setEditError(t('documentsPage.modals.editDetails.errors.subtotalInvalid'));
      return;
    }
    if (editTaxAmount.trim() !== '' && parsedTax === null) {
      setEditError(t('documentsPage.modals.editDetails.errors.taxInvalid'));
      return;
    }

    const cleanedItems: ExtractedLineItem[] = editLineItems
      .map((item, idx) => ({
        id: item.id || `item-${idx + 1}`,
        item_name: item.item_name.trim(),
        quantity: item.quantity,
        unit_price: item.unit_price,
        line_total: item.line_total,
      }))
      .filter(
        (item) =>
          item.item_name.length > 0 ||
          item.line_total !== null ||
          item.unit_price !== null ||
          item.quantity !== null,
      );

    const cleanedTaxBreakdown: TaxBreakdownItem[] = editTaxBreakdown
      .map((entry) => ({
        label: entry.label.trim() || t('documentsPage.itemized.placeholders.taxLabel'),
        rate_percent: entry.rate_percent,
        amount: entry.amount,
      }))
      .filter((entry) => entry.amount !== null && entry.amount >= 0);

    let computedPaid: number | null = null;
    let computedBalance: number | null = null;
    if (editDocType === 'invoice') {
      if (editPaymentStatus === 'paid') {
        computedPaid = parsedAmount;
        computedBalance = 0;
      } else if (editPaymentStatus === 'unpaid') {
        computedPaid = 0;
        computedBalance = parsedAmount;
      } else if (editPaymentStatus === 'partially_paid') {
        const parsedPaid = parseOptionalNonNegativeNumber(editAmountPaid);
        if (parsedPaid === null || parsedPaid <= 0 || parsedPaid >= parsedAmount) {
          setEditError(t('documentsPage.modals.editDetails.errors.partialPaidInvalid'));
          return;
        }
        computedPaid = parsedPaid;
        computedBalance = Math.max(Math.round((parsedAmount - parsedPaid) * 100) / 100, 0);
      } else {
        computedPaid = null;
        computedBalance = parsedAmount;
      }
    }

    const safeLinkedTxAction: 'sync_update' | 'unlink_keep' | 'remove_recorded_unpaid' =
      editLinkedTxAction === 'remove_recorded_unpaid' &&
      !(editDocType === 'invoice' && editPaymentStatus === 'unpaid')
        ? 'unlink_keep'
        : editLinkedTxAction;

    setEditSubmitting(true);
    try {
      await onUpdateConfirmedDocument({
        document: editModalDoc,
        documentType: editDocType,
        type: editType,
        date: editDate,
        amount: Math.round(parsedAmount * 100) / 100,
        merchant: editMerchant.trim(),
        category: editCategory,
        income: editIncome.trim() !== '' ? Number(editIncome) : null,
        taxDeducted: editTaxDeducted.trim() !== '' ? Number(editTaxDeducted) : null,
        subtotal: parsedSubtotal,
        taxAmount: parsedTax,
        taxBreakdown: cleanedTaxBreakdown,
        currency: editCurrency.trim().toUpperCase() || 'CAD',
        lineItems: cleanedItems,
        invoiceNumber: editDocType === 'invoice' ? editInvoiceNumber.trim() || null : null,
        customerName: editDocType === 'invoice' ? editCustomerName.trim() || null : null,
        issueDate: editDocType === 'invoice' ? editDate : null,
        dueDate: editDocType === 'invoice' ? editDueDate.trim() || null : null,
        paymentStatus: editDocType === 'invoice' ? editPaymentStatus : null,
        amountPaid: computedPaid,
        balanceDue: computedBalance,
        linkedTxAction: safeLinkedTxAction,
      });
      setEditModalDoc(null);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : t('documentsPage.modals.editDetails.errors.failed'),
      );
    } finally {
      setEditSubmitting(false);
    }
  };

  const handleTriggerExtraction = async (doc: FinancialDocument) => {
    setActionError(null);
    setExtractingId(doc.id);
    try {
      const ok = await onRunExtraction(doc);
      if (ok !== false) {
        expandDoc(doc.id);
      }
    } finally {
      setExtractingId(null);
    }
  };

  const handleViewOriginal = async (doc: FinancialDocument) => {
    setActionError(null);
    setPreviewDoc(doc);
    setPreviewError(null);
    if (previewUrl && previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrl);
    }
    setPreviewUrl(null);

    if (mode === 'live') {
      setPreviewLoading(true);
      try {
        const signed = await getSignedDocumentUrl(doc.storage_path);
        if (!signed) {
          setPreviewError(t('documentsPage.modals.preview.signedLinkError'));
        } else {
          setPreviewUrl(signed);
        }
      } catch (err) {
        setPreviewError(
          err instanceof Error ? err.message : t('documentsPage.modals.preview.loadError'),
        );
      } finally {
        setPreviewLoading(false);
      }
      return;
    }

    if (doc.demo_base64) {
      const blob = base64ToBlob(doc.demo_base64, doc.mime_type);
      setPreviewUrl(URL.createObjectURL(blob));
    }
  };

  const handleDownloadOriginal = async (doc: FinancialDocument) => {
    setActionError(null);
    try {
      if (mode === 'live') {
        const blob = await downloadLiveDocumentBlob(doc.storage_path);
        triggerBlobDownload(blob, doc.file_name);
        return;
      }

      if (doc.demo_base64) {
        const blob = base64ToBlob(doc.demo_base64, doc.mime_type);
        triggerBlobDownload(blob, doc.file_name);
        return;
      }

      if (doc.demo_preview_text) {
        const blob = new Blob([doc.demo_preview_text], { type: 'text/plain;charset=utf-8' });
        const baseName = doc.file_name.replace(/\.[^.]+$/, '');
        triggerBlobDownload(blob, `${baseName}_sample.txt`);
        return;
      }

      setActionError(t('documentsPage.modals.preview.demoSampleUnavailable'));
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : t('documentsPage.modals.preview.downloadError'),
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Contextual Penny Status Note */}
      {counts.review > 0 && (
        <PennyNote
          mood="thinking"
          tone="sage"
          title={t('documentsPage.pennyNote.title')}
          message={t('documentsPage.pennyNote.message', { count: counts.review })}
        />
      )}

      {/* Upload Form */}
      <form
        onSubmit={handleUploadSubmit}
        className="rounded-3xl border border-[#E5E1D8] bg-white p-5 shadow-xs dark:border-[#223A34] dark:bg-[#132420]"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end">
          <div className="flex-1">
            <label
              htmlFor="document-file-upload"
              className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]"
            >
              {t('documentsPage.upload.selectDocument')}
            </label>
            <input
              id="document-file-upload"
              ref={fileInputRef}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              onChange={handleFileChange}
              className="sr-only"
            />
            <div className="mt-1.5 flex w-full items-center gap-3 rounded-xl border border-[#DDD8CE] bg-white px-3 py-1.5 text-xs text-[#3C4641] focus-within:border-[#173D35] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-[#C5D2CB]">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="shrink-0 rounded-lg bg-[#F7F5EF] px-3 py-1.5 text-xs font-medium text-[#173D35] transition-colors hover:bg-[#EFECE3] dark:bg-[#1C332D] dark:text-[#F4F2EC] dark:hover:bg-[#244139]"
              >
                {t('documentsPage.upload.chooseFile')}
              </button>
              <span className="truncate text-xs text-[#56615C] dark:text-[#A5B9A5]">
                {selectedFile ? selectedFile.name : t('documentsPage.upload.noFileChosen')}
              </span>
            </div>
          </div>

          <div className="w-full lg:w-48">
            <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
              {t('documentsPage.upload.documentType')}
            </label>
            <select
              value={docType}
              onChange={(e) => {
                setDocType(e.target.value as DocumentType);
                setAutoDetectedTypeHint(null);
              }}
              className="mt-1.5 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-xs text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
            >
              <option value="receipt">{t('documentsPage.docTypes.receipt')}</option>
              <option value="invoice">{t('documentsPage.docTypes.invoice')}</option>
              <option value="t4">{t('documentsPage.docTypes.t4')}</option>
              <option value="statement">{t('documentsPage.docTypes.statement')}</option>
              <option value="other">{t('documentsPage.docTypes.other')}</option>
            </select>
          </div>

          <div className="flex-1">
            <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
              {t('documentsPage.upload.notesOptional')}
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder={t('documentsPage.upload.notesPlaceholder')}
              className="mt-1.5 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-xs text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
            />
          </div>

          <button
            type="submit"
            disabled={uploading || !selectedFile}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#173D35] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1F5146] disabled:opacity-50 dark:bg-[#2A6B5C] dark:hover:bg-[#34806E] whitespace-nowrap"
          >
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            {uploading
              ? t('documentsPage.upload.uploading')
              : t('documentsPage.upload.uploadDocument')}
          </button>
        </div>

        {autoDetectedTypeHint === 'invoice' && (
          <p className="mt-2.5 text-xs text-[#173D35] dark:text-[#7CD4B2]">
            {t('documentsPage.upload.autoDetectedInvoice')}
          </p>
        )}
        {autoDetectedTypeHint === 'statement' && (
          <p className="mt-2.5 text-xs text-[#173D35] dark:text-[#7CD4B2]">
            {t('documentsPage.upload.autoDetectedStatement')}
          </p>
        )}

        {uploadError && (
          <p className="mt-3 flex items-center gap-1.5 text-xs text-[#B5413B] dark:text-[#F4A28C]">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            {uploadError}
          </p>
        )}
      </form>

      {actionError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-2xl border border-[#F0C7BF] bg-[#FDF3F0] px-4 py-3 text-xs text-[#98362B] dark:border-[#5C2D26] dark:bg-[#2A1714] dark:text-[#F4A28C]"
        >
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {actionError}
          </span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label={t('documentsPage.upload.dismissErrorAria')}
            className="rounded-lg p-1 hover:bg-black/5 dark:hover:bg-white/10"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[#E5E1D8] bg-white p-1 dark:border-[#223A34] dark:bg-[#132420]">
          {(
            [
              { id: 'all', label: t('documentsPage.tabs.all', { count: counts.all }) },
              { id: 'review', label: t('documentsPage.tabs.review', { count: counts.review }) },
              {
                id: 'confirmed',
                label: t('documentsPage.tabs.confirmed', { count: counts.confirmed }),
              },
              {
                id: 'uploaded',
                label: t('documentsPage.tabs.uploaded', { count: counts.uploaded }),
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-[#173D35] text-white dark:bg-[#2A6B5C]'
                  : 'text-[#56615C] hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:text-[#F4F2EC]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {expandedIds.size > 0 && (
          <button
            type="button"
            onClick={() => setExpandedIds(new Set())}
            className="text-xs font-medium text-[#56615C] hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:text-white"
          >
            {t('documentsPage.tabs.collapseAllCount', { count: expandedIds.size })}
          </button>
        )}
      </div>

      {/* Collapsible Document Card Stack */}
      {filteredDocuments.length === 0 ? (
        <EmptyState
          pennyMood={filter === 'review' ? 'celebrating' : 'helpful'}
          title={
            documents.length === 0
              ? t('documentsPage.emptyState.vaultEmptyTitle')
              : t('documentsPage.emptyState.noneInFilter')
          }
          description={
            documents.length === 0
              ? t('documentsPage.emptyState.vaultEmptyDesc')
              : t('documentsPage.emptyState.switchTabsDesc')
          }
        />
      ) : (
        <div className="space-y-3">
          {filteredDocuments.map((doc) => {
            const ext = extractionByDoc.get(doc.id) ?? null;
            const linkedTxs = linkedTransactionsByDoc.get(doc.id) ?? [];
            const linkedTx = linkedTxs[0] ?? null;
            return (
              <DocumentCard
                key={doc.id}
                mode={mode}
                doc={doc}
                extraction={ext}
                allTransactions={transactions}
                statementImports={statementImports}
                bankStatementImportReady={bankStatementImportReady}
                linkedTransaction={linkedTx}
                linkedTransactions={linkedTxs}
                isExpanded={expandedIds.has(doc.id)}
                isExtracting={extractingId === doc.id || doc.status === 'Processing'}
                isMenuOpen={openMenuDocId === doc.id}
                onToggleExpand={() => toggleExpand(doc.id)}
                onCollapse={() => collapseDoc(doc.id)}
                onToggleMenu={() =>
                  setOpenMenuDocId((prev) => (prev === doc.id ? null : doc.id))
                }
                onCloseMenu={() => setOpenMenuDocId(null)}
                onRunExtraction={handleTriggerExtraction}
                onConfirmExtraction={onConfirmExtraction}
                onImportBankStatementTransactions={onImportBankStatementTransactions}
                onOpenRecordPayment={openRecordPaymentModal}
                onOpenReconcileInvoice={openReconcileModal}
                onOpenEditDetails={openEditDetailsModal}
                onViewOriginal={handleViewOriginal}
                onDownload={handleDownloadOriginal}
                onViewLinkedTransaction={(tx) => setLinkedTxModal(tx)}
                onNavigateToTransactions={onNavigateToTransactions}
                onRequestDelete={openDeleteModal}
              />
            );
          })}
        </div>
      )}

      {/* Original Document Preview Modal */}
      {previewDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D1916]/60 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="preview-modal-title"
          onClick={() => setPreviewDoc(null)}
        >
          <div
            className="flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-[#E5E1D8] bg-white shadow-xl dark:border-[#223A34] dark:bg-[#132420]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-[#EFECE3] px-5 py-4 dark:border-[#1E352F]">
              <div className="min-w-0">
                <h3
                  id="preview-modal-title"
                  className="truncate font-display text-sm font-semibold text-[#173D35] dark:text-[#F4F2EC]"
                >
                  {previewDoc.file_name}
                </h3>
                <p className="mt-0.5 text-xs text-[#6B7671] dark:text-[#9AA9A2]">
                  {t('documentsPage.modals.preview.meta', {
                    type: t(`documentsPage.docTypes.${previewDoc.document_type}`),
                    size: formatFileSize(previewDoc.file_size_bytes),
                  })}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDownloadOriginal(previewDoc)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD8CE] px-3 py-1.5 text-xs font-medium text-[#173D35] hover:bg-[#F7F5EF] dark:border-[#29443C] dark:text-[#F4F2EC] dark:hover:bg-[#1B332D]"
                >
                  <Download className="h-3.5 w-3.5" />
                  {t('documentsPage.modals.preview.downloadFile')}
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewDoc(null)}
                  aria-label={t('documentsPage.modals.closeAria')}
                  className="rounded-xl p-1.5 text-[#56615C] hover:bg-[#F7F5EF] dark:text-[#A5B9A5] dark:hover:bg-[#1B332D]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-5">
              {previewLoading ? (
                <div className="flex items-center justify-center py-16 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {t('documentsPage.modals.preview.loading')}
                </div>
              ) : previewError ? (
                <div className="rounded-2xl border border-[#F0C7BF] bg-[#FDF3F0] p-4 text-xs text-[#98362B] dark:border-[#5C2D26] dark:bg-[#2A1714] dark:text-[#F4A28C]">
                  {previewError}
                </div>
              ) : previewUrl ? (
                previewDoc.mime_type.startsWith('image/') ? (
                  <img
                    src={previewUrl}
                    alt={previewDoc.file_name}
                    className="mx-auto max-h-[65vh] rounded-xl border border-[#E5E1D8] object-contain dark:border-[#223A34]"
                  />
                ) : (
                  <iframe
                    src={previewUrl}
                    title={previewDoc.file_name}
                    className="h-[65vh] w-full rounded-xl border border-[#E5E1D8] dark:border-[#223A34]"
                  />
                )
              ) : previewDoc.demo_preview_text ? (
                <pre className="whitespace-pre-wrap rounded-2xl border border-[#E5E1D8] bg-[#FAF8F4] p-4 tabular-nums text-xs leading-relaxed text-[#1E2421] dark:border-[#223A34] dark:bg-[#0D1916] dark:text-[#E5ECE8]">
                  {previewDoc.demo_preview_text}
                </pre>
              ) : (
                <p className="py-12 text-center text-xs text-[#56615C] dark:text-[#A5B9A5]">
                  {t('documentsPage.modals.preview.demoUnavailableTitle')}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Linked Transaction Modal */}
      {linkedTxModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D1916]/60 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="linked-tx-modal-title"
          onClick={() => setLinkedTxModal(null)}
        >
          <div
            className="w-full max-w-md rounded-3xl border border-[#E5E1D8] bg-white p-6 shadow-xl dark:border-[#223A34] dark:bg-[#132420]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3
                  id="linked-tx-modal-title"
                  className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]"
                >
                  {t('documentsPage.modals.linkedTx.title')}
                </h3>
                <p className="mt-0.5 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                  {t('documentsPage.modals.linkedTx.subtitle')}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLinkedTxModal(null)}
                aria-label={t('documentsPage.modals.closeAria')}
                className="rounded-xl p-1 text-[#56615C] hover:bg-[#F7F5EF] dark:text-[#A5B9A5] dark:hover:bg-[#1B332D]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <dl className="mt-5 space-y-3 rounded-2xl border border-[#E5E1D8] bg-[#FAF8F4] p-4 text-xs dark:border-[#223A34] dark:bg-[#0E1C18]">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#6B7671] dark:text-[#9AA9A2]">
                  {t('documentsPage.modals.linkedTx.status')}
                </dt>
                <dd>
                  <StatusLabel
                    status={linkedTxModal.status}
                    label={t(`documentsPage.status.${linkedTxModal.status}`)}
                  />
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#6B7671] dark:text-[#9AA9A2]">
                  {t('documentsPage.modals.linkedTx.merchant')}
                </dt>
                <dd className="font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
                  {linkedTxModal.merchant}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#6B7671] dark:text-[#9AA9A2]">
                  {t('documentsPage.modals.linkedTx.amount')}
                </dt>
                <dd className="tabular-nums text-sm font-bold text-[#173D35] dark:text-[#7CD4B2]">
                  {formatMoney(linkedTxModal.amount)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#6B7671] dark:text-[#9AA9A2]">
                  {t('documentsPage.modals.linkedTx.date')}
                </dt>
                <dd className="tabular-nums text-[#1E2421] dark:text-[#F4F2EC]">
                  {formatDate(linkedTxModal.transaction_date)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#6B7671] dark:text-[#9AA9A2]">
                  {t('documentsPage.modals.linkedTx.category')}
                </dt>
                <dd className="text-[#1E2421] dark:text-[#F4F2EC]">
                  {translateCategory(linkedTxModal.category, t)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-[#6B7671] dark:text-[#9AA9A2]">
                  {t('documentsPage.modals.linkedTx.type')}
                </dt>
                <dd className="text-[#1E2421] dark:text-[#F4F2EC]">
                  {t(`documentsPage.review.fields.${linkedTxModal.type}`)}
                </dd>
              </div>
              {linkedTxModal.description && (
                <div className="border-t border-[#E5E1D8] pt-2.5 dark:border-[#1E352F]">
                  <dt className="text-[#6B7671] dark:text-[#9AA9A2]">
                    {t('documentsPage.modals.linkedTx.description')}
                  </dt>
                  <dd className="mt-1 text-[#3C4641] dark:text-[#C5D2CB]">
                    {linkedTxModal.description}
                  </dd>
                </div>
              )}
            </dl>

            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setLinkedTxModal(null)}
                className="rounded-xl border border-[#DDD8CE] px-3.5 py-2 text-xs font-medium text-[#323C37] hover:bg-[#F7F5EF] dark:border-[#29443C] dark:text-[#E5ECE8] dark:hover:bg-[#1A312B]"
              >
                {t('documentsPage.modals.linkedTx.close')}
              </button>
              {onNavigateToTransactions && (
                <button
                  type="button"
                  onClick={() => {
                    setLinkedTxModal(null);
                    onNavigateToTransactions();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#173D35] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1F5146] dark:bg-[#2A6B5C] dark:hover:bg-[#34806E]"
                >
                  {t('documentsPage.modals.linkedTx.openTransactions')}
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Explicit Record Invoice Payment Modal */}
      {paymentModalDoc && (() => {
        const ext = extractionByDoc.get(paymentModalDoc.id) ?? null;
        const inv = extractInvoiceDetails(ext);
        const total = ext?.suggested_amount ?? 0;
        const existingTx = transactionByDoc.get(paymentModalDoc.id) ?? null;
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D1916]/60 p-4 backdrop-blur-[2px]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="record-payment-modal-title"
            onClick={() => !paymentSubmitting && setPaymentModalDoc(null)}
          >
            <form
              onSubmit={handleRecordPaymentSubmit}
              className="w-full max-w-md rounded-3xl border border-[#E5E1D8] bg-white p-6 shadow-xl dark:border-[#223A34] dark:bg-[#132420]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3
                    id="record-payment-modal-title"
                    className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]"
                  >
                    {t('documentsPage.modals.recordPayment.title')}
                  </h3>
                  <p className="mt-0.5 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                    {ext?.suggested_merchant || paymentModalDoc.file_name}
                    {inv.invoiceNumber
                      ? ` · ${t('documentsPage.card.invoiceNumber', { number: inv.invoiceNumber })}`
                      : ''}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={paymentSubmitting}
                  onClick={() => setPaymentModalDoc(null)}
                  aria-label={t('documentsPage.modals.closeAria')}
                  className="rounded-xl p-1 text-[#56615C] hover:bg-[#F7F5EF] dark:text-[#A5B9A5] dark:hover:bg-[#1B332D]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 rounded-2xl border border-[#E5E1D8] bg-[#FAF8F4] px-4 py-3 text-xs dark:border-[#223A34] dark:bg-[#0E1C18]">
                <div className="flex items-center justify-between">
                  <span className="text-[#6B7671] dark:text-[#9AA9A2]">
                    {t('documentsPage.modals.recordPayment.invoiceTotal')}
                  </span>
                  <span className="tabular-nums font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                    {formatMoney(total)}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between">
                  <span className="text-[#6B7671] dark:text-[#9AA9A2]">
                    {t('documentsPage.modals.recordPayment.currentStatus')}
                  </span>
                  <PaymentStatusLabel
                    status={inv.paymentStatus}
                    label={t(`documentsPage.paymentStatus.${inv.paymentStatus}`)}
                  />
                </div>
              </div>

              {paymentError && (
                <div
                  role="alert"
                  className="mt-3 flex items-start gap-2 rounded-xl border border-[#F0C7BF] bg-[#FDF3F0] p-3 text-xs text-[#98362B] dark:border-[#5C2D26] dark:bg-[#2A1714] dark:text-[#F4A28C]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{paymentError}</span>
                </div>
              )}

              <div className="mt-4 space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                    {t('documentsPage.review.fields.paymentStatus')}
                  </label>
                  <select
                    value={paymentStatusChoice}
                    onChange={(e) => {
                      const next = e.target.value as 'paid' | 'partially_paid';
                      setPaymentStatusChoice(next);
                      if (next === 'paid' && total > 0) {
                        setPaymentAmount(total.toFixed(2));
                      }
                    }}
                    className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                  >
                    <option value="paid">{t('documentsPage.paymentStatus.paidInFull')}</option>
                    <option value="partially_paid">
                      {t('documentsPage.paymentStatus.partially_paid')}
                    </option>
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                      {t('documentsPage.modals.recordPayment.paymentDateLabel')}
                    </label>
                    <input
                      type="date"
                      required
                      value={paymentDate}
                      onChange={(e) => setPaymentDate(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                      {t('documentsPage.modals.recordPayment.paymentAmountLabel')}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      max={total > 0 ? total : undefined}
                      required
                      value={paymentAmount}
                      onChange={(e) => setPaymentAmount(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                    {t('documentsPage.modals.recordPayment.notesLabel')}
                  </label>
                  <input
                    type="text"
                    value={paymentNote}
                    onChange={(e) => setPaymentNote(e.target.value)}
                    placeholder={t('documentsPage.modals.recordPayment.notesPlaceholder')}
                    className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                  />
                </div>

                <p className="text-[11px] leading-relaxed text-[#56615C] dark:text-[#A5B9A5]">
                  {existingTx
                    ? t('documentsPage.modals.recordPayment.existingTxHint')
                    : t('documentsPage.modals.recordPayment.newTxHint')}
                </p>
              </div>

              <div className="mt-5 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={paymentSubmitting}
                  onClick={() => setPaymentModalDoc(null)}
                  className="rounded-xl border border-[#DDD8CE] px-3.5 py-2 text-xs font-medium text-[#323C37] hover:bg-[#F7F5EF] dark:border-[#29443C] dark:text-[#E5ECE8] dark:hover:bg-[#1A312B]"
                >
                  {t('documentsPage.modals.recordPayment.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={paymentSubmitting}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#173D35] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1F5146] disabled:opacity-60 dark:bg-[#2A6B5C] dark:hover:bg-[#34806E]"
                >
                  {paymentSubmitting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CreditCard className="h-3.5 w-3.5" />
                  )}
                  {paymentSubmitting
                    ? t('documentsPage.modals.recordPayment.submitting')
                    : t('documentsPage.modals.recordPayment.submit')}
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Safe, Explicit, Opt-In Reconcile Confirmed Document as Unpaid Invoice Modal */}
      {reconcileModalDoc && (() => {
        const ext = extractionByDoc.get(reconcileModalDoc.id) ?? null;
        const linkedTx = transactionByDoc.get(reconcileModalDoc.id) ?? null;
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D1916]/60 p-4 backdrop-blur-[2px]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reconcile-invoice-modal-title"
            onClick={() => !reconcileSubmitting && setReconcileModalDoc(null)}
          >
            <form
              onSubmit={handleReconcileSubmit}
              className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-[#E5E1D8] bg-white p-6 shadow-xl dark:border-[#223A34] dark:bg-[#132420]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3
                    id="reconcile-invoice-modal-title"
                    className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]"
                  >
                    {t('documentsPage.modals.reconcile.title')}
                  </h3>
                  <p className="mt-0.5 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                    {ext?.suggested_merchant || reconcileModalDoc.file_name} ({reconcileModalDoc.file_name})
                  </p>
                </div>
                <button
                  type="button"
                  disabled={reconcileSubmitting}
                  onClick={() => setReconcileModalDoc(null)}
                  aria-label={t('documentsPage.modals.closeAria')}
                  className="rounded-xl p-1 text-[#56615C] hover:bg-[#F7F5EF] dark:text-[#A5B9A5] dark:hover:bg-[#1B332D]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 rounded-2xl border border-[#E6D7B7] bg-[#FDF7EC] p-3.5 text-xs leading-relaxed text-[#7F4D12] dark:border-[#4C3B1F] dark:bg-[#241D11] dark:text-[#E5C989]">
                {t('documentsPage.modals.reconcile.banner')}
              </div>

              {reconcileError && (
                <div
                  role="alert"
                  className="mt-3 flex items-start gap-2 rounded-xl border border-[#F0C7BF] bg-[#FDF3F0] p-3 text-xs text-[#98362B] dark:border-[#5C2D26] dark:bg-[#2A1714] dark:text-[#F4A28C]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{reconcileError}</span>
                </div>
              )}

              <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                    {t('documentsPage.review.fields.invoiceNumber')}
                  </label>
                  <input
                    type="text"
                    value={reconcileInvoiceNumber}
                    onChange={(e) => setReconcileInvoiceNumber(e.target.value)}
                    placeholder={t('documentsPage.review.fields.invoiceNumberPlaceholder')}
                    className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                    {t('documentsPage.review.fields.customerName')}
                  </label>
                  <input
                    type="text"
                    value={reconcileCustomerName}
                    onChange={(e) => setReconcileCustomerName(e.target.value)}
                    placeholder={t('documentsPage.review.fields.customerPlaceholder')}
                    className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                    {t('documentsPage.review.fields.issueDate')}
                  </label>
                  <input
                    type="date"
                    value={reconcileIssueDate}
                    onChange={(e) => setReconcileIssueDate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                    {t('documentsPage.review.fields.dueDate')}
                  </label>
                  <input
                    type="date"
                    value={reconcileDueDate}
                    onChange={(e) => setReconcileDueDate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                  />
                </div>
                <div className={reconcilePaymentStatus === 'partially_paid' ? '' : 'sm:col-span-2'}>
                  <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                    {t('documentsPage.review.fields.paymentStatus')}
                  </label>
                  <select
                    value={reconcilePaymentStatus}
                    onChange={(e) => {
                      const next = e.target.value as 'unpaid' | 'partially_paid' | 'unknown';
                      setReconcilePaymentStatus(next);
                      if (next !== 'unpaid') setReconcileTxAction('unlink_keep');
                    }}
                    className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                  >
                    <option value="unpaid">{t('documentsPage.review.fields.unpaidOption')}</option>
                    <option value="partially_paid">
                      {t('documentsPage.paymentStatus.partially_paid')}
                    </option>
                    <option value="unknown">{t('documentsPage.paymentStatus.unknown')}</option>
                  </select>
                </div>
                {reconcilePaymentStatus === 'partially_paid' && (
                  <div>
                    <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                      {t('documentsPage.review.fields.amountPaidSoFar', { currency: 'CAD' })}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={reconcileAmountPaid}
                      onChange={(e) => setReconcileAmountPaid(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                    />
                  </div>
                )}
              </div>

              {linkedTx && linkedTx.status === 'recorded' && (
                <fieldset className="mt-4 space-y-2.5 rounded-2xl border border-[#E5E1D8] bg-[#FAF8F4] p-4 dark:border-[#223A34] dark:bg-[#0E1C18]">
                  <legend className="px-1 text-xs font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                    {t('documentsPage.modals.reconcile.linkedTxLabel', {
                      amount: formatMoney(linkedTx.amount),
                    })}
                  </legend>
                  <label className="flex cursor-pointer items-start gap-2.5 text-xs text-[#3C4641] dark:text-[#C5D2CB]">
                    <input
                      type="radio"
                      name="reconcileTxAction"
                      value="unlink_keep"
                      checked={reconcileTxAction === 'unlink_keep'}
                      onChange={() => setReconcileTxAction('unlink_keep')}
                      className="mt-0.5 accent-[#173D35]"
                    />
                    <span>
                      <strong>{t('documentsPage.modals.reconcile.keepUnlinkedTx')}</strong> —{' '}
                      {t('documentsPage.modals.reconcile.keepUnlinkedTxDesc', {
                        amount: formatMoney(linkedTx.amount),
                      })}
                    </span>
                  </label>
                  <label
                    className={`flex items-start gap-2.5 text-xs ${
                      reconcilePaymentStatus === 'unpaid'
                        ? 'cursor-pointer text-[#3C4641] dark:text-[#C5D2CB]'
                        : 'cursor-not-allowed opacity-45 text-[#6B7671]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="reconcileTxAction"
                      value="remove_recorded_unpaid"
                      disabled={reconcilePaymentStatus !== 'unpaid'}
                      checked={reconcileTxAction === 'remove_recorded_unpaid'}
                      onChange={() => setReconcileTxAction('remove_recorded_unpaid')}
                      className="mt-0.5 accent-[#B5413B]"
                    />
                    <span>
                      <strong>
                        {t('documentsPage.modals.reconcile.removeRecordedTx', {
                          amount: formatMoney(linkedTx.amount),
                        })}
                      </strong>{' '}
                      — {t('documentsPage.modals.reconcile.removeRecordedTxDesc')}
                    </span>
                  </label>
                </fieldset>
              )}

              <div className="mt-5 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={reconcileSubmitting}
                  onClick={() => setReconcileModalDoc(null)}
                  className="rounded-xl border border-[#DDD8CE] px-3.5 py-2 text-xs font-medium text-[#323C37] hover:bg-[#F7F5EF] dark:border-[#29443C] dark:text-[#E5ECE8] dark:hover:bg-[#1A312B]"
                >
                  {t('documentsPage.modals.reconcile.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={reconcileSubmitting}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#173D35] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1F5146] disabled:opacity-60 dark:bg-[#2A6B5C] dark:hover:bg-[#34806E]"
                >
                  {reconcileSubmitting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  {reconcileSubmitting
                    ? t('documentsPage.modals.reconcile.submitting')
                    : t('documentsPage.modals.reconcile.submit')}
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Controlled Edit Details / Correct Record Modal (Client Confirmed Only) */}
      {editModalDoc && (() => {
        const linkedTxs = linkedTransactionsByDoc.get(editModalDoc.id) ?? [];
        const linkedRecordedTx = linkedTxs.find((t) => t.status === 'recorded') ?? null;
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D1916]/60 p-4 backdrop-blur-[2px]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-confirmed-modal-title"
            onClick={() => !editSubmitting && setEditModalDoc(null)}
          >
            <form
              onSubmit={handleEditDetailsSubmit}
              className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-[#E5E1D8] bg-white p-6 shadow-xl dark:border-[#223A34] dark:bg-[#132420]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3
                    id="edit-confirmed-modal-title"
                    className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]"
                  >
                    {t('documentsPage.modals.editDetails.title')}
                  </h3>
                  <p className="mt-0.5 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                    {t('documentsPage.modals.editDetails.subtitle', {
                      file: editModalDoc.file_name,
                    })}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={editSubmitting}
                  onClick={() => setEditModalDoc(null)}
                  aria-label={t('documentsPage.modals.closeAria')}
                  className="rounded-xl p-1 text-[#56615C] hover:bg-[#F7F5EF] dark:text-[#A5B9A5] dark:hover:bg-[#1B332D]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="mt-4 rounded-2xl border border-[#D4E0D4] bg-[#F7FAF7] p-3 text-xs leading-relaxed text-[#2C4F43] dark:border-[#25443A] dark:bg-[#10241E] dark:text-[#A8D1BE]">
                {t('documentsPage.modals.editDetails.banner')}
              </div>

              {editError && (
                <div
                  role="alert"
                  className="mt-3 flex items-start gap-2 rounded-xl border border-[#F0C7BF] bg-[#FDF3F0] p-3 text-xs text-[#98362B] dark:border-[#5C2D26] dark:bg-[#2A1714] dark:text-[#F4A28C]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{editError}</span>
                </div>
              )}

              <div className="mt-4 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                    {t('documentsPage.review.fields.documentType')}
                  </label>
                  <select
                    value={editDocType}
                    onChange={(e) => {
                      const nextDocType = e.target.value as DocumentType;
                      setEditDocType(nextDocType);
                      if (nextDocType !== 'invoice' && editLinkedTxAction === 'remove_recorded_unpaid') {
                        setEditLinkedTxAction('sync_update');
                      }
                    }}
                    className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                  >
                    <option value="receipt">{t('documentsPage.docTypes.receipt')}</option>
                    <option value="invoice">{t('documentsPage.docTypes.invoice')}</option>
                    <option value="t4">{t('documentsPage.docTypes.t4')}</option>
                    <option value="statement">{t('documentsPage.docTypes.statement')}</option>
                    <option value="other">{t('documentsPage.docTypes.other')}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                    {t('documentsPage.review.fields.transactionType')}
                  </label>
                  <select
                    value={editType}
                    onChange={(e) => {
                      const nextType = e.target.value as TransactionType;
                      setEditType(nextType);
                      const nextCats: readonly string[] =
                        nextType === 'income'
                          ? INCOME_CATEGORIES
                          : [...EXPENSE_CATEGORIES, ...DEDUCTION_CREDIT_CATEGORIES];
                      if (!nextCats.includes(editCategory)) {
                        setEditCategory(nextCats[0]);
                      }
                    }}
                    className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                  >
                    <option value="expense">{t('documentsPage.review.fields.expense')}</option>
                    <option value="income">{t('documentsPage.review.fields.income')}</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                    {editDocType === 't4'
                      ? t('documentsPage.review.fields.employer')
                      : editDocType === 'invoice'
                        ? t('documentsPage.review.fields.merchantIssuer')
                        : t('documentsPage.review.fields.merchant')}
                  </label>
                  <input
                    type="text"
                    required
                    value={editMerchant}
                    onChange={(e) => setEditMerchant(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                    {editDocType === 'invoice'
                      ? t('documentsPage.review.fields.issueDate')
                      : t('documentsPage.review.fields.date')}
                  </label>
                  <input
                    type="date"
                    required
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                    {t('documentsPage.review.fields.totalWithCurrency', {
                      currency: editCurrency || 'CAD',
                    })}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={editAmount}
                    onChange={(e) => setEditAmount(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                    {t('documentsPage.review.fields.category')}
                  </label>
                  <select
                    value={editCategory}
                    onChange={(e) => setEditCategory(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                  >
                    {editType === 'income' ? (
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
                </div>

                {editDocType === 't4' && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                        {t('documentsPage.review.fields.box14Income')}
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={editIncome}
                        onChange={(e) => setEditIncome(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                        {t('documentsPage.review.fields.box22Tax')}
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={editTaxDeducted}
                        onChange={(e) => setEditTaxDeducted(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                      />
                    </div>
                  </>
                )}

                {editDocType === 'invoice' && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                        {t('documentsPage.review.fields.invoiceNumber')}
                      </label>
                      <input
                        type="text"
                        value={editInvoiceNumber}
                        onChange={(e) => setEditInvoiceNumber(e.target.value)}
                        placeholder={t('documentsPage.review.fields.invoiceNumberPlaceholder')}
                        className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                        {t('documentsPage.review.fields.customerName')}
                      </label>
                      <input
                        type="text"
                        value={editCustomerName}
                        onChange={(e) => setEditCustomerName(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                        {t('documentsPage.review.fields.dueDate')}
                      </label>
                      <input
                        type="date"
                        value={editDueDate}
                        onChange={(e) => setEditDueDate(e.target.value)}
                        className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                        {t('documentsPage.review.fields.paymentStatus')}
                      </label>
                      <select
                        value={editPaymentStatus}
                        onChange={(e) => {
                          const nextStatus = e.target.value as InvoicePaymentStatus;
                          setEditPaymentStatus(nextStatus);
                          if (nextStatus !== 'unpaid' && editLinkedTxAction === 'remove_recorded_unpaid') {
                            setEditLinkedTxAction('sync_update');
                          }
                        }}
                        className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                      >
                        <option value="unpaid">
                          {t('documentsPage.review.fields.unpaidOption')}
                        </option>
                        <option value="partially_paid">
                          {t('documentsPage.paymentStatus.partially_paid')}
                        </option>
                        <option value="paid">{t('documentsPage.paymentStatus.paidInFull')}</option>
                        <option value="unknown">
                          {t('documentsPage.paymentStatus.unknown')}
                        </option>
                      </select>
                    </div>
                    {editPaymentStatus === 'partially_paid' && (
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                          {t('documentsPage.review.fields.amountPaidSoFar', {
                            currency: editCurrency || 'CAD',
                          })}
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={editAmountPaid}
                          onChange={(e) => setEditAmountPaid(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                        />
                      </div>
                    )}
                  </>
                )}
              </div>

              {editDocType !== 't4' && (
                <div className="mt-4">
                  <ItemizedReceiptEditor
                    documentType={editDocType}
                    lineItems={editLineItems}
                    subtotal={editSubtotal}
                    taxAmount={editTaxAmount}
                    taxBreakdown={editTaxBreakdown}
                    grandTotal={editAmount}
                    currency={editCurrency}
                    readOnly={false}
                    onLineItemsChange={setEditLineItems}
                    onSubtotalChange={setEditSubtotal}
                    onTaxAmountChange={setEditTaxAmount}
                    onTaxBreakdownChange={setEditTaxBreakdown}
                    onGrandTotalChange={setEditAmount}
                    onCurrencyChange={setEditCurrency}
                  />
                </div>
              )}

              {linkedRecordedTx && (
                <fieldset className="mt-4 space-y-2.5 rounded-2xl border border-[#E5E1D8] bg-[#FAF8F4] p-4 dark:border-[#223A34] dark:bg-[#0E1C18]">
                  <legend className="px-1 text-xs font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                    {t('documentsPage.modals.editDetails.linkedTxActionLegend', {
                      merchant: linkedRecordedTx.merchant,
                      amount: formatMoney(linkedRecordedTx.amount),
                    })}
                  </legend>
                  <label className="flex cursor-pointer items-start gap-2.5 text-xs text-[#3C4641] dark:text-[#C5D2CB]">
                    <input
                      type="radio"
                      name="editLinkedTxAction"
                      value="sync_update"
                      checked={editLinkedTxAction === 'sync_update'}
                      onChange={() => setEditLinkedTxAction('sync_update')}
                      className="mt-0.5 accent-[#173D35]"
                    />
                    <span>
                      <strong>{t('documentsPage.modals.editDetails.syncLinkedTx')}</strong> —{' '}
                      {t('documentsPage.modals.editDetails.syncLinkedTxDesc')}
                    </span>
                  </label>
                  <label className="flex cursor-pointer items-start gap-2.5 text-xs text-[#3C4641] dark:text-[#C5D2CB]">
                    <input
                      type="radio"
                      name="editLinkedTxAction"
                      value="unlink_keep"
                      checked={editLinkedTxAction === 'unlink_keep'}
                      onChange={() => setEditLinkedTxAction('unlink_keep')}
                      className="mt-0.5 accent-[#173D35]"
                    />
                    <span>
                      <strong>{t('documentsPage.modals.editDetails.unlinkKeepTx')}</strong> —{' '}
                      {t('documentsPage.modals.editDetails.unlinkKeepTxDesc')}
                    </span>
                  </label>
                  {editDocType === 'invoice' && (
                    <label
                      className={`flex items-start gap-2.5 text-xs ${
                        editPaymentStatus === 'unpaid'
                          ? 'cursor-pointer text-[#3C4641] dark:text-[#C5D2CB]'
                          : 'cursor-not-allowed opacity-45 text-[#6B7671]'
                      }`}
                    >
                      <input
                        type="radio"
                        name="editLinkedTxAction"
                        value="remove_recorded_unpaid"
                        disabled={editPaymentStatus !== 'unpaid'}
                        checked={editLinkedTxAction === 'remove_recorded_unpaid'}
                        onChange={() => setEditLinkedTxAction('remove_recorded_unpaid')}
                        className="mt-0.5 accent-[#B5413B]"
                      />
                      <span>
                        <strong>{t('documentsPage.modals.editDetails.removeUnpaidTx')}</strong> —{' '}
                        {t('documentsPage.modals.editDetails.removeUnpaidTxDesc')}
                      </span>
                    </label>
                  )}
                </fieldset>
              )}

              <div className="mt-5 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={editSubmitting}
                  onClick={() => setEditModalDoc(null)}
                  className="rounded-xl border border-[#DDD8CE] px-3.5 py-2 text-xs font-medium text-[#323C37] hover:bg-[#F7F5EF] dark:border-[#29443C] dark:text-[#E5ECE8] dark:hover:bg-[#1A312B]"
                >
                  {t('documentsPage.modals.editDetails.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={editSubmitting}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#173D35] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1F5146] disabled:opacity-60 dark:bg-[#2A6B5C] dark:hover:bg-[#34806E]"
                >
                  {editSubmitting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Pencil className="h-3.5 w-3.5" />
                  )}
                  {editSubmitting
                    ? t('documentsPage.modals.editDetails.saving')
                    : t('documentsPage.modals.editDetails.saveChanges')}
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* Controlled Atomic Delete Document Modal (Displays Linked Transactions & Disposition Choices) */}
      {deleteTarget && (() => {
        const linkedTxs = linkedTransactionsByDoc.get(deleteTarget.id) ?? [];
        const recordedLinkedTxs = linkedTxs.filter((t) => t.status === 'recorded');
        const verifiedLinkedTxs = linkedTxs.filter((t) => t.status === 'verified');
        const ext = extractionByDoc.get(deleteTarget.id) ?? null;
        const isLockedByCpa =
          deleteTarget.status === 'Confirmed' ||
          verifiedLinkedTxs.length > 0 ||
          Boolean(ext?.reviewed_at || ext?.confirmed_transaction_id);

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D1916]/60 p-4 backdrop-blur-[2px]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-document-modal-title"
            onClick={() => !deleteSubmitting && setDeleteTarget(null)}
          >
            <form
              onSubmit={handleConfirmDeleteSubmit}
              className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-[#E5E1D8] bg-white p-6 shadow-xl dark:border-[#223A34] dark:bg-[#132420]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FDF3F0] text-[#B5413B] dark:bg-[#2A1714] dark:text-[#F4A28C]">
                    <Trash2 className="h-4.5 w-4.5" />
                  </div>
                  <div>
                    <h3
                      id="delete-document-modal-title"
                      className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]"
                    >
                      {t('documentsPage.modals.delete.title')}
                    </h3>
                    <p className="mt-0.5 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                      {deleteTarget.file_name} · {t(`documentsPage.docTypes.${deleteTarget.document_type}`)} ·{' '}
                      {t(`documentsPage.status.${deleteTarget.status}`)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={deleteSubmitting}
                  onClick={() => setDeleteTarget(null)}
                  aria-label={t('documentsPage.modals.closeAria')}
                  className="rounded-xl p-1 text-[#56615C] hover:bg-[#F7F5EF] dark:text-[#A5B9A5] dark:hover:bg-[#1B332D]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {deleteError && (
                <div
                  role="alert"
                  className="mt-4 flex items-start gap-2 rounded-xl border border-[#F0C7BF] bg-[#FDF3F0] p-3 text-xs text-[#98362B] dark:border-[#5C2D26] dark:bg-[#2A1714] dark:text-[#F4A28C]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{deleteError}</span>
                </div>
              )}

              {/* Display Linked Transactions Before Deletion */}
              <div className="mt-4 space-y-2.5">
                <p className="text-xs font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                  {t('documentsPage.modals.delete.linkedCountHeading', {
                    count: linkedTxs.length,
                  })}
                </p>

                {linkedTxs.length === 0 ? (
                  <div className="rounded-2xl border border-[#E5E1D8] bg-[#FAF8F4] px-3.5 py-3 text-xs text-[#56615C] dark:border-[#223A34] dark:bg-[#0E1C18] dark:text-[#A5B9A5]">
                    {t('documentsPage.modals.delete.noLinkedTxs')}
                  </div>
                ) : (
                  <div className="space-y-2 rounded-2xl border border-[#E5E1D8] bg-[#FAF8F4] p-3 dark:border-[#223A34] dark:bg-[#0E1C18]">
                    {linkedTxs.map((tx) => (
                      <div
                        key={tx.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-[#ECE8DF] bg-white px-3 py-2 text-xs dark:border-[#1E352F] dark:bg-[#132420]"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
                            {tx.merchant}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#6B7671] dark:text-[#9AA9A2]">
                            <span className="tabular-nums">{formatDate(tx.transaction_date)}</span> ·{' '}
                            {translateCategory(tx.category, t)}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <StatusLabel
                            status={tx.status}
                            label={t(`documentsPage.status.${tx.status}`)}
                          />
                          <span className="tabular-nums font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                            {formatMoney(tx.amount)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {isLockedByCpa ? (
                <div className="mt-4 flex items-start gap-2.5 rounded-2xl border border-[#F0C7BF] bg-[#FDF3F0] p-3.5 text-xs text-[#98362B] dark:border-[#5C2D26] dark:bg-[#2A1714] dark:text-[#F4A28C]">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{t('documentsPage.modals.delete.cpaLockedWarning')}</span>
                </div>
              ) : recordedLinkedTxs.length > 0 ? (
                <fieldset className="mt-4 space-y-2.5 rounded-2xl border border-[#E5E1D8] bg-[#FAF8F4] p-4 dark:border-[#223A34] dark:bg-[#0E1C18]">
                  <legend className="px-1 text-xs font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                    {t('documentsPage.modals.delete.chooseTxHandling', {
                      count: recordedLinkedTxs.length,
                    })}
                  </legend>
                  <label className="flex cursor-pointer items-start gap-2.5 text-xs text-[#3C4641] dark:text-[#C5D2CB]">
                    <input
                      type="radio"
                      name="deleteTxAction"
                      value="unlink_keep"
                      checked={deleteTxAction === 'unlink_keep'}
                      onChange={() => setDeleteTxAction('unlink_keep')}
                      className="mt-0.5 accent-[#173D35]"
                    />
                    <span>
                      <strong>
                        {t('documentsPage.modals.delete.retainTitle', {
                          count: recordedLinkedTxs.length,
                        })}
                      </strong>{' '}
                      —{' '}
                      {t('documentsPage.modals.delete.retainDesc', {
                        count: recordedLinkedTxs.length,
                      })}
                    </span>
                  </label>
                  <label className="flex cursor-pointer items-start gap-2.5 text-xs text-[#3C4641] dark:text-[#C5D2CB]">
                    <input
                      type="radio"
                      name="deleteTxAction"
                      value="delete_linked_recorded"
                      checked={deleteTxAction === 'delete_linked_recorded'}
                      onChange={() => setDeleteTxAction('delete_linked_recorded')}
                      className="mt-0.5 accent-[#B5413B]"
                    />
                    <span>
                      <strong>
                        {t('documentsPage.modals.delete.removeTitle', {
                          count: recordedLinkedTxs.length,
                        })}
                      </strong>{' '}
                      —{' '}
                      {t('documentsPage.modals.delete.removeDesc', {
                        count: recordedLinkedTxs.length,
                      })}
                    </span>
                  </label>
                </fieldset>
              ) : null}

              <p className="mt-3 text-[11px] leading-relaxed text-[#56615C] dark:text-[#A5B9A5]">
                {t('documentsPage.modals.delete.auditNotice')}
              </p>

              <div className="mt-5 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={deleteSubmitting}
                  onClick={() => setDeleteTarget(null)}
                  className="rounded-xl border border-[#DDD8CE] px-3.5 py-2 text-xs font-medium text-[#323C37] hover:bg-[#F7F5EF] dark:border-[#29443C] dark:text-[#E5ECE8] dark:hover:bg-[#1A312B]"
                >
                  {t('documentsPage.modals.delete.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={deleteSubmitting || isLockedByCpa}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#B5413B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#9C3530] disabled:opacity-50"
                >
                  {deleteSubmitting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="h-3.5 w-3.5" />
                  )}
                  {deleteSubmitting
                    ? t('documentsPage.modals.delete.deleting')
                    : recordedLinkedTxs.length > 0 && deleteTxAction === 'delete_linked_recorded'
                      ? t('documentsPage.modals.delete.deleteDocAndTx')
                      : t('documentsPage.modals.delete.deleteDocOnly')}
                </button>
              </div>
            </form>
          </div>
        );
      })()}
    </div>
  );
}
