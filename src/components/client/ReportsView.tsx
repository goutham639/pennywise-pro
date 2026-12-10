import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import type { Transaction, UserProfile } from '../../types';
import {
  calculateCategoryBreakdown,
  calculateFinancialSummary,
  calculateMonthlySeries,
  filterTransactionsByYearAndPeriod,
  formatMoney,
  formatDisplayName,
  formatShortDate,
  getTodayIsoDate,
  isDeductionCreditTransaction,
  getCleanTransactionsWithoutDuplicates,
} from '../../utils/finance';
import { PageActionsSlot } from '../layout/TopBarContext';
import { EmptyState } from '../shared/UiPrimitives';

interface ReportsViewProps {
  profile: UserProfile;
  transactions: Transaction[];
  initialTaxYear?: string;
  initialPeriodFilter?: string;
  initialCustomStart?: string;
  initialCustomEnd?: string;
  filterResetKey?: number;
  onExportStateChange?: (state: { transactions: Transaction[]; fileTag: string }) => void;
  onPdfDataReady?: (data: {
    taxYearFilter: string;
    activePeriodSummary: string;
    summary: ReturnType<typeof calculateFinancialSummary>;
    reportTab: ReportTab;
    cleanVerifiedTransactions: Transaction[];
    monthlySeries: ReturnType<typeof calculateMonthlySeries>;
    annualGroups: Array<{ year: string; count: number; verifiedIncome: number; verifiedExpenses: number; verifiedIncomeMinusExpenses: number }>;
    expenseCategories: ReturnType<typeof calculateCategoryBreakdown>;
    incomeCategories: ReturnType<typeof calculateCategoryBreakdown>;
    deductionCategories: ReturnType<typeof calculateCategoryBreakdown>;
  }) => void;
}

type ReportTab = 'monthly' | 'annual' | 'categories' | 'history';

