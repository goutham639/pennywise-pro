import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download, FileText } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { ReportsView } from '../components/client/ReportsView';
import { PageHeader } from '../components/shared/PageHeader';
import type { Transaction, UserProfile } from '../types';
import {
  exportTransactionsToCsv,
  formatCAD,
  formatDisplayName,
  formatShortDate,
  getTodayIsoDate,
} from '../utils/finance';
import type { MonthlySummaryPoint, CategoryBreakdownItem } from '../utils/finance';

export interface ReportsInitialFilters {
  taxYear?: string;
  period?: string;
  customStart?: string;
  customEnd?: string;
  nonce: number;
}

export interface ReportsPageProps {
  profile: UserProfile;
  transactions: Transaction[];
  initialFilters: ReportsInitialFilters | null;
}

export function Reports({ profile, transactions, initialFilters }: ReportsPageProps) {
  const { t } = useTranslation();
  const [exportState, setExportState] = useState<{
    transactions: Transaction[];
    fileTag: string;
  }>({ transactions: [], fileTag: 'all' });

  const [pdfPayload, setPdfPayload] = useState<{
    taxYearFilter: string;
    activePeriodSummary: string;
    summary: { verifiedIncome: number; verifiedExpenses: number; verifiedIncomeMinusExpenses: number };
    reportTab: string;
    cleanVerifiedTransactions: Transaction[];
    monthlySeries: MonthlySummaryPoint[];
    annualGroups: Array<{ year: string; count: number; verifiedIncome: number; verifiedExpenses: number; verifiedIncomeMinusExpenses: number }>;
    expenseCategories: CategoryBreakdownItem[];
    incomeCategories: CategoryBreakdownItem[];
    deductionCategories: CategoryBreakdownItem[];
  } | null>(null);

  const handleDownloadPdf = () => {
    if (!pdfPayload) return;
    const doc = new jsPDF();
    const clientSlug = (profile.full_name || profile.email || 'client').toLowerCase().replace(/[^a-z0-9]/g, '_');
    const yearSlug = pdfPayload.taxYearFilter || '2026';
    const filename = `pennywise-report-${clientSlug}-${yearSlug}.pdf`;

    // Header
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(23, 61, 53); // #173D35
    doc.text('PennyWise Pro — Financial Report', 14, 20);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(86, 97, 92);
    const clientName = formatDisplayName(profile.full_name, profile.email);
    doc.text(`Client: ${clientName} (${profile.province})`, 14, 28);
    doc.text(`Period: ${pdfPayload.activePeriodSummary} · Generated: ${formatShortDate(getTodayIsoDate())}`, 14, 34);

    // Summary figures
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(23, 61, 53);
    doc.text('Summary Figures (Verified Only)', 14, 46);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(30, 36, 33);
    doc.text(`Verified Income: ${formatCAD(pdfPayload.summary.verifiedIncome)}`, 14, 53);
    doc.text(`Verified Expenses: ${formatCAD(pdfPayload.summary.verifiedExpenses)}`, 75, 53);
    doc.text(`Income Minus Expenses: ${formatCAD(pdfPayload.summary.verifiedIncomeMinusExpenses)}`, 135, 53);

    const startY = 62;

    if (pdfPayload.reportTab === 'monthly') {
      autoTable(doc, {
        startY,
        head: [['Month', 'Verified Income', 'Verified Expenses', 'Income Minus Expenses']],
        body: pdfPayload.monthlySeries.map((row) => [
          row.label,
          formatCAD(row.income),
          formatCAD(row.expenses),
          formatCAD(row.difference),
        ]),
        theme: 'grid',
        headStyles: { fillColor: [23, 61, 53] },
      });
    } else if (pdfPayload.reportTab === 'annual') {
      autoTable(doc, {
        startY,
        head: [['Calendar Year', 'Verified Entries', 'Verified Income', 'Verified Expenses', 'Income Minus Expenses']],
        body: pdfPayload.annualGroups.map((row) => [
          row.year,
          row.count,
          formatCAD(row.verifiedIncome),
          formatCAD(row.verifiedExpenses),
          formatCAD(row.verifiedIncomeMinusExpenses),
        ]),
        theme: 'grid',
        headStyles: { fillColor: [23, 61, 53] },
      });
    } else if (pdfPayload.reportTab === 'categories') {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(23, 61, 53);
      doc.text('Verified Expense Categories', 14, startY);
      autoTable(doc, {
        startY: startY + 4,
        head: [['Category', 'Count', 'Share', 'Total (CAD)']],
        body: pdfPayload.expenseCategories.map((c) => [c.category, c.count, `${c.percentage}%`, formatCAD(c.total)]),
        theme: 'grid',
        headStyles: { fillColor: [23, 61, 53] },
      });

      let nextY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? (startY + 30);
      nextY += 10;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(23, 61, 53);
      doc.text('Verified Income Categories', 14, nextY);
      autoTable(doc, {
        startY: nextY + 4,
        head: [['Category', 'Count', 'Share', 'Total (CAD)']],
        body: pdfPayload.incomeCategories.map((c) => [c.category, c.count, `${c.percentage}%`, formatCAD(c.total)]),
        theme: 'grid',
        headStyles: { fillColor: [23, 61, 53] },
      });

      if (pdfPayload.deductionCategories.length > 0) {
        let dedY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? (nextY + 30);
        dedY += 10;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(23, 61, 53);
        doc.text('Verified Deductions & Credits', 14, dedY);
        autoTable(doc, {
          startY: dedY + 4,
          head: [['Category', 'Count', 'Share', 'Total (CAD)']],
          body: pdfPayload.deductionCategories.map((c) => [c.category, c.count, `${c.percentage}%`, formatCAD(c.total)]),
          theme: 'grid',
          headStyles: { fillColor: [23, 61, 53] },
        });
      }
    } else if (pdfPayload.reportTab === 'history') {
      autoTable(doc, {
        startY,
        head: [['Date', 'Type', 'Merchant', 'Category', 'Amount (CAD)']],
        body: pdfPayload.cleanVerifiedTransactions.map((tx) => [
          formatShortDate(tx.transaction_date),
          tx.type,
          tx.merchant,
          tx.category,
          `${tx.type === 'income' ? '+' : '-'}${formatCAD(tx.amount)}`,
        ]),
        theme: 'grid',
        headStyles: { fillColor: [23, 61, 53] },
      });
    }

    doc.save(filename);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('reportsPage.title')}
        actions={
          <>
            <button
              type="button"
              disabled={exportState.transactions.length === 0}
              onClick={() =>
                exportTransactionsToCsv(
                  exportState.transactions,
                  `pennywise_pro_verified_report_${exportState.fileTag}.csv`,
                )
              }
              className="inline-flex items-center gap-1.5 rounded-2xl border border-[#DDD8CE]/90 bg-gradient-to-b from-white to-[#FAF8F3] px-3.5 py-2 text-xs font-medium text-[#173D35] shadow-[0_6px_18px_-8px_rgba(23,61,53,0.12)] transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#EFECE3] hover:shadow-[0_10px_22px_-8px_rgba(23,61,53,0.16)] disabled:opacity-50 disabled:hover:translate-y-0 dark:border-[#2A443D] dark:from-[#172C26] dark:to-[#132420] dark:text-[#F4F2EC] dark:hover:bg-[#1F3A34] whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              {t('reportsPage.downloadCsv')}
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 rounded-2xl bg-gradient-to-b from-[#1D4B41] to-[#173D35] px-4 py-2 text-xs font-medium text-white shadow-[0_8px_20px_-8px_rgba(23,61,53,0.45)] transition-all duration-150 hover:-translate-y-0.5 hover:from-[#235A4E] hover:to-[#1C4A40] hover:shadow-[0_12px_24px_-8px_rgba(23,61,53,0.52)] dark:from-[#2E7564] dark:to-[#266254] dark:hover:from-[#368875] dark:hover:to-[#2D7362] whitespace-nowrap shrink-0"
            >
              <FileText className="h-3.5 w-3.5" />
              {t('reportsPage.downloadPdf')}
            </button>
          </>
        }
      />

      <ReportsView
        profile={profile}
        transactions={transactions}
        initialTaxYear={initialFilters?.taxYear}
        initialPeriodFilter={initialFilters?.period}
        initialCustomStart={initialFilters?.customStart}
        initialCustomEnd={initialFilters?.customEnd}
        filterResetKey={initialFilters?.nonce}
        onExportStateChange={setExportState}
        onPdfDataReady={setPdfPayload}
      />
    </div>
  );
}

export default Reports;
