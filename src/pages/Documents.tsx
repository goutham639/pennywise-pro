import React from 'react';
import { useTranslation } from 'react-i18next';
import { DocumentsView } from '../components/client/DocumentsView';
import { PageHeader } from '../components/shared/PageHeader';
import { supabase } from '../lib/supabase';
import {
  importLiveBankStatementTransactions,
  uploadLiveDocument,
  type BankStatementImportItemPayload,
} from '../services/dataService';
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
  ToastItem,
  Transaction,
  TransactionType,
  UserProfile,
} from '../types';
import { formatMoney } from '../utils/finance';

function fileToBase64(file: File, readErrorMessage: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error(readErrorMessage));
    reader.readAsDataURL(file);
  });
}

export interface DocumentsPageProps {
  mode: AppMode;
  currentUser: UserProfile;
  documents: FinancialDocument[];
  extractions: DocumentExtraction[];
  transactions: Transaction[];
  statementImports: BankStatementImportRecord[];
  bankStatementImportReady: boolean;
  setDocuments: React.Dispatch<React.SetStateAction<FinancialDocument[]>>;
  setExtractions: React.Dispatch<React.SetStateAction<DocumentExtraction[]>>;
  setTransactions: React.Dispatch<React.SetStateAction<Transaction[]>>;
  onRefreshLiveWorkspace: () => Promise<void>;
  appendAudit: (
    action: string,
    entityType: string,
    targetClientId: string | null,
    metadata: Record<string, unknown>,
    entityId?: string,
  ) => Promise<void>;
  pushToast: (type: ToastItem['type'], title: string, description?: string) => void;
  onRunExtraction: (doc: FinancialDocument) => Promise<boolean>;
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
  onNavigateToTransactions: () => void;
}