export function ReportsView({
  profile,
  transactions,
  initialTaxYear,
  initialPeriodFilter,
  initialCustomStart,
  initialCustomEnd,
  filterResetKey,
  onExportStateChange,
  onPdfDataReady,
}: ReportsViewProps) {
  const { t, i18n } = useTranslation();
  const defaultTaxYear = String(profile.preferred_tax_year || 2026);
  const [reportTab, setReportTab] = useState<ReportTab>('monthly');
  const [taxYearFilter, setTaxYearFilter] = useState<string>(initialTaxYear || defaultTaxYear);
  const [periodFilter, setPeriodFilter] = useState<string>(initialPeriodFilter || 'full');
  const [customStart, setCustomStart] = useState<string>(initialCustomStart || `${defaultTaxYear}-01-01`);
  const [customEnd, setCustomEnd] = useState<string>(initialCustomEnd || `${defaultTaxYear}-12-31`);

  useEffect(() => {
    setTaxYearFilter(initialTaxYear || defaultTaxYear);
    setPeriodFilter(initialPeriodFilter || 'full');
    if (initialCustomStart) setCustomStart(initialCustomStart);
    if (initialCustomEnd) setCustomEnd(initialCustomEnd);
  }, [initialTaxYear, initialPeriodFilter, initialCustomStart, initialCustomEnd, filterResetKey, defaultTaxYear]);

  const clientTransactions = useMemo(
    () => transactions.filter((t) => t.client_id === profile.id),
    [transactions, profile.id],
  );

  const availableTaxYears = useMemo(() => {
    const years = new Set<string>(['2026', '2025', defaultTaxYear]);
    if (taxYearFilter !== 'all') years.add(taxYearFilter);
    for (const tx of clientTransactions) {
      const yr = tx.transaction_date.slice(0, 4);
      if (/^\d{4}$/.test(yr)) years.add(yr);
    }
    return [...Array.from(years).sort((a, b) => b.localeCompare(a)), 'all'];
  }, [clientTransactions, defaultTaxYear, taxYearFilter]);

  const dateScopedAll = useMemo(
    () =>
      filterTransactionsByYearAndPeriod(
        clientTransactions,
        taxYearFilter,
        periodFilter,
        customStart || undefined,
        customEnd || undefined,
      ),
    [clientTransactions, taxYearFilter, periodFilter, customStart, customEnd],
  );

  const verifiedTransactions = useMemo(
    () => dateScopedAll.filter((t) => t.status === 'verified'),
    [dateScopedAll],
  );
  const unverifiedCount = dateScopedAll.length - verifiedTransactions.length;

  const cleanVerifiedTransactions = useMemo(
    () => getCleanTransactionsWithoutDuplicates(verifiedTransactions),
    [verifiedTransactions],
  );

  const activePeriodSummary = useMemo(() => {
    if (periodFilter === 'custom') {
      return t('reportsPdf.customRange', {
        start: customStart ? formatShortDate(customStart) : t('reportsPdf.start'),
        end: customEnd ? formatShortDate(customEnd) : t('reportsPdf.present'),
      });
    }
    const yr = taxYearFilter === 'all' ? t('reportsView.allYears') : t('reportsView.taxYear', { year: taxYearFilter });
    const periodMap: Record<string, string> = {
      full: t('reportsView.periods.full'),
      q1: t('reportsView.periods.q1'),
      q2: t('reportsView.periods.q2'),
      q3: t('reportsView.periods.q3'),
      q4: t('reportsView.periods.q4'),
    };
    return `${yr} · ${periodMap[periodFilter] ?? t('reportsView.periods.full')}`;
  }, [taxYearFilter, periodFilter, customStart, customEnd, t]);

  const exportFileTag = useMemo(() => {
    if (periodFilter === 'custom') {
      return `custom_${customStart || 'start'}_${customEnd || 'end'}`;
    }
    return `${taxYearFilter}_${periodFilter}`;
  }, [taxYearFilter, periodFilter, customStart, customEnd]);

  const summary = useMemo(() => calculateFinancialSummary(cleanVerifiedTransactions), [cleanVerifiedTransactions]);
  const monthlySeries = useMemo(() => calculateMonthlySeries(cleanVerifiedTransactions), [cleanVerifiedTransactions]);
  const expenseCategories = useMemo(
    () => calculateCategoryBreakdown(cleanVerifiedTransactions, 'expense'),
    [cleanVerifiedTransactions],
  );
  const incomeCategories = useMemo(
    () => calculateCategoryBreakdown(cleanVerifiedTransactions, 'income'),
    [cleanVerifiedTransactions],
  );
  const deductionCategories = useMemo(
    () => calculateCategoryBreakdown(cleanVerifiedTransactions, 'deduction'),
    [cleanVerifiedTransactions],
  );

  const annualGroups = useMemo(() => {
    const byYear = new Map<string, Transaction[]>();
    for (const tx of cleanVerifiedTransactions) {
      const year = tx.transaction_date.slice(0, 4);
      const arr = byYear.get(year) ?? [];
      arr.push(tx);
      byYear.set(year, arr);
    }
    return Array.from(byYear.entries())
      .sort(([a], [b]) => b.localeCompare(a))
      .map(([year, list]) => ({
        year,
        count: list.length,
        ...calculateFinancialSummary(list),
      }));
  }, [cleanVerifiedTransactions]);

  useEffect(() => {
    onExportStateChange?.({ transactions: cleanVerifiedTransactions, fileTag: exportFileTag });
    onPdfDataReady?.({
      taxYearFilter,
      activePeriodSummary,
      summary,
      reportTab,
      cleanVerifiedTransactions,
      monthlySeries,
      annualGroups,
      expenseCategories,
      incomeCategories,
      deductionCategories,
    });
  }, [
    cleanVerifiedTransactions,
    exportFileTag,
    onExportStateChange,
    onPdfDataReady,
    taxYearFilter,
    activePeriodSummary,
    summary,
    reportTab,
    monthlySeries,
    annualGroups,
    expenseCategories,
    incomeCategories,
    deductionCategories,
  ]);

  return (
    <div className="space-y-6">
      {/* Filters & Report Section Tabs */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-2xl border border-[#E6E2D8]/90 bg-gradient-to-b from-white to-[#FAF8F3] p-1 shadow-[0_6px_20px_-8px_rgba(23,61,53,0.10)] dark:border-[#243E37] dark:from-[#162924] dark:to-[#12221E] dark:shadow-[0_6px_20px_-8px_rgba(0,0,0,0.4)]">
          {(
            [
              { id: 'monthly', label: t('reportsView.tabs.monthly') },
              { id: 'annual', label: t('reportsView.tabs.annual') },
              { id: 'categories', label: t('reportsView.tabs.categories') },
              { id: 'history', label: t('reportsView.tabs.history') },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setReportTab(item.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-medium transition-all duration-150 whitespace-nowrap shrink-0 ${
                reportTab === item.id
                  ? 'bg-gradient-to-b from-[#1D4B41] to-[#173D35] text-white shadow-[0_4px_12px_-4px_rgba(23,61,53,0.45)] dark:from-[#2F7867] dark:to-[#266254]'
                  : 'text-[#56615C] hover:bg-[#F3EFE6]/70 hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:bg-[#1B332D] dark:hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label={t('reportsView.filters.taxYearAria')}
            value={taxYearFilter}
            onChange={(e) => {
              setTaxYearFilter(e.target.value);
              if (periodFilter === 'custom') setPeriodFilter('full');
            }}
            disabled={periodFilter === 'custom'}
            className="rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-xs text-[#323C37] disabled:opacity-50 dark:border-[#29443C] dark:bg-[#132420] dark:text-[#E5ECE8]"
          >
            {availableTaxYears.map((yr) => (
              <option key={yr} value={yr}>
                {yr === 'all'
                  ? t('reportsView.allYears')
                  : t('reportsView.taxYear', { year: yr })}
              </option>
            ))}
          </select>

          <select
            aria-label={t('reportsView.filters.periodAria')}
            value={periodFilter}
            onChange={(e) => setPeriodFilter(e.target.value)}
            className="rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-xs text-[#323C37] dark:border-[#29443C] dark:bg-[#132420] dark:text-[#E5ECE8]"
          >
            <option value="full">{t('reportsView.periods.full')}</option>
            <option value="q1">{t('reportsView.periods.q1')}</option>
            <option value="q2">{t('reportsView.periods.q2')}</option>
            <option value="q3">{t('reportsView.periods.q3')}</option>
            <option value="q4">{t('reportsView.periods.q4')}</option>
            <option value="custom">{t('reportsView.periods.custom')}</option>
          </select>

          {periodFilter === 'custom' && (
            <>
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="rounded-xl border border-[#DDD8CE] bg-white px-2.5 py-1.5 tabular-nums text-xs dark:border-[#29443C] dark:bg-[#132420]"
              />
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="rounded-xl border border-[#DDD8CE] bg-white px-2.5 py-1.5 tabular-nums text-xs dark:border-[#29443C] dark:bg-[#132420]"
              />
            </>
          )}
        </div>

        <PageActionsSlot />
      </div>

      {/* Unverified Records Exclusion Banner */}
      {unverifiedCount > 0 && (
        <div className="flex items-start gap-2.5 rounded-[24px] border border-[#DFC484]/85 bg-gradient-to-br from-[#FBF2DA] via-[#FCF7E8] to-[#FEFBF3] p-4 text-xs text-[#6B5018] shadow-[0_10px_24px_-12px_rgba(154,113,36,0.16)] dark:border-[#5D4E29] dark:from-[#302815] dark:via-[#252013] dark:to-[#1D1A12] dark:text-[#E6CC90]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#A06218] dark:text-[#D9B66F]" />
          <p>
            <strong>{unverifiedCount}</strong>{' '}
            {t('reportsView.unverifiedBanner', {
              count: unverifiedCount,
              plural: unverifiedCount === 1 ? '' : 's',
              isAre: unverifiedCount === 1 ? 'is' : 'are',
            })}
          </p>
        </div>
      )}

      {/* Report Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="relative overflow-hidden rounded-[24px] border border-[#9FCAB4] bg-gradient-to-br from-[#D5ECE0] via-[#E5F4EC] to-[#F3FAF6] p-5 shadow-[0_12px_28px_-10px_rgba(23,61,53,0.18),0_3px_10px_-3px_rgba(23,61,53,0.08)] dark:border-[#2E5E4E] dark:from-[#163B30] dark:via-[#143028] dark:to-[#102620] dark:shadow-[0_14px_34px_-10px_rgba(0,0,0,0.5),0_4px_12px_-4px_rgba(0,0,0,0.3)]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#1D4A3E] dark:text-[#B9D9CB]">
              {t('reportsView.verifiedIncome')}
            </p>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#173D35] text-[#ECF8F2] shadow-[0_4px_12px_-2px_rgba(23,61,53,0.38)] ring-4 ring-[#173D35]/10 dark:bg-[#236350] dark:text-[#D8FAEA] dark:ring-[#7CD4B2]/15">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 truncate tabular-nums text-2xl font-bold tracking-tight text-[#11332B] dark:text-[#96E6C6]">
            {formatMoney(summary.verifiedIncome)}
          </p>
        </div>

        <div className="relative overflow-hidden rounded-[24px] border border-[#E6B19E] bg-gradient-to-br from-[#F9DDD2] via-[#FBEAE3] to-[#FEF5F1] p-5 shadow-[0_12px_28px_-10px_rgba(184,87,66,0.18),0_3px_10px_-3px_rgba(184,87,66,0.08)] dark:border-[#5D3930] dark:from-[#38211C] dark:via-[#2C1C19] dark:to-[#211816] dark:shadow-[0_14px_34px_-10px_rgba(0,0,0,0.5),0_4px_12px_-4px_rgba(0,0,0,0.3)]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#6E3426] dark:text-[#E8BDB0]">
              {t('reportsView.verifiedExpenses')}
            </p>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#B84E38] text-[#FFF4F0] shadow-[0_4px_12px_-2px_rgba(184,78,56,0.38)] ring-4 ring-[#B84E38]/12 dark:bg-[#9C4230] dark:text-[#FFE2D8] dark:ring-[#F4A28C]/15">
              <TrendingDown className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 truncate tabular-nums text-2xl font-bold tracking-tight text-[#4D2016] dark:text-[#F9D5CA]">
            {formatMoney(summary.verifiedExpenses)}
          </p>
        </div>

        <div className="relative overflow-hidden rounded-[24px] border border-[#DFC484] bg-gradient-to-br from-[#F4E4BC] via-[#F9EED2] to-[#FDF8EB] p-5 shadow-[0_12px_28px_-10px_rgba(154,113,36,0.18),0_3px_10px_-3px_rgba(154,113,36,0.08)] dark:border-[#5D4E29] dark:from-[#342C16] dark:via-[#292415] dark:to-[#1F1D14] dark:shadow-[0_14px_34px_-10px_rgba(0,0,0,0.5),0_4px_12px_-4px_rgba(0,0,0,0.3)]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#634813] dark:text-[#E6CF99]">
              {t('reportsView.verifiedIncomeMinusExpenses')}
            </p>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#9A6E1C] text-[#FFF9EC] shadow-[0_4px_12px_-2px_rgba(154,110,28,0.38)] ring-4 ring-[#9A6E1C]/12 dark:bg-[#8A621B] dark:text-[#FFF0CE] dark:ring-[#D9B66F]/15">
              <Wallet className="h-4 w-4" />
            </span>
          </div>
          <p
            className={`mt-3 truncate tabular-nums text-2xl font-bold tracking-tight ${
              summary.verifiedIncomeMinusExpenses < 0
                ? 'text-[#A8322C] dark:text-[#F69D85]'
                : 'text-[#173D35] dark:text-[#E8C97E]'
            }`}
          >
            {formatMoney(summary.verifiedIncomeMinusExpenses)}
          </p>
          <p className="mt-1 text-[11px] text-[#7A5E22] dark:text-[#CBB57E]">
            {t('reportsView.differenceNote')}
          </p>
        </div>
      </div>

      {/* Tab Content */}
      {cleanVerifiedTransactions.length === 0 ? (
        <EmptyState
          pennyMood="thinking"
          title={t('reportsView.noVerified')}
          description={t('reportsView.noVerifiedDesc')}
        />
      ) : (
        <div className="overflow-hidden rounded-[24px] border border-[#E6E2D8]/85 bg-gradient-to-b from-white via-[#FDFCF9] to-[#F8F5ED]/75 shadow-[0_12px_32px_-12px_rgba(23,61,53,0.10),0_2px_10px_-2px_rgba(23,61,53,0.04)] dark:border-[#223A34] dark:from-[#162924] dark:via-[#132420] dark:to-[#0F1E1A] dark:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.42),0_4px_12px_-4px_rgba(0,0,0,0.24)]">
          {reportTab === 'monthly' && (
            <div className="overflow-x-auto">
              <div className="border-b border-[#EFECE3] px-6 py-4 dark:border-[#1E352F]">
                <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                  {t('reportsView.monthlyTitle')}
                </h2>
              </div>
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#EFECE3] text-xs font-medium text-[#6B7671] dark:border-[#1E352F] dark:text-[#9AA9A2]">
                    <th className="px-6 py-3">{t('reportsView.columns.month')}</th>
                    <th className="px-4 py-3 text-right">{t('reportsView.verifiedIncome')}</th>
                    <th className="px-4 py-3 text-right">{t('reportsView.verifiedExpenses')}</th>
                    <th className="px-6 py-3 text-right">{t('reportsView.verifiedIncomeMinusExpenses')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2EFE8] dark:divide-[#1B312B]">
                  {monthlySeries.map((row) => (
                    <tr key={row.monthKey}>
                      <td className="px-6 py-3.5 font-medium text-[#1E2421] dark:text-[#F4F2EC]">{row.label}</td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-[#1E6B52] dark:text-[#7CD4B2]">
                        {formatMoney(row.income)}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-[#323C37] dark:text-[#C5D2CB]">
                        {formatMoney(row.expenses)}
                      </td>
                      <td className="px-6 py-3.5 text-right tabular-nums font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                        {formatMoney(row.difference)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {reportTab === 'annual' && (
            <div className="overflow-x-auto">
              <div className="border-b border-[#EFECE3] px-6 py-4 dark:border-[#1E352F]">
                <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                  {t('reportsView.annualTitle')}
                </h2>
              </div>
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#EFECE3] text-xs font-medium text-[#6B7671] dark:border-[#1E352F] dark:text-[#9AA9A2]">
                    <th className="px-6 py-3">{t('reportsView.columns.year')}</th>
                    <th className="px-4 py-3 text-right">{t('reportsView.columns.entries')}</th>
                    <th className="px-4 py-3 text-right">{t('reportsView.verifiedIncome')}</th>
                    <th className="px-4 py-3 text-right">{t('reportsView.verifiedExpenses')}</th>
                    <th className="px-6 py-3 text-right">{t('reportsView.verifiedIncomeMinusExpenses')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2EFE8] dark:divide-[#1B312B]">
                  {annualGroups.map((row) => (
                    <tr key={row.year}>
                      <td className="px-6 py-3.5 tabular-nums font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
                        {row.year}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-[#56615C] dark:text-[#A5B9A5]">
                        {row.count}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-[#1E6B52] dark:text-[#7CD4B2]">
                        {formatMoney(row.verifiedIncome)}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-[#323C37] dark:text-[#C5D2CB]">
                        {formatMoney(row.verifiedExpenses)}
                      </td>
                      <td className="px-6 py-3.5 text-right tabular-nums font-semibold text-[#173D35] dark:text-[#D9B66F]">
                        {formatMoney(row.verifiedIncomeMinusExpenses)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {reportTab === 'categories' && (
            <div className="grid grid-cols-1 divide-y divide-[#EFECE3] lg:grid-cols-2 lg:divide-x lg:divide-y-0 dark:divide-[#1E352F]">
              <div className="p-6">
                <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                  {t('reportsView.expenseCategories')}
                </h2>
                <table className="mt-4 w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#EFECE3] text-xs text-[#6B7671] dark:border-[#1E352F] dark:text-[#9AA9A2]">
                      <th className="pb-2">{t('reportsView.columns.category')}</th>
                      <th className="pb-2 text-right">{t('reportsView.columns.count')}</th>
                      <th className="pb-2 text-right">{t('reportsView.columns.share')}</th>
                      <th className="pb-2 text-right">{t('reportsView.columns.total')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F2EFE8] dark:divide-[#1B312B]">
                    {expenseCategories.map((c) => (
                      <tr key={c.category}>
                        <td className="py-2.5 text-[#1E2421] dark:text-[#E5ECE8]">{t(`categories.${c.category}`, c.category)}</td>
                        <td className="py-2.5 text-right tabular-nums text-xs text-[#6B7671]">{c.count}</td>
                        <td className="py-2.5 text-right tabular-nums text-xs text-[#6B7671]">
                          {c.percentage}%
                        </td>
                        <td className="py-2.5 text-right tabular-nums font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                          {formatMoney(c.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="p-6">
                <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                  {t('reportsView.incomeCategories')}
                </h2>
                <table className="mt-4 w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#EFECE3] text-xs text-[#6B7671] dark:border-[#1E352F] dark:text-[#9AA9A2]">
                      <th className="pb-2">{t('reportsView.columns.category')}</th>
                      <th className="pb-2 text-right">{t('reportsView.columns.count')}</th>
                      <th className="pb-2 text-right">{t('reportsView.columns.share')}</th>
                      <th className="pb-2 text-right">{t('reportsView.columns.total')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F2EFE8] dark:divide-[#1B312B]">
                    {incomeCategories.map((c) => (
                      <tr key={c.category}>
                        <td className="py-2.5 text-[#1E2421] dark:text-[#E5ECE8]">{t(`categories.${c.category}`, c.category)}</td>
                        <td className="py-2.5 text-right tabular-nums text-xs text-[#6B7671]">{c.count}</td>
                        <td className="py-2.5 text-right tabular-nums text-xs text-[#6B7671]">
                          {c.percentage}%
                        </td>
                        <td className="py-2.5 text-right tabular-nums font-medium text-[#1E6B52] dark:text-[#7CD4B2]">
                          {formatMoney(c.total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {deductionCategories.length > 0 && (
                <div className="border-t border-[#EFECE3] p-6 lg:col-span-2 lg:border-l-0 dark:border-[#1E352F]">
                  <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                    {t('reportsView.deductionCategories')}
                  </h2>
                  <table className="mt-4 w-full text-left text-sm">
                    <thead>
                      <tr className="border-b border-[#EFECE3] text-xs text-[#6B7671] dark:border-[#1E352F] dark:text-[#9AA9A2]">
                        <th className="pb-2">{t('reportsView.columns.category')}</th>
                        <th className="pb-2 text-right">{t('reportsView.columns.count')}</th>
                        <th className="pb-2 text-right">{t('reportsView.columns.share')}</th>
                        <th className="pb-2 text-right">{t('reportsView.columns.total')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F2EFE8] dark:divide-[#1B312B]">
                      {deductionCategories.map((c) => (
                        <tr key={c.category}>
                          <td className="py-2.5 text-[#1E2421] dark:text-[#E5ECE8]">{t(`categories.${c.category}`, c.category)}</td>
                          <td className="py-2.5 text-right tabular-nums text-xs text-[#6B7671]">{c.count}</td>
                          <td className="py-2.5 text-right tabular-nums text-xs text-[#6B7671]">
                            {c.percentage}%
                          </td>
                          <td className="py-2.5 text-right tabular-nums font-medium text-[#173D35] dark:text-[#8FD9B8]">
                            {formatMoney(c.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {reportTab === 'history' && (
            <div className="overflow-x-auto">
              <div className="border-b border-[#EFECE3] px-6 py-4 dark:border-[#1E352F]">
                <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                  {t('reportsView.historyTitle', { count: cleanVerifiedTransactions.length })}
                </h2>
              </div>
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-[#EFECE3] text-xs font-medium text-[#6B7671] dark:border-[#1E352F] dark:text-[#9AA9A2]">
                    <th className="px-6 py-3">{t('reportsView.columns.date')}</th>
                    <th className="px-4 py-3">{t('reportsView.columns.type')}</th>
                    <th className="px-4 py-3">{t('reportsView.columns.merchant')}</th>
                    <th className="px-4 py-3">{t('reportsView.columns.category')}</th>
                    <th className="px-6 py-3 text-right">{t('reportsView.columns.amount')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2EFE8] dark:divide-[#1B312B]">
                  {cleanVerifiedTransactions.map((tx) => (
                    <tr key={tx.id}>
                      <td className="px-6 py-3 tabular-nums text-xs text-[#56615C] dark:text-[#A5B9A5]">
                        {formatShortDate(tx.transaction_date)}
                      </td>
                      <td className="px-4 py-3 text-xs capitalize text-[#3C4641] dark:text-[#C5D2CB]">
                        {isDeductionCreditTransaction(tx)
                          ? t('reportsView.types.deductions')
                          : tx.type === 'income'
                            ? t('reportsView.types.income')
                            : t('reportsView.types.expense')}
                      </td>
                      <td className="px-4 py-3 text-[#1E2421] dark:text-[#F4F2EC]">{tx.merchant}</td>
                      <td className="px-4 py-3 text-xs text-[#56615C] dark:text-[#A5B9A5]">{t(`categories.${tx.category}`, tx.category)}</td>
                      <td
                        className={`px-6 py-3 text-right tabular-nums font-medium ${
                          tx.type === 'income'
                            ? 'text-[#1E6B52] dark:text-[#7CD4B2]'
                            : 'text-[#1E2421] dark:text-[#F4F2EC]'
                        }`}
                      >
                        {tx.type === 'income' ? '+' : '-'}
                        {formatMoney(tx.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
