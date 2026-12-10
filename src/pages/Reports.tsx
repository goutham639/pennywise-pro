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
  const { t, i18n } = useTranslation();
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

    // jsPDF's built-in Helvetica only covers WinAnsi characters, so French money uses
    // plain spaces instead of the narrow no-break space Intl puts in fr-CA amounts.
    const isFrench = (i18n.language || 'en').toLowerCase().startsWith('fr');
    const frMoney = new Intl.NumberFormat('fr-CA', { style: 'currency', currency: 'CAD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const money = (amount: number) => {
      const safe = Number.isFinite(amount) ? amount : 0;
      return isFrench ? frMoney.format(safe).replace(/[\u202f\u00a0]/g, ' ') : formatCAD(safe);
    };
    const pct = (value: number) => (isFrench ? `${String(value).replace('.', ',')} %` : `${value}%`);
    const categoryName = (category: string) => t(`categories.${category}`, category);
    const headStyles = { fillColor: [23, 61, 53] as [number, number, number] };
    const categoryHead = [[t('reportsPdf.category'), t('reportsPdf.count'), t('reportsPdf.share'), t('reportsPdf.totalCad')]];
    const categoryRows = (items: CategoryBreakdownItem[]) =>
      items.map((c) => [categoryName(c.category), c.count, pct(c.percentage), money(c.total)]);
    const sectionHeading = (text: string, y: number) => {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(23, 61, 53);
      doc.text(text, 14, y);
    };
    const lastTableY = (fallback: number) =>
      (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? fallback;

    // Header
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.setTextColor(23, 61, 53); // #173D35
    doc.text(t('reportsPdf.title'), 14, 20);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(86, 97, 92);
    const clientName = formatDisplayName(profile.full_name, profile.email);
    doc.text(t('reportsPdf.client', { name: clientName, province: profile.province }), 14, 28);
    doc.text(
      t('reportsPdf.periodLine', { period: pdfPayload.activePeriodSummary, date: formatShortDate(getTodayIsoDate()) }),
      14,
      34,
    );

    // Summary figures
    sectionHeading(t('reportsPdf.summaryHeading'), 46);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(30, 36, 33);
    doc.text(t('reportsPdf.labelValue', { label: t('reportsPdf.verifiedIncome'), value: money(pdfPayload.summary.verifiedIncome) }), 14, 53);
    doc.text(t('reportsPdf.labelValue', { label: t('reportsPdf.verifiedExpenses'), value: money(pdfPayload.summary.verifiedExpenses) }), 75, 53);
    doc.text(t('reportsPdf.labelValue', { label: t('reportsPdf.incomeMinusExpenses'), value: money(pdfPayload.summary.verifiedIncomeMinusExpenses) }), 135, 53);

    const startY = 62;

    if (pdfPayload.reportTab === 'monthly') {
      autoTable(doc, {
        startY,
        head: [[t('reportsPdf.month'), t('reportsPdf.verifiedIncome'), t('reportsPdf.verifiedExpenses'), t('reportsPdf.incomeMinusExpenses')]],
        body: pdfPayload.monthlySeries.map((row) => [row.label, money(row.income), money(row.expenses), money(row.difference)]),
        theme: 'grid',
        headStyles,
      });
    } else if (pdfPayload.reportTab === 'annual') {
      autoTable(doc, {
        startY,
        head: [[
          t('reportsPdf.calendarYear'),
          t('reportsPdf.verifiedEntries'),
          t('reportsPdf.verifiedIncome'),
          t('reportsPdf.verifiedExpenses'),
          t('reportsPdf.incomeMinusExpenses'),
        ]],
        body: pdfPayload.annualGroups.map((row) => [
          row.year,
          row.count,
          money(row.verifiedIncome),
          money(row.verifiedExpenses),
          money(row.verifiedIncomeMinusExpenses),
        ]),
        theme: 'grid',
        headStyles,
      });
    } else if (pdfPayload.reportTab === 'categories') {
      sectionHeading(t('reportsPdf.expenseCategories'), startY);
      autoTable(doc, {
        startY: startY + 4,
        head: categoryHead,
        body: categoryRows(pdfPayload.expenseCategories),
        theme: 'grid',
        headStyles,
      });

      const nextY = lastTableY(startY + 30) + 10;
      sectionHeading(t('reportsPdf.incomeCategories'), nextY);
      autoTable(doc, {
        startY: nextY + 4,
        head: categoryHead,
        body: categoryRows(pdfPayload.incomeCategories),
        theme: 'grid',
        headStyles,
      });

      if (pdfPayload.deductionCategories.length > 0) {
        const dedY = lastTableY(nextY + 30) + 10;
        sectionHeading(t('reportsPdf.deductionCategories'), dedY);
        autoTable(doc, {
          startY: dedY + 4,
          head: categoryHead,
          body: categoryRows(pdfPayload.deductionCategories),
          theme: 'grid',
          headStyles,
        });
      }
    } else if (pdfPayload.reportTab === 'history') {
      autoTable(doc, {
        startY,
        head: [[
          t('reportsPdf.date'),
          t('reportsPdf.type'),
          t('reportsPdf.merchant'),
          t('reportsPdf.category'),
          t('reportsPdf.amountCad'),
        ]],
        body: pdfPayload.cleanVerifiedTransactions.map((tx) => [
          formatShortDate(tx.transaction_date),
          t(`reportsPdf.types.${tx.type}`, tx.type),
          tx.merchant,
          categoryName(tx.category),
          `${tx.type === 'income' ? '+' : '-'}${money(tx.amount)}`,
        ]),
        theme: 'grid',
        headStyles,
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
