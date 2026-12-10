import type { DocumentExtraction, DocumentType, FinancialDocument } from '../types';
import { formatCAD } from './finance';

export interface TaxDocumentChecklistCategory {
  id: string;
  title: string;
  description: string;
  statusDetail: string | null;
  defaultDocType: DocumentType;
  docs: FinancialDocument[];
  state: 'missing' | 'confirmed' | 'attention';
  confirmed: number;
  review: number;
}

export interface TaxDocumentChecklistSummary {
  items: TaxDocumentChecklistCategory[];
  totalCategories: number;
  confirmedCategoriesCount: number;
  uploadedCategoriesCount: number;
}

function summarizeCategoryStatus(docs: FinancialDocument[]) {
  if (docs.length === 0) return { state: 'missing' as const, confirmed: 0, review: 0 };
  const confirmed = docs.filter(
    (d) => d.status === 'Confirmed' || d.status === 'Client Confirmed',
  ).length;
  const review = docs.filter(
    (d) => d.status === 'Review Required' || d.status === 'Uploaded',
  ).length;
  if (confirmed > 0 && review === 0) return { state: 'confirmed' as const, confirmed, review };
  return { state: 'attention' as const, confirmed, review };
}

/**
 * Single shared calculation for Canadian tax document checklist categories and
 * confirmed category counts used by both Dashboard and Tax Center.
 */
export function calculateTaxDocumentChecklist(
  documents: FinancialDocument[],
  extractions: DocumentExtraction[] = [],
): TaxDocumentChecklistSummary {
  const t4Docs = documents.filter((d) => d.document_type === 't4');
  const receiptDocs = documents.filter((d) => d.document_type === 'receipt');
  const invoiceDocs = documents.filter((d) => d.document_type === 'invoice');
  const statementDocs = documents.filter((d) => d.document_type === 'statement');
  const deductionDocs = documents.filter((d) => {
    const hay = `${d.file_name} ${d.notes ?? ''}`.toLowerCase();
    return (
      hay.includes('rrsp') ||
      hay.includes('t2200') ||
      hay.includes('home office') ||
      hay.includes('medical') ||
      hay.includes('charity') ||
      hay.includes('noa')
    );
  });

  const t4Status = summarizeCategoryStatus(t4Docs);
  const receiptStatus = summarizeCategoryStatus(receiptDocs);
  const invoiceStatus = summarizeCategoryStatus(invoiceDocs);
  const statementStatus = summarizeCategoryStatus(statementDocs);
  const deductionStatus = summarizeCategoryStatus(deductionDocs);

  const t4TaxDeducted = extractions
    .filter((e) => t4Docs.some((d) => d.id === e.document_id) && e.suggested_tax_deducted)
    .reduce((sum, e) => sum + Number(e.suggested_tax_deducted ?? 0), 0);

  const items: TaxDocumentChecklistCategory[] = [
    {
      id: 'chk-t4',
      title: 'T4 Employment Income Slips',
      description: 'Upload employer T4 slips showing Box 14 income and Box 22 tax deducted.',
      statusDetail:
        t4Docs.length > 0
          ? `${t4Docs.length} slip${t4Docs.length === 1 ? '' : 's'} uploaded${
              t4TaxDeducted > 0
                ? ` · Box 22 tax deducted extracted: ${formatCAD(t4TaxDeducted)}`
                : ''
            }`
          : null,
      defaultDocType: 't4',
      docs: t4Docs,
      ...t4Status,
    },
    {
      id: 'chk-receipts',
      title: 'Deductible Expense Receipts',
      description: 'Keep itemized receipts for business, office, medical, or travel claims.',
      statusDetail:
        receiptDocs.length > 0
          ? `${receiptDocs.length} receipt${receiptDocs.length === 1 ? '' : 's'} in vault (${receiptStatus.confirmed} confirmed)`
          : null,
      defaultDocType: 'receipt',
      docs: receiptDocs,
      ...receiptStatus,
    },
    {
      id: 'chk-invoices',
      title: 'Invoices & Utility / Workspace Bills',
      description: 'Upload consulting invoices, internet/utility statements, or equipment bills.',
      statusDetail:
        invoiceDocs.length > 0
          ? `${invoiceDocs.length} invoice${invoiceDocs.length === 1 ? '' : 's'} uploaded (${invoiceStatus.confirmed} confirmed)`
          : null,
      defaultDocType: 'invoice',
      docs: invoiceDocs,
      ...invoiceStatus,
    },
    {
      id: 'chk-statements',
      title: 'Financial & Tax Statements',
      description: 'Optional bank, investment (T5/T3), or CRA Notice of Assessment statements.',
      statusDetail:
        statementDocs.length > 0
          ? `${statementDocs.length} statement${statementDocs.length === 1 ? '' : 's'} uploaded`
          : null,
      defaultDocType: 'statement',
      docs: statementDocs,
      ...statementStatus,
    },
    {
      id: 'chk-deductions',
      title: 'RRSP, Form T2200 & Credit Support',
      description: 'Upload official RRSP receipts, signed Form T2200, or charitable/medical receipts.',
      statusDetail:
        deductionDocs.length > 0
          ? `${deductionDocs.length} supporting document${deductionDocs.length === 1 ? '' : 's'} matched`
          : null,
      defaultDocType: 'other',
      docs: deductionDocs,
      ...deductionStatus,
    },
  ];

  const confirmedCategoriesCount = items.filter((item) => item.state === 'confirmed').length;
  const uploadedCategoriesCount = items.filter((item) => item.docs.length > 0).length;

  return {
    items,
    totalCategories: items.length,
    confirmedCategoriesCount,
    uploadedCategoriesCount,
  };
}