export function Documents({
  mode,
  currentUser,
  documents,
  extractions,
  transactions,
  statementImports,
  bankStatementImportReady,
  setDocuments,
  setExtractions,
  setTransactions,
  onRefreshLiveWorkspace,
  appendAudit,
  pushToast,
  onRunExtraction,
  onConfirmExtraction,
  onNavigateToTransactions,
}: DocumentsPageProps) {
  const { t } = useTranslation();

  const handleUploadDocument = async (file: File, docType: DocumentType, notes: string) => {
    if (mode === 'live') {
      const uploaded = await uploadLiveDocument(file, currentUser.id, docType, notes);
      setDocuments((prev) => [uploaded, ...prev]);
      await appendAudit('document_uploaded', 'document', currentUser.id, { file_name: file.name }, uploaded.id);
      pushToast(
        'success',
        t('documentsPage.toasts.uploadLiveTitle'),
        t('documentsPage.toasts.uploadLiveDesc'),
      );
      return;
    }

    const base64 = await fileToBase64(file, t('documentsPage.toasts.fileReadError'));
    const demoDoc: FinancialDocument = {
      id: `doc-${Date.now()}`,
      client_id: currentUser.id,
      uploaded_by: currentUser.id,
      file_name: file.name,
      storage_path: `${currentUser.id}/${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`,
      mime_type: file.type,
      file_size_bytes: file.size,
      document_type: docType,
      status: 'Uploaded',
      notes: notes || null,
      created_at: new Date().toISOString(),
      demo_base64: base64,
    };
    setDocuments((prev) => [demoDoc, ...prev]);
    pushToast(
      'success',
      t('documentsPage.toasts.uploadDemoTitle'),
      t('documentsPage.toasts.uploadDemoDesc'),
    );
  };

  const handleImportBankStatementTransactions = async (params: {
    document: FinancialDocument;
    batchIdempotencyKey: string;
    statementMetadata: BankStatementMetadata;
    selectedItems: BankStatementImportItemPayload[];
  }) => {
    if (mode !== 'live' || !supabase) {
      throw new Error(t('documentsPage.toasts.bankImportDemoError'));
    }

    if (!bankStatementImportReady) {
      throw new Error(t('documentsPage.toasts.bankImportLiveError'));
    }

    try {
      const result = await importLiveBankStatementTransactions({
        documentId: params.document.id,
        batchIdempotencyKey: params.batchIdempotencyKey,
        statementMetadata: params.statementMetadata,
        selectedItems: params.selectedItems,
      });

      await onRefreshLiveWorkspace();

      pushToast(
        'success',
        result.idempotent_replay
          ? t('documentsPage.toasts.bankImportReplayTitle')
          : t('documentsPage.toasts.bankImportSuccessTitle', { count: result.imported_count }),
        result.idempotent_replay
          ? t('documentsPage.toasts.bankImportReplayDesc')
          : t('documentsPage.toasts.bankImportSuccessDesc'),
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : t('documentsPage.toasts.bankImportFailedDesc');
      pushToast('error', t('documentsPage.toasts.bankImportFailedTitle'), msg);
      throw new Error(msg);
    }
  };

  const handleRecordInvoicePayment = async (params: {
    document: FinancialDocument;
    paymentDate: string;
    paymentAmount: number;
    paymentStatus: 'paid' | 'partially_paid';
    paymentNote?: string;
  }) => {
    const { document: doc } = params;

    if (mode === 'live' && supabase) {
      const { data, error } = await supabase.rpc('record_invoice_payment', {
        p_document_id: doc.id,
        p_payment_date: params.paymentDate,
        p_payment_amount: params.paymentAmount,
        p_payment_status: params.paymentStatus,
        p_payment_note: params.paymentNote?.trim() || null,
      });

      if (error) {
        const isMissingRpc =
          error.code === '42883' ||
          error.code === 'PGRST202' ||
          error.message.toLowerCase().includes('record_invoice_payment');
        const msg = isMissingRpc
          ? `${error.message} Apply supabase/migrations/20261121_invoice_processing.sql in Supabase SQL Editor to enable explicit invoice payment recording.`
          : error.message || t('documentsPage.toasts.paymentFailedDesc');
        pushToast('error', t('documentsPage.toasts.paymentFailedTitle'), msg);
        throw new Error(msg);
      }

      await onRefreshLiveWorkspace();

      const resObj = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
      const finalStatus =
        resObj?.payment_status === 'partially_paid'
          ? t('documentsPage.paymentStatus.partially_paid')
          : t('documentsPage.paymentStatus.paid');
      pushToast(
        'success',
        t('documentsPage.toasts.paymentRecordedTitle', { status: finalStatus }),
        t('documentsPage.toasts.paymentRecordedLiveDesc'),
      );
      return;
    }

    // Demo Mode: mirrors Live Mode safeguards strictly
    const ext = extractions.find((e) => e.document_id === doc.id);
    if (!ext) throw new Error(t('documentsPage.toasts.paymentNoExtractionError'));
    const existingTx = transactions.find(
      (tItem) => tItem.receipt_document_id === doc.id && tItem.client_id === doc.client_id,
    );
    if (existingTx?.status === 'verified') {
      throw new Error(t('documentsPage.toasts.paymentCpaLockedError'));
    }
    if (ext.payment_status === 'paid' && existingTx) {
      throw new Error(t('documentsPage.toasts.paymentAlreadyPaidError'));
    }

    const invoiceTotal = ext.suggested_amount ?? params.paymentAmount;
    const paidAmount = Math.round(params.paymentAmount * 100) / 100;
    if (paidAmount <= 0 || paidAmount > invoiceTotal) {
      throw new Error(
        t('documentsPage.toasts.paymentRangeError', {
          min: formatMoney(0),
          max: formatMoney(invoiceTotal),
        }),
      );
    }

    const balanceDue = Math.max(Math.round((invoiceTotal - paidAmount) * 100) / 100, 0);
    const nextStatus: InvoicePaymentStatus = balanceDue === 0 ? 'paid' : params.paymentStatus;
    const invLabel = ext.invoice_number ? `Invoice #${ext.invoice_number}` : 'Invoice';
    const noteSuffix = params.paymentNote?.trim() ? ` — ${params.paymentNote.trim()}` : '';
    const desc = `${nextStatus === 'partially_paid' ? 'Partial payment for' : 'Payment for'} ${invLabel} (${doc.file_name})${noteSuffix}`;

    if (existingTx) {
      setTransactions((prev) =>
        prev.map((tItem) =>
          tItem.id === existingTx.id
            ? {
                ...tItem,
                amount: paidAmount,
                transaction_date: params.paymentDate,
                description: desc,
              }
            : tItem,
        ),
      );
    } else {
      const newTx: Transaction = {
        id: `tx-${Date.now()}`,
        client_id: doc.client_id,
        created_by: currentUser.id,
        type: ext.suggested_transaction_type ?? 'expense',
        amount: paidAmount,
        category: ext.suggested_category || 'Other Expense',
        merchant: ext.suggested_merchant || doc.file_name,
        description: desc,
        transaction_date: params.paymentDate,
        status: 'recorded',
        receipt_document_id: doc.id,
        verified_by: null,
        verified_at: null,
        created_at: new Date().toISOString(),
      };
      setTransactions((prev) => [newTx, ...prev]);
    }

    setExtractions((prev) =>
      prev.map((e) =>
        e.id === ext.id
          ? {
              ...e,
              payment_status: nextStatus,
              amount_paid: paidAmount,
              balance_due: balanceDue,
              payment_recorded_at: new Date().toISOString(),
            }
          : e,
      ),
    );

    await appendAudit(
      'invoice_payment_recorded',
      'document',
      doc.client_id,
      {
        file_name: doc.file_name,
        payment_status: nextStatus,
        amount_paid: paidAmount,
        balance_due: balanceDue,
      },
      doc.id,
    );

    pushToast(
      'success',
      t('documentsPage.toasts.paymentRecordedTitle', {
        status:
          nextStatus === 'paid'
            ? t('documentsPage.paymentStatus.paid')
            : t('documentsPage.paymentStatus.partially_paid'),
      }),
      t('documentsPage.toasts.paymentRecordedDemoDesc'),
    );
  };

  const handleReconcileInvoice = async (params: {
    document: FinancialDocument;
    invoiceNumber: string | null;
    customerName: string | null;
    issueDate: string | null;
    dueDate: string | null;
    paymentStatus: 'unpaid' | 'partially_paid' | 'unknown';
    amountPaid: number;
    linkedTxAction: 'unlink_keep' | 'remove_recorded_unpaid';
  }) => {
    const { document: doc } = params;

    if (mode === 'live' && supabase) {
      const { error } = await supabase.rpc('reconcile_confirmed_invoice_record', {
        p_document_id: doc.id,
        p_invoice_number: params.invoiceNumber,
        p_customer_name: params.customerName,
        p_issue_date: params.issueDate,
        p_due_date: params.dueDate,
        p_payment_status: params.paymentStatus,
        p_amount_paid: params.amountPaid,
        p_linked_tx_action: params.linkedTxAction,
      });

      if (error) {
        const isMissingRpc =
          error.code === '42883' ||
          error.code === 'PGRST202' ||
          error.message.toLowerCase().includes('reconcile_confirmed_invoice_record');
        const msg = isMissingRpc
          ? `${error.message} Apply supabase/migrations/20261121_invoice_processing.sql in Supabase SQL Editor to enable safe opt-in invoice reconciliation.`
          : error.message || t('documentsPage.toasts.reconcileFailedDesc');
        pushToast('error', t('documentsPage.toasts.reconcileFailedTitle'), msg);
        throw new Error(msg);
      }

      await onRefreshLiveWorkspace();

      pushToast(
        'success',
        t('documentsPage.toasts.reconcileSuccessTitle'),
        params.linkedTxAction === 'remove_recorded_unpaid'
          ? t('documentsPage.toasts.reconcileRemovedTxDesc')
          : t('documentsPage.toasts.reconcileUnlinkedTxDesc'),
      );
      return;
    }

    // Demo Mode: safe opt-in reconciliation mirroring Live Mode guards
    if (doc.status !== 'Client Confirmed') {
      throw new Error(t('documentsPage.toasts.reconcileOnlyClientConfirmedError'));
    }
    const existingTx = transactions.find(
      (tItem) => tItem.receipt_document_id === doc.id && tItem.client_id === doc.client_id,
    );
    if (existingTx?.status === 'verified') {
      throw new Error(t('documentsPage.toasts.reconcileCpaLockedError'));
    }

    setDocuments((prev) =>
      prev.map((d) => (d.id === doc.id ? { ...d, document_type: 'invoice' } : d)),
    );

    setExtractions((prev) =>
      prev.map((e) => {
        if (e.document_id !== doc.id) return e;
        const total = e.suggested_amount ?? existingTx?.amount ?? 0;
        const cleanPaid =
          params.paymentStatus === 'unpaid'
            ? 0
            : params.paymentStatus === 'partially_paid'
              ? params.amountPaid
              : null;
        const cleanBalance =
          total > 0 ? Math.max(Math.round((total - (cleanPaid ?? 0)) * 100) / 100, 0) : null;
        return {
          ...e,
          invoice_number: params.invoiceNumber || e.invoice_number || null,
          customer_name: params.customerName || e.customer_name || null,
          issue_date: params.issueDate || e.issue_date || e.suggested_date || null,
          due_date: params.dueDate || e.due_date || null,
          payment_status: params.paymentStatus,
          amount_paid: cleanPaid,
          balance_due: cleanBalance,
          payment_recorded_at: params.paymentStatus === 'unpaid' ? null : (e.payment_recorded_at ?? null),
        };
      }),
    );

    if (existingTx) {
      if (params.linkedTxAction === 'remove_recorded_unpaid' && params.paymentStatus === 'unpaid') {
        setTransactions((prev) => prev.filter((tItem) => tItem.id !== existingTx.id));
      } else {
        setTransactions((prev) =>
          prev.map((tItem) =>
            tItem.id === existingTx.id ? { ...tItem, receipt_document_id: null } : tItem,
          ),
        );
      }
    }

    await appendAudit(
      'invoice_reconciled',
      'document',
      doc.client_id,
      {
        file_name: doc.file_name,
        previous_document_type: doc.document_type,
        new_document_type: 'invoice',
        payment_status: params.paymentStatus,
        linked_tx_action: params.linkedTxAction,
      },
      doc.id,
    );

    pushToast(
      'success',
      t('documentsPage.toasts.reconcileSuccessTitle'),
      params.linkedTxAction === 'remove_recorded_unpaid'
        ? t('documentsPage.toasts.reconcileRemovedTxDesc')
        : t('documentsPage.toasts.reconcileUnlinkedTxDesc'),
    );
  };

  const handleUpdateConfirmedDocument = async (params: {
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
  }) => {
    const { document: doc } = params;

    if (mode === 'live' && supabase) {
      const { error } = await supabase.rpc('update_client_confirmed_document', {
        p_document_id: doc.id,
        p_document_type: params.documentType,
        p_type: params.type,
        p_date: params.date,
        p_amount: params.amount,
        p_merchant: params.merchant.trim(),
        p_category: params.category.trim(),
        p_income: params.income,
        p_tax_deducted: params.taxDeducted,
        p_subtotal: params.subtotal ?? null,
        p_tax_amount: params.taxAmount ?? null,
        p_tax_breakdown: params.taxBreakdown ?? [],
        p_currency: params.currency ?? 'CAD',
        p_line_items: params.lineItems ?? [],
        p_invoice_number: params.documentType === 'invoice' ? (params.invoiceNumber ?? null) : null,
        p_customer_name: params.documentType === 'invoice' ? (params.customerName ?? null) : null,
        p_issue_date: params.documentType === 'invoice' ? (params.issueDate ?? params.date) : null,
        p_due_date: params.documentType === 'invoice' ? (params.dueDate ?? null) : null,
        p_payment_status:
          params.documentType === 'invoice' ? (params.paymentStatus ?? 'unknown') : null,
        p_amount_paid: params.documentType === 'invoice' ? (params.amountPaid ?? null) : null,
        p_balance_due: params.documentType === 'invoice' ? (params.balanceDue ?? null) : null,
        p_linked_tx_action: params.linkedTxAction,
      });

      if (error) {
        const isMissingRpc =
          error.code === '42883' ||
          error.code === 'PGRST202' ||
          error.message.toLowerCase().includes('update_client_confirmed_document');
        const msg = isMissingRpc
          ? `${error.message} Apply supabase/migrations/20261121_document_actions_and_deletion.sql in Supabase SQL Editor to enable controlled editing of confirmed records.`
          : error.message || t('documentsPage.toasts.updateFailedDesc');
        pushToast('error', t('documentsPage.toasts.updateFailedTitle'), msg);
        throw new Error(msg);
      }

      await onRefreshLiveWorkspace();

      pushToast(
        'success',
        t('documentsPage.toasts.updateSuccessTitle'),
        t('documentsPage.toasts.updateSavedDesc'),
      );
      return;
    }

    // Demo Mode: enforce identical server-side guards
    if (doc.client_id !== currentUser.id) {
      throw new Error(t('documentsPage.toasts.updateOwnerError'));
    }
    if (doc.status === 'Confirmed') {
      throw new Error(t('documentsPage.toasts.updateCpaError'));
    }
    if (doc.status !== 'Client Confirmed') {
      throw new Error(t('documentsPage.toasts.updateOnlyClientConfirmedError'));
    }

    const existingExt = extractions.find((e) => e.document_id === doc.id);
    if (existingExt?.reviewed_at || existingExt?.confirmed_transaction_id) {
      throw new Error(t('documentsPage.toasts.updateAdminReviewedError'));
    }

    const linkedTxs = transactions.filter(
      (tItem) => tItem.receipt_document_id === doc.id && tItem.client_id === doc.client_id,
    );
    if (linkedTxs.some((tItem) => tItem.status === 'verified')) {
      throw new Error(t('documentsPage.toasts.updateCpaTxError'));
    }

    const effectivePaymentStatus: InvoicePaymentStatus | null =
      params.documentType === 'invoice' ? (params.paymentStatus ?? 'unknown') : null;
    const cleanPaid =
      params.documentType === 'invoice'
        ? effectivePaymentStatus === 'paid'
          ? params.amount
          : effectivePaymentStatus === 'unpaid'
            ? 0
            : effectivePaymentStatus === 'partially_paid'
              ? (params.amountPaid ?? 0)
              : null
        : null;
    const cleanBalance =
      params.documentType === 'invoice'
        ? effectivePaymentStatus === 'paid'
          ? 0
          : effectivePaymentStatus === 'unpaid'
            ? params.amount
            : effectivePaymentStatus === 'partially_paid'
              ? Math.max(Math.round((params.amount - (cleanPaid ?? 0)) * 100) / 100, 0)
              : params.amount
        : null;

    setDocuments((prev) =>
      prev.map((d) =>
        d.id === doc.id ? { ...d, document_type: params.documentType } : d,
      ),
    );

    setExtractions((prev) =>
      prev.map((e) =>
        e.document_id === doc.id
          ? {
              ...e,
              suggested_transaction_type: params.type,
              suggested_date: params.date,
              suggested_amount: params.amount,
              suggested_merchant: params.merchant.trim(),
              suggested_category: params.category.trim(),
              suggested_income: params.income,
              suggested_tax_deducted: params.taxDeducted,
              suggested_subtotal: params.subtotal ?? null,
              suggested_tax_amount: params.taxAmount ?? null,
              suggested_tax_breakdown: params.taxBreakdown ?? [],
              suggested_currency: params.currency ?? 'CAD',
              extracted_line_items: params.lineItems ?? [],
              invoice_number: params.documentType === 'invoice' ? (params.invoiceNumber ?? null) : null,
              customer_name: params.documentType === 'invoice' ? (params.customerName ?? null) : null,
              issue_date: params.documentType === 'invoice' ? (params.issueDate ?? params.date) : null,
              due_date: params.documentType === 'invoice' ? (params.dueDate ?? null) : null,
              payment_status: effectivePaymentStatus,
              amount_paid: cleanPaid,
              balance_due: cleanBalance,
            }
          : e,
      ),
    );

    const linkedRecordedTx = linkedTxs.find((tItem) => tItem.status === 'recorded') ?? null;
    if (linkedRecordedTx) {
      if (
        params.linkedTxAction === 'remove_recorded_unpaid' &&
        params.documentType === 'invoice' &&
        effectivePaymentStatus === 'unpaid'
      ) {
        setTransactions((prev) => prev.filter((tItem) => tItem.id !== linkedRecordedTx.id));
      } else if (params.linkedTxAction === 'unlink_keep') {
        setTransactions((prev) =>
          prev.map((tItem) =>
            tItem.id === linkedRecordedTx.id ? { ...tItem, receipt_document_id: null } : tItem,
          ),
        );
      } else {
        setTransactions((prev) =>
          prev.map((tItem) =>
            tItem.id === linkedRecordedTx.id
              ? {
                  ...tItem,
                  type: params.type,
                  transaction_date: params.date,
                  amount: params.amount,
                  merchant: params.merchant.trim(),
                  category: params.category.trim(),
                  updated_at: new Date().toISOString(),
                }
              : tItem,
          ),
        );
      }
    }

    await appendAudit(
      'document_details_corrected',
      'document',
      doc.client_id,
      {
        file_name: doc.file_name,
        previous_document_type: doc.document_type,
        new_document_type: params.documentType,
        amount: params.amount,
        merchant: params.merchant.trim(),
        category: params.category.trim(),
        linked_tx_action: params.linkedTxAction,
      },
      doc.id,
    );

    pushToast(
      'success',
      t('documentsPage.toasts.updateSuccessTitle'),
      t('documentsPage.toasts.updateSavedDesc'),
    );
  };

  const handleDeleteDocument = async (
    doc: FinancialDocument,
    linkedTxAction: 'unlink_keep' | 'delete_linked_recorded' = 'unlink_keep',
  ) => {
    if (mode === 'live' && supabase) {
      const { data, error } = await supabase.rpc('delete_client_document', {
        p_document_id: doc.id,
        p_linked_tx_action: linkedTxAction,
      });

      if (error) {
        const isMissingRpc =
          error.code === '42883' ||
          error.code === 'PGRST202' ||
          error.message.toLowerCase().includes('delete_client_document');
        const msg = isMissingRpc
          ? `${error.message} Apply supabase/migrations/20261121_document_actions_and_deletion.sql in Supabase SQL Editor to enable atomic document deletion.`
          : error.message || t('documentsPage.toasts.deleteFailedDesc');
        pushToast('error', t('documentsPage.toasts.deleteFailedTitle'), msg);
        throw new Error(msg);
      }

      const rpcPayload = (data ?? {}) as {
        storage_path?: string;
        cleanup_id?: string;
        affected_transaction_count?: number;
      };
      const storagePath = rpcPayload.storage_path || doc.storage_path;
      const cleanupId = rpcPayload.cleanup_id;
      let storageCleanupError: string | null = null;

      if (storagePath) {
        const { error: storageErr } = await supabase.storage
          .from('financial-documents')
          .remove([storagePath]);
        if (storageErr) {
          storageCleanupError = storageErr.message;
        }
      }

      if (cleanupId) {
        try {
          await supabase.rpc('mark_storage_cleanup_completed', {
            p_cleanup_id: cleanupId,
            p_error_message: storageCleanupError,
          });
        } catch {
          // Best-effort finalizer
        }
      }

      await onRefreshLiveWorkspace();

      if (storageCleanupError) {
        pushToast(
          'warning',
          t('documentsPage.toasts.deleteStorageQueuedTitle'),
          t('documentsPage.toasts.deleteStorageQueuedDesc', { error: storageCleanupError }),
        );
      } else {
        const affectedCount = rpcPayload.affected_transaction_count ?? 0;
        const detail =
          affectedCount > 0
            ? linkedTxAction === 'delete_linked_recorded'
              ? t('documentsPage.toasts.deleteSuccessWithTxDesc', { count: affectedCount })
              : t('documentsPage.toasts.deleteSuccessKeptTxDesc', { count: affectedCount })
            : t('documentsPage.toasts.deleteSuccessOnlyDesc');
        pushToast('success', t('documentsPage.toasts.deleteSuccessTitle'), detail);
      }
      return;
    }

    // Demo Mode: enforce identical server-side guards
    if (doc.client_id !== currentUser.id) {
      throw new Error(t('documentsPage.toasts.deletePermissionError'));
    }
    if (doc.status === 'Confirmed') {
      throw new Error(t('documentsPage.toasts.deleteCpaError'));
    }
    if (doc.status === 'Processing') {
      throw new Error(t('documentsPage.toasts.deleteProcessingError'));
    }

    const existingExt = extractions.find((e) => e.document_id === doc.id);
    if (existingExt?.reviewed_at || existingExt?.confirmed_transaction_id) {
      throw new Error(t('documentsPage.toasts.deleteAdminReviewedError'));
    }

    const linkedTxs = transactions.filter(
      (tItem) => tItem.receipt_document_id === doc.id && tItem.client_id === doc.client_id,
    );
    if (linkedTxs.some((tItem) => tItem.status === 'verified')) {
      throw new Error(t('documentsPage.toasts.deleteCpaTxError'));
    }

    const linkedRecordedIds = new Set(
      linkedTxs.filter((tItem) => tItem.status === 'recorded').map((tItem) => tItem.id),
    );
    if (linkedRecordedIds.size > 0) {
      if (linkedTxAction === 'delete_linked_recorded') {
        setTransactions((prev) => prev.filter((tItem) => !linkedRecordedIds.has(tItem.id)));
      } else {
        setTransactions((prev) =>
          prev.map((tItem) =>
            linkedRecordedIds.has(tItem.id) ? { ...tItem, receipt_document_id: null } : tItem,
          ),
        );
      }
    }

    setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
    setExtractions((prev) => prev.filter((e) => e.document_id !== doc.id));

    await appendAudit(
      'document_deleted',
      'document',
      doc.client_id,
      {
        file_name: doc.file_name,
        document_type: doc.document_type,
        previous_status: doc.status,
        linked_tx_action: linkedTxAction,
        affected_transaction_count: linkedRecordedIds.size,
      },
      doc.id,
    );

    const detail =
      linkedRecordedIds.size > 0
        ? linkedTxAction === 'delete_linked_recorded'
          ? t('documentsPage.toasts.deleteSuccessWithTxDesc', { count: linkedRecordedIds.size })
          : t('documentsPage.toasts.deleteSuccessKeptTxDesc', { count: linkedRecordedIds.size })
        : t('documentsPage.toasts.deleteSuccessOnlyDesc');
    pushToast('success', t('documentsPage.toasts.deleteSuccessTitle'), detail);
  };

  return (
    <div className="space-y-6">
      <PageHeader title={t('documentsPage.title')} />

      <DocumentsView
        mode={mode}
        documents={documents}
        extractions={extractions}
        transactions={transactions}
        statementImports={statementImports}
        bankStatementImportReady={bankStatementImportReady}
        onUploadDocument={handleUploadDocument}
        onRunExtraction={onRunExtraction}
        onImportBankStatementTransactions={handleImportBankStatementTransactions}
        onConfirmExtraction={onConfirmExtraction}
        onRecordInvoicePayment={handleRecordInvoicePayment}
        onReconcileInvoice={handleReconcileInvoice}
        onUpdateConfirmedDocument={handleUpdateConfirmedDocument}
        onDeleteDocument={handleDeleteDocument}
        onNavigateToTransactions={onNavigateToTransactions}
      />
    </div>
  );
}

export default Documents;
