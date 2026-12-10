import React, { useEffect, useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  ChevronRight,
  Coins,
  FileText,
  Mail,
  Paperclip,
  Receipt,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import {
  DEDUCTION_CREDIT_CATEGORIES,
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
} from '../../data/craReferences';
import type {
  Appointment,
  ClientInquiry,
  FinancialDocument,
  Transaction,
  TransactionType,
  UserProfile,
} from '../../types';
import { useTranslation } from 'react-i18next';
import { PageActionsSlot } from '../layout/TopBarContext';
import {
  calculateCategoryBreakdown,
  calculateDashboardSummary,
  calculateMonthlySeries,
  calculateRangeSeries,
  formatDate,
  formatMerchantTitleCase,
  formatMoney,
  formatPercent,
  getCleanTransactionsWithoutDuplicates,
  isAppointmentPast,
  isDeductionCreditTransaction,
  translateCategory,
} from '../../utils/finance';
import { getUnreadTaxTeamReplies, markInquiryRepliesRead } from '../../utils/inquiryReadState';
import { calculateTaxDocumentChecklist } from '../../utils/taxDocuments';
import { KpiSparkline } from '../shared/KpiSparkline';
import { TaxYearSelector } from '../shared/TaxYearSelector';
import { EmptyState, StatusLabel } from '../shared/UiPrimitives';

interface ClientDashboardProps {
  profile: UserProfile;
  transactions: Transaction[];
  documents: FinancialDocument[];
  appointments: Appointment[];
  inquiries: ClientInquiry[];
  selectedTaxYear: number;
  availableTaxYears: number[];
  periodFilter: string;
  customStart: string;
  customEnd: string;
  openNewTxTrigger?: number;
  onSelectTaxYear: (year: number) => void;
  onPeriodFilterChange: (period: string) => void;
  onCustomStartChange: (date: string) => void;
  onCustomEndChange: (date: string) => void;
  onNavigate: (
    section: string,
    options?: {
      category?: string;
      type?: 'all' | TransactionType;
      taxYear?: string;
      period?: string;
      customStart?: string;
      customEnd?: string;
      prompt?: string;
    },
  ) => void;
  onSaveTransaction: (payload: {
    id?: string;
    type: TransactionType;
    amount: number;
    category: string;
    merchant: string;
    description: string;
    transaction_date: string;
    receipt_document_id: string | null;
  }) => Promise<void>;
}

const CHART_COLORS = [
  '#173D35',
  '#F4A28C',
  '#D9B66F',
  '#5D8C75',
  '#3A6B5E',
  '#C47D68',
  '#8C7B53',
];

const CHART_SWATCH_CLASSES = [
  'bg-[#173D35]',
  'bg-[#F4A28C]',
  'bg-[#D9B66F]',
  'bg-[#5D8C75]',
  'bg-[#3A6B5E]',
  'bg-[#C47D68]',
  'bg-[#8C7B53]',
];

export function ClientDashboard({
  profile,
  transactions,
  documents,
  appointments,
  inquiries,
  selectedTaxYear,
  availableTaxYears,
  periodFilter,
  customStart,
  customEnd,
  openNewTxTrigger,
  onSelectTaxYear,
  onPeriodFilterChange,
  onCustomStartChange,
  onCustomEndChange,
  onNavigate,
  onSaveTransaction,
}: ClientDashboardProps) {
  const { t } = useTranslation();
  const taxYear = String(selectedTaxYear);

  // Interactive category filter for Spending by Category + Recent Transactions
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);

  // Add Transaction modal (triggered by PageHeader button)
  const [txFormOpen, setTxFormOpen] = useState(false);
  const [txFormBucket, setTxFormBucket] = useState<'expense' | 'income' | 'deduction'>('expense');
  const [txFormAmount, setTxFormAmount] = useState('');
  const [txFormCategory, setTxFormCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [txFormMerchant, setTxFormMerchant] = useState('');
  const [txFormDescription, setTxFormDescription] = useState('');
  const [txFormDate, setTxFormDate] = useState(new Date().toISOString().slice(0, 10));
  const [txFormDocId, setTxFormDocId] = useState('');
  const [txFormError, setTxFormError] = useState<string | null>(null);
  const [txSaving, setTxSaving] = useState(false);

  // Net Cash Flow breakdown modal
  const [cashFlowModalOpen, setCashFlowModalOpen] = useState(false);

  useEffect(() => {
    if (!cashFlowModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCashFlowModalOpen(false);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [cashFlowModalOpen]);

  const dashboardSnapshot = useMemo(
    () =>
      calculateDashboardSummary(transactions, {
        taxYear: selectedTaxYear,
        period: periodFilter,
        customStart,
        customEnd,
      }),
    [transactions, selectedTaxYear, periodFilter, customStart, customEnd],
  );

  const filteredTransactions = dashboardSnapshot.filteredTransactions;
  const summary = dashboardSnapshot.summary;
  const activePeriodLabel = dashboardSnapshot.periodLabel;

  const categoryData = useMemo(
    () => calculateCategoryBreakdown(filteredTransactions, 'expense'),
    [filteredTransactions],
  );

  const incomeCategoryData = useMemo(
    () => calculateCategoryBreakdown(filteredTransactions, 'income'),
    [filteredTransactions],
  );

  const incomeEntryCount = useMemo(
    () => filteredTransactions.filter((t) => t.type === 'income').length,
    [filteredTransactions],
  );

  const expenseEntryCount = useMemo(
    () =>
      filteredTransactions.filter((t) => t.type === 'expense' && !isDeductionCreditTransaction(t))
        .length,
    [filteredTransactions],
  );

  const savingsRatePct = useMemo(() => {
    if (summary.totalIncome <= 0) return null;
    return Number(((summary.incomeMinusExpenses / summary.totalIncome) * 100).toFixed(1));
  }, [summary.incomeMinusExpenses, summary.totalIncome]);

  // Real-data trend series strictly derived from existing filtered transactions for KPI sparklines & cash flow curve
  const trendSeries = useMemo(() => {
    const clean = getCleanTransactionsWithoutDuplicates(filteredTransactions);
    const monthly = calculateMonthlySeries(clean);
    if (monthly.length >= 2) return monthly;
    const daily = calculateRangeSeries(clean, '1M');
    return daily.length >= 2 ? daily : monthly;
  }, [filteredTransactions]);

  const incomeSparklineData = useMemo(
    () => trendSeries.map((pt) => ({ label: pt.label, value: pt.income })),
    [trendSeries],
  );

  const expenseSparklineData = useMemo(
    () => trendSeries.map((pt) => ({ label: pt.label, value: pt.expenses })),
    [trendSeries],
  );

  const netCashFlowSparklineData = useMemo(
    () => trendSeries.map((pt) => ({ label: pt.label, value: pt.difference })),
    [trendSeries],
  );

  const navigateToFilteredTransactions = (
    type?: 'all' | TransactionType,
    category?: string | null,
  ) => {
    onNavigate('transactions', {
      type: type && type !== 'all' ? type : undefined,
      category: category || undefined,
      taxYear,
      period: periodFilter,
      customStart: periodFilter === 'custom' ? customStart : undefined,
      customEnd: periodFilter === 'custom' ? customEnd : undefined,
    });
  };

  // Clear selectedCategory if it no longer exists in the filtered period
  const activeSelectedCategory = useMemo(() => {
    if (!selectedCategory) return null;
    return categoryData.some((c) => c.category === selectedCategory) ? selectedCategory : null;
  }, [selectedCategory, categoryData]);

  const selectedCategoryInfo = useMemo(
    () => categoryData.find((c) => c.category === activeSelectedCategory) ?? null,
    [categoryData, activeSelectedCategory],
  );

  const recentFilteredTransactions = useMemo(() => {
    return filteredTransactions
      .filter((tx) => (!activeSelectedCategory ? true : tx.category === activeSelectedCategory))
      .slice(0, 5);
  }, [filteredTransactions, activeSelectedCategory]);

  // Needs Attention data sources:
  // 1. Missing checklist documents
  const missingChecklistItems = useMemo(
    () => calculateTaxDocumentChecklist(documents).items.filter((item) => item.state === 'missing'),
    [documents],
  );

  // 2. Unread tax-team replies
  const unreadReplies = useMemo(
    () => getUnreadTaxTeamReplies(profile.id, inquiries),
    [profile.id, inquiries],
  );

  // 3. Next FUTURE appointment (non-cancelled, strictly upcoming)
  const nextFutureAppointment = useMemo(() => {
    return (
      appointments
        .filter((a) => a.status !== 'Cancelled' && !isAppointmentPast(a))
        .sort((a, b) =>
          `${a.appointment_date} ${a.start_time}`.localeCompare(
            `${b.appointment_date} ${b.start_time}`,
          ),
        )[0] ?? null
    );
  }, [appointments]);

  const needsAttentionCount =
    missingChecklistItems.length + unreadReplies.length + (nextFutureAppointment ? 1 : 0);

  // Add Transaction modal handlers
  const openNewTxModal = () => {
    setTxFormBucket('expense');
    setTxFormAmount('');
    setTxFormCategory(EXPENSE_CATEGORIES[0]);
    setTxFormMerchant('');
    setTxFormDescription('');
    setTxFormDate(new Date().toISOString().slice(0, 10));
    setTxFormDocId('');
    setTxFormError(null);
    setTxFormOpen(true);
  };

  const handleTxFormBucketSwitch = (nextBucket: 'expense' | 'income' | 'deduction') => {
    setTxFormBucket(nextBucket);
    const list: readonly string[] =
      nextBucket === 'income'
        ? INCOME_CATEGORIES
        : nextBucket === 'deduction'
          ? DEDUCTION_CREDIT_CATEGORIES
          : EXPENSE_CATEGORIES;
    if (!list.includes(txFormCategory)) {
      setTxFormCategory(list[0]);
    }
  };

  const handleTxSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTxFormError(null);
    const parsed = Number(txFormAmount);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setTxFormError('Amount must be a positive Canadian dollar value greater than 0.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(txFormDate)) {
      setTxFormError('Please select a valid transaction date.');
      return;
    }
    if (!txFormMerchant.trim()) {
      setTxFormError('Merchant or payer name is required.');
      return;
    }

    setTxSaving(true);
    try {
      await onSaveTransaction({
        type: txFormBucket === 'income' ? 'income' : 'expense',
        amount: Math.round(parsed * 100) / 100,
        category: txFormCategory,
        merchant: txFormMerchant.trim(),
        description: txFormDescription.trim(),
        transaction_date: txFormDate,
        receipt_document_id: txFormDocId || null,
      });
      setTxFormOpen(false);
    } catch (err) {
      setTxFormError(err instanceof Error ? err.message : 'Unable to save transaction.');
    } finally {
      setTxSaving(false);
    }
  };

  useEffect(() => {
    if (openNewTxTrigger && openNewTxTrigger > 0) {
      openNewTxModal();
    }
  }, [openNewTxTrigger]);

  return (
    <div className="space-y-6">
      {/* Tax-Year & Date Period Filter Bar */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <TaxYearSelector
            years={availableTaxYears}
            selectedYear={selectedTaxYear}
            onChange={(yr) => {
              onSelectTaxYear(yr);
              if (periodFilter === 'custom') onPeriodFilterChange('full');
            }}
          />

          <div className="flex flex-wrap items-center gap-1 rounded-2xl border border-[#E6E2D8]/90 bg-gradient-to-b from-white to-[#FAF8F3] p-1 shadow-[0_6px_20px_-8px_rgba(23,61,53,0.10)] dark:border-[#243E37] dark:from-[#162924] dark:to-[#12221E] dark:shadow-[0_6px_20px_-8px_rgba(0,0,0,0.4)]">
            {[
              { id: 'full', label: t('dashboard.periods.full') },
              { id: 'q1', label: t('dashboard.periods.q1') },
              { id: 'q2', label: t('dashboard.periods.q2') },
              { id: 'q3', label: t('dashboard.periods.q3') },
              { id: 'q4', label: t('dashboard.periods.q4') },
              { id: 'custom', label: t('dashboard.periods.custom') },
            ].map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onPeriodFilterChange(opt.id)}
                className={`rounded-xl px-2.5 py-1 text-xs font-medium transition-all duration-150 whitespace-nowrap shrink-0 ${
                  periodFilter === opt.id
                    ? 'bg-gradient-to-b from-[#1D4B41] to-[#173D35] text-white shadow-[0_4px_12px_-4px_rgba(23,61,53,0.45)] dark:from-[#2F7867] dark:to-[#266254]'
                    : 'text-[#56615C] hover:bg-[#F3EFE6]/70 hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:bg-[#1B332D] dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <PageActionsSlot />

        {periodFilter === 'custom' && (
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-[#56615C] dark:text-[#A5B9A5]">
            <label className="flex items-center gap-1.5">
              <span>{t('dashboard.periods.from')}</span>
              <input
                type="date"
                value={customStart}
                onChange={(e) => onCustomStartChange(e.target.value)}
                className="rounded-xl border border-[#DDD8CE] bg-white px-2.5 py-1 tabular-nums text-xs text-[#1E2421] shadow-[0_2px_8px_-4px_rgba(23,61,53,0.08)] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
              />
            </label>
            <label className="flex items-center gap-1.5">
              <span>{t('dashboard.periods.to')}</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => onCustomEndChange(e.target.value)}
                className="rounded-xl border border-[#DDD8CE] bg-white px-2.5 py-1 tabular-nums text-xs text-[#1E2421] shadow-[0_2px_8px_-4px_rgba(23,61,53,0.08)] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
              />
            </label>
          </div>
        )}
      </div>

      {/* Three Primary Financial Summary KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => navigateToFilteredTransactions('income')}
          aria-label={t('dashboard.kpi.incomeAria')}
          className="group relative w-full cursor-pointer overflow-hidden rounded-[24px] border border-[#9FCAB4] bg-gradient-to-br from-[#D5ECE0] via-[#E5F4EC] to-[#F3FAF6] p-5 text-left shadow-[0_12px_28px_-10px_rgba(23,61,53,0.18),0_3px_10px_-3px_rgba(23,61,53,0.08)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#6EA88C] hover:shadow-[0_18px_36px_-10px_rgba(23,61,53,0.24),0_6px_14px_-3px_rgba(23,61,53,0.12)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#173D35]/50 active:translate-y-0 dark:border-[#2E5E4E] dark:from-[#163B30] dark:via-[#143028] dark:to-[#102620] dark:shadow-[0_14px_34px_-10px_rgba(0,0,0,0.5),0_4px_12px_-4px_rgba(0,0,0,0.3)] dark:hover:border-[#498C76] dark:hover:shadow-[0_20px_42px_-10px_rgba(0,0,0,0.6)] dark:focus-visible:ring-[#D9B66F]/50"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4A3E] dark:text-[#B9D9CB]">
              <span>{t('dashboard.kpi.totalIncome')}</span>
              <span className="sr-only">{t('dashboard.kpi.viewDetails')}</span>
              <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 opacity-60 transition-all duration-200 group-hover:translate-x-0.5 group-hover:opacity-100" />
            </p>
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#173D35] text-[#ECF8F2] shadow-[0_4px_12px_-2px_rgba(23,61,53,0.38)] ring-4 ring-[#173D35]/10 transition-transform duration-200 group-hover:scale-105 dark:bg-[#236350] dark:text-[#D8FAEA] dark:ring-[#7CD4B2]/15">
              <Coins className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3.5 space-y-1">
            <p className="min-w-0 truncate tabular-nums text-2xl font-bold tracking-tight text-[#11332B] dark:text-[#96E6C6]">
              {formatMoney(summary.totalIncome)}
            </p>
            <p className="text-[11px] font-medium text-[#4D635A] dark:text-[#94B2A5]">
              {incomeEntryCount === 1
                ? t('dashboard.kpi.incomeCaptionOne', { count: incomeEntryCount, taxYear: dashboardSnapshot.taxYear, periodLabel: activePeriodLabel })
                : t('dashboard.kpi.incomeCaption', { count: incomeEntryCount, taxYear: dashboardSnapshot.taxYear, periodLabel: activePeriodLabel })}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => navigateToFilteredTransactions('expense')}
          aria-label={t('dashboard.kpi.expensesAria')}
          className="group relative w-full cursor-pointer overflow-hidden rounded-[24px] border border-[#E6B19E] bg-gradient-to-br from-[#F9DDD2] via-[#FBEAE3] to-[#FEF5F1] p-5 text-left shadow-[0_12px_28px_-10px_rgba(184,87,66,0.18),0_3px_10px_-3px_rgba(184,87,66,0.08)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#D48A71] hover:shadow-[0_18px_36px_-10px_rgba(184,87,66,0.24),0_6px_14px_-3px_rgba(184,87,66,0.12)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B84E38]/50 active:translate-y-0 dark:border-[#5D3930] dark:from-[#38211C] dark:via-[#2C1C19] dark:to-[#211816] dark:shadow-[0_14px_34px_-10px_rgba(0,0,0,0.5),0_4px_12px_-4px_rgba(0,0,0,0.3)] dark:hover:border-[#845044] dark:hover:shadow-[0_20px_42px_-10px_rgba(0,0,0,0.6)] dark:focus-visible:ring-[#D9B66F]/50"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="inline-flex items-center gap-1 text-xs font-semibold text-[#6E3426] dark:text-[#E8BDB0]">
              <span>{t('dashboard.kpi.totalExpenses')}</span>
              <span className="sr-only">{t('dashboard.kpi.viewDetails')}</span>
              <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 opacity-60 transition-all duration-200 group-hover:translate-x-0.5 group-hover:opacity-100" />
            </p>
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#B84E38] text-[#FFF4F0] shadow-[0_4px_12px_-2px_rgba(184,78,56,0.38)] ring-4 ring-[#B84E38]/12 transition-transform duration-200 group-hover:scale-105 dark:bg-[#9C4230] dark:text-[#FFE2D8] dark:ring-[#F4A28C]/15">
              <Receipt className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3.5 space-y-1">
            <p className="min-w-0 truncate tabular-nums text-2xl font-bold tracking-tight text-[#4D2016] dark:text-[#F9D5CA]">
              {formatMoney(summary.totalExpenses)}
            </p>
            <p className="text-[11px] font-medium text-[#7D4D42] dark:text-[#CBB5AE]">
              {expenseEntryCount === 1
                ? t('dashboard.kpi.expensesCaptionOne', { count: expenseEntryCount, taxYear: dashboardSnapshot.taxYear, periodLabel: activePeriodLabel })
                : t('dashboard.kpi.expensesCaption', { count: expenseEntryCount, taxYear: dashboardSnapshot.taxYear, periodLabel: activePeriodLabel })}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setCashFlowModalOpen(true)}
          aria-label={t('dashboard.kpi.cashFlowAria')}
          className="group relative w-full cursor-pointer overflow-hidden rounded-[24px] border border-[#DFC484] bg-gradient-to-br from-[#F4E4BC] via-[#F9EED2] to-[#FDF8EB] p-5 text-left shadow-[0_12px_28px_-10px_rgba(154,113,36,0.18),0_3px_10px_-3px_rgba(154,113,36,0.08)] transition-all duration-200 hover:-translate-y-0.5 hover:border-[#C5A253] hover:shadow-[0_18px_36px_-10px_rgba(154,113,36,0.25),0_6px_14px_-3px_rgba(154,113,36,0.12)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9A6E1C]/50 active:translate-y-0 dark:border-[#5D4E29] dark:from-[#342C16] dark:via-[#292415] dark:to-[#1F1D14] dark:shadow-[0_14px_34px_-10px_rgba(0,0,0,0.5),0_4px_12px_-4px_rgba(0,0,0,0.3)] dark:hover:border-[#856F39] dark:hover:shadow-[0_20px_42px_-10px_rgba(0,0,0,0.6)] dark:focus-visible:ring-[#D9B66F]/50"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="inline-flex items-center gap-1 text-xs font-semibold text-[#634813] dark:text-[#E6CF99]">
              <span>{t('dashboard.kpi.netCashFlow')}</span>
              <span className="sr-only">{t('dashboard.kpi.viewDetails')}</span>
              <ChevronRight aria-hidden="true" className="h-3.5 w-3.5 opacity-60 transition-all duration-200 group-hover:translate-x-0.5 group-hover:opacity-100" />
            </p>
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#9A6E1C] text-[#FFF9EC] shadow-[0_4px_12px_-2px_rgba(154,110,28,0.38)] ring-4 ring-[#9A6E1C]/12 transition-transform duration-200 group-hover:scale-105 dark:bg-[#8A621B] dark:text-[#FFF0CE] dark:ring-[#D9B66F]/15">
              <Wallet className="h-4 w-4" />
            </span>
          </div>
          <div className="mt-3.5 space-y-1">
            <p
              className={`min-w-0 truncate tabular-nums text-2xl font-bold tracking-tight ${
                summary.incomeMinusExpenses < 0
                  ? 'text-[#A8322C] dark:text-[#F69D85]'
                  : 'text-[#173D35] dark:text-[#E8C97E]'
              }`}
            >
              {formatMoney(summary.incomeMinusExpenses)}
            </p>
            <p className="text-[11px] font-medium text-[#735A24] dark:text-[#C5B079]">
              {t('dashboard.kpi.netCashFlowCaption')}
            </p>
          </div>
        </button>
      </section>

      {/* Main Row: Needs Attention + Spending by Category */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Needs Attention List */}
        <div className="flex flex-col rounded-[24px] border border-[#E6E2D8]/85 bg-gradient-to-br from-white via-[#FDFCF9] to-[#F7F4EC]/75 p-6 shadow-[0_12px_32px_-12px_rgba(23,61,53,0.10),0_2px_10px_-2px_rgba(23,61,53,0.04)] xl:col-span-6 dark:border-[#223A34] dark:from-[#162924] dark:via-[#132420] dark:to-[#0F1E1A] dark:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.42),0_4px_12px_-4px_rgba(0,0,0,0.24)]">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
              {t('dashboard.needsAttention.title')}
            </h2>
            {needsAttentionCount > 0 && (
              <span className="tabular-nums text-xs font-medium text-[#6B7671] dark:text-[#A5B9A5]">
                {t('dashboard.needsAttention.itemsCount', { count: needsAttentionCount })}
              </span>
            )}
          </div>

          {needsAttentionCount === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-12 text-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#EAF3EC] text-[#173D35] dark:bg-[#19342D] dark:text-[#8FD9B8]">
                <CheckCircle2 className="h-5 w-5" />
              </span>
              <p className="mt-3 text-sm font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                {t('dashboard.needsAttention.allCaughtUp')}
              </p>
              <p className="mt-1 text-xs text-[#6B7671] dark:text-[#9AA9A2]">
                {t('dashboard.needsAttention.noPending')}
              </p>
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-[#EFECE3] dark:divide-[#1E352F]">
              {/* Unread tax-team replies */}
              {unreadReplies.map((inquiry) => (
                <li
                  key={`reply-${inquiry.id}`}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#EAF3EC] text-[#173D35] dark:bg-[#19342D] dark:text-[#8FD9B8]">
                      <Mail className="h-4 w-4" />
                    </span>
                    <span className="truncate text-sm font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                      {inquiry.subject}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      markInquiryRepliesRead(profile.id, [inquiry]);
                      onNavigate('contact-team');
                    }}
                    className="shrink-0 whitespace-nowrap rounded-lg border border-[#DDD8CE] bg-white px-2.5 py-1 text-xs font-medium text-[#173D35] transition-colors hover:bg-[#EFECE3] dark:border-[#29443C] dark:bg-[#0F1E1A] dark:text-[#F4F2EC] dark:hover:bg-[#1B332D]"
                  >
                    {t('dashboard.needsAttention.viewReply')}
                  </button>
                </li>
              ))}

              {/* Missing checklist documents */}
              {missingChecklistItems.map((item) => (
                <li
                  key={`doc-${item.id}`}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#FAF4E4] text-[#9A7124] dark:bg-[#2B2618] dark:text-[#D9B66F]">
                      <FileText className="h-4 w-4" />
                    </span>
                    <span className="truncate text-sm font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                      {item.id === 'chk-t4'
                        ? t('dashboard.needsAttention.docNames.t4')
                        : item.id === 'chk-deductions'
                          ? t('dashboard.needsAttention.docNames.deductions')
                          : item.id === 'chk-receipts'
                            ? t('dashboard.needsAttention.docNames.receipts')
                            : item.id === 'chk-invoices'
                              ? t('dashboard.needsAttention.docNames.invoices')
                              : item.id === 'chk-statements'
                                ? t('dashboard.needsAttention.docNames.statements')
                                : item.title}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('documents')}
                    className="shrink-0 whitespace-nowrap rounded-lg border border-[#DDD8CE] bg-white px-2.5 py-1 text-xs font-medium text-[#173D35] transition-colors hover:bg-[#EFECE3] dark:border-[#29443C] dark:bg-[#0F1E1A] dark:text-[#F4F2EC] dark:hover:bg-[#1B332D]"
                  >
                    {t('dashboard.needsAttention.upload')}
                  </button>
                </li>
              ))}

              {/* Next FUTURE appointment */}
              {nextFutureAppointment && (
                <li
                  key={`apt-${nextFutureAppointment.id}`}
                  className="flex items-center justify-between gap-3 py-3"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#F2EFE8] text-[#173D35] dark:bg-[#1B332C] dark:text-[#D9E6DF]">
                      <Calendar className="h-4 w-4" />
                    </span>
                    <span className="truncate text-sm font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                      {nextFutureAppointment.reason || t('dashboard.needsAttention.taxConsultation')} ·{' '}
                      {formatDate(nextFutureAppointment.appointment_date)},{' '}
                      {nextFutureAppointment.start_time}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('appointments')}
                    className="shrink-0 whitespace-nowrap rounded-lg border border-[#DDD8CE] bg-white px-2.5 py-1 text-xs font-medium text-[#173D35] transition-colors hover:bg-[#EFECE3] dark:border-[#29443C] dark:bg-[#0F1E1A] dark:text-[#F4F2EC] dark:hover:bg-[#1B332D]"
                  >
                    {t('dashboard.needsAttention.view')}
                  </button>
                </li>
              )}
            </ul>
          )}
        </div>

        {/* Clickable Spending-by-Category Donut Chart */}
        <div className="rounded-[24px] border border-[#E6E2D8]/85 bg-gradient-to-br from-white via-[#FDFCF9] to-[#F7F4EC]/75 p-6 shadow-[0_12px_32px_-12px_rgba(23,61,53,0.10),0_2px_10px_-2px_rgba(23,61,53,0.04)] xl:col-span-6 dark:border-[#223A34] dark:from-[#162924] dark:via-[#132420] dark:to-[#0F1E1A] dark:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.42),0_4px_12px_-4px_rgba(0,0,0,0.24)]">
          <div className="flex items-start justify-between gap-3">
            <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
              {t('dashboard.spending.title')}
            </h2>
            {activeSelectedCategory && (
              <button
                type="button"
                onClick={() => setSelectedCategory(null)}
                className="text-xs font-medium text-[#173D35] hover:underline dark:text-[#D9B66F] whitespace-nowrap"
              >
                {t('dashboard.spending.reset')}
              </button>
            )}
          </div>

          {categoryData.length === 0 ? (
            <div className="mt-6">
              <EmptyState
                pennyMood="thinking"
                title={t('dashboard.spending.noExpensesRecordedYet')}
                description={t('dashboard.spending.logExpenseInspect')}
                actionLabel={t('dashboard.spending.addExpense')}
                onAction={openNewTxModal}
              />
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              <div className="relative h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={categoryData}
                      dataKey="total"
                      nameKey="category"
                      cx="50%"
                      cy="50%"
                      innerRadius={58}
                      outerRadius={84}
                      paddingAngle={3}
                      cornerRadius={6}
                      startAngle={90}
                      endAngle={-270}
                      onClick={(_data, index) => {
                        const clickedCategory = categoryData[index]?.category;
                        if (!clickedCategory) return;
                        setSelectedCategory((prev) =>
                          prev === clickedCategory ? null : clickedCategory,
                        );
                      }}
                      className="cursor-pointer focus:outline-none"
                    >
                      {categoryData.map((entry, idx) => {
                        const isDimmed =
                          activeSelectedCategory !== null &&
                          activeSelectedCategory !== entry.category;
                        return (
                          <Cell
                            key={entry.category}
                            fill={CHART_COLORS[idx % CHART_COLORS.length]}
                            fillOpacity={isDimmed ? 0.3 : 1}
                            stroke={
                              activeSelectedCategory === entry.category ? '#173D35' : 'transparent'
                            }
                            strokeWidth={activeSelectedCategory === entry.category ? 2 : 0}
                          />
                        );
                      })}
                    </Pie>
                    <Tooltip
                      formatter={(value: unknown) => formatMoney(Number(value))}
                      contentStyle={{
                        backgroundColor: '#173D35',
                        borderColor: '#2A5C50',
                        borderRadius: '14px',
                        boxShadow: '0 12px 28px -8px rgba(13, 25, 22, 0.32)',
                        color: '#F7F5EF',
                        fontSize: '12px',
                        padding: '8px 12px',
                      }}
                      itemStyle={{ color: '#F7F5EF' }}
                    />
                  </PieChart>
                </ResponsiveContainer>

                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="max-w-[105px] truncate text-[11px] font-medium text-[#6B7671] dark:text-[#A5B9A5]">
                    {selectedCategoryInfo ? t(`dashboard.categories.${selectedCategoryInfo.category}`, { defaultValue: selectedCategoryInfo.category }) : t('dashboard.spending.totalSpent')}
                  </span>
                  <span className="mt-0.5 tabular-nums text-sm font-bold text-[#173D35] tabular-nums dark:text-[#F4F2EC]">
                    {formatMoney(selectedCategoryInfo ? selectedCategoryInfo.total : summary.totalExpenses)}
                  </span>
                  {selectedCategoryInfo && (
                    <span className="tabular-nums text-[10px] text-[#6B7671] tabular-nums dark:text-[#D9B66F]">
                      {formatPercent(selectedCategoryInfo.percentage)} · {selectedCategoryInfo.count} tx
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                {categoryData.slice(0, 6).map((cat, idx) => {
                  const isActive = activeSelectedCategory === cat.category;
                  return (
                    <button
                      key={cat.category}
                      type="button"
                      onClick={() =>
                        setSelectedCategory((prev) => (prev === cat.category ? null : cat.category))
                      }
                      className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs transition-colors ${
                        isActive
                          ? 'bg-[#EEF4EF] font-semibold text-[#173D35] dark:bg-[#1A332C] dark:text-[#F4F2EC]'
                          : 'hover:bg-[#FAF8F4] dark:hover:bg-[#172B26]'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className={`h-2.5 w-2.5 shrink-0 rounded-sm ${CHART_SWATCH_CLASSES[idx % CHART_SWATCH_CLASSES.length]}`}
                        />
                        <span className="truncate text-[#2E3833] dark:text-[#D0DDD6]">
                          {t(`dashboard.categories.${cat.category}`, { defaultValue: cat.category })}
                        </span>
                      </span>
                      <span className="tabular-nums font-medium text-[#1E2421] tabular-nums dark:text-[#F4F2EC] whitespace-nowrap">
                        {formatMoney(cat.total)} · {formatPercent(cat.percentage)}
                      </span>
                    </button>
                  );
                })}
              </div>

              {activeSelectedCategory && (
                <div className="flex items-center justify-between border-t border-[#EFECE3] pt-3 text-xs dark:border-[#1E352F]">
                  <span className="text-[#56615C] dark:text-[#A5B9A5]">
                    {t('dashboard.spending.filteringBy zorgen') || t('dashboard.spending.filteringBy')}{' '}
                    <strong className="text-[#173D35] dark:text-[#F4F2EC]">
                      {t(`dashboard.categories.${activeSelectedCategory}`, { defaultValue: activeSelectedCategory })}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => navigateToFilteredTransactions('expense', activeSelectedCategory)}
                    className="inline-flex items-center gap-1 font-semibold text-[#173D35] hover:underline dark:text-[#D9B66F] whitespace-nowrap"
                  >
                    {t('dashboard.spending.openInLedger')}
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Bottom Section: Recent Transactions (5 rows, read-only, "View all" link) */}
      <section className="overflow-hidden rounded-[24px] border border-[#E6E2D8]/85 bg-gradient-to-b from-white via-[#FDFCF9] to-[#F8F5ED]/75 shadow-[0_12px_32px_-12px_rgba(23,61,53,0.10),0_2px_10px_-2px_rgba(23,61,53,0.04)] dark:border-[#223A34] dark:from-[#162924] dark:via-[#132420] dark:to-[#0F1E1A] dark:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.42),0_4px_12px_-4px_rgba(0,0,0,0.24)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFECE3] px-6 py-4 dark:border-[#1E352F]">
          <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
            {t('dashboard.transactions.title')}
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            {activeSelectedCategory && (
              <button
                type="button"
                onClick={() => setSelectedCategory(null)}
                className="inline-flex items-center gap-1 rounded-xl border border-[#C7D4C9] bg-[#EEF4EF] px-2.5 py-1 text-xs font-medium text-[#173D35] dark:border-[#2B4E43] dark:bg-[#19332C] dark:text-[#D9E6DF] whitespace-nowrap"
              >
                <span>{t(`dashboard.categories.${activeSelectedCategory}`, { defaultValue: activeSelectedCategory })}</span>
                <X className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                navigateToFilteredTransactions(
                  activeSelectedCategory ? 'expense' : 'all',
                  activeSelectedCategory,
                )
              }
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#173D35] hover:underline dark:text-[#D9B66F] whitespace-nowrap"
            >
              {t('dashboard.transactions.viewAll')}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {recentFilteredTransactions.length === 0 ? (
          <div className="p-6">
            <EmptyState
              pennyMood="helpful"
              title={
                transactions.length === 0
                  ? t('dashboard.transactions.letsAddFirstTx')
                  : t('dashboard.transactions.noTransactionsMatch')
              }
              description={
                transactions.length === 0
                  ? t('dashboard.transactions.recordIncomeExpenses')
                  : t('dashboard.transactions.clearFilterAddTx')
              }
              actionLabel={t('dashboard.transactions.addTransaction')}
              onAction={openNewTxModal}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#EFECE3] text-xs font-medium text-[#6B7671] dark:border-[#1E352F] dark:text-[#9AA9A2]">
                  <th className="px-6 py-3">{t('dashboard.transactions.date')}</th>
                  <th className="px-4 py-3">{t('dashboard.transactions.merchantCategory')}</th>
                  <th className="px-4 py-3">{t('dashboard.transactions.status')}</th>
                  <th className="px-6 py-3 text-right">{t('dashboard.transactions.amount')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2EFE8] dark:divide-[#1B312B]">
                {recentFilteredTransactions.map((tx) => (
                  <tr key={tx.id} className="transition-colors hover:bg-[#F7F5EF]/60 dark:hover:bg-[#172C26]/50">
                    <td className="px-6 py-3.5 tabular-nums text-xs text-[#56615C] tabular-nums dark:text-[#A5B9A5] whitespace-nowrap">
                      {formatDate(tx.transaction_date)}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-1.5">
                        <p className="font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                          {formatMerchantTitleCase(tx.merchant || tx.description)}
                        </p>
                        {tx.receipt_document_id && (
                          <Paperclip
                            className="h-3.5 w-3.5 shrink-0 text-[#173D35] dark:text-[#D9B66F]"
                            aria-label={t('dashboard.transactions.receiptAttached')}
                          />
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      {tx.status !== 'verified' ? <StatusLabel status={tx.status} /> : null}
                    </td>
                    <td
                      className={`px-6 py-3.5 text-right tabular-nums text-sm font-medium tabular-nums whitespace-nowrap ${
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
      </section>

      {/* ==================== ADD TRANSACTION MODAL ==================== */}
      {txFormOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D1916]/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-3xl border border-[#E5E1D8] bg-white p-6 shadow-xl dark:border-[#223A34] dark:bg-[#132420]">
            <div className="flex items-center justify-between border-b border-[#EFECE3] pb-4 dark:border-[#1E352F]">
              <h2 className="font-display text-lg font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                {t('dashboard.modal.title')}
              </h2>
              <button
                type="button"
                onClick={() => setTxFormOpen(false)}
                aria-label={t('dashboard.modal.closeModal')}
                className="rounded-lg p-1 text-[#7B8681] hover:bg-[#F7F5EF] hover:text-[#1E2421] dark:hover:bg-[#1C332D]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {txFormError && (
              <div className="mt-4 rounded-xl border border-[#F0C7BF] bg-[#FDF3F0] p-3 text-xs text-[#98362B] dark:border-[#5C2D26] dark:bg-[#2A1714] dark:text-[#F4A28C]">
                {txFormError}
              </div>
            )}

            <form onSubmit={handleTxSubmit} className="mt-4 space-y-4">
              <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[#F7F5EF] p-1 dark:bg-[#0E1C18]">
                <button
                  type="button"
                  onClick={() => handleTxFormBucketSwitch('expense')}
                  className={`rounded-lg py-2 text-xs font-medium transition-colors ${
                    txFormBucket === 'expense'
                      ? 'bg-[#173D35] text-white shadow-xs dark:bg-[#2A6B5C]'
                      : 'text-[#56615C] dark:text-[#A5B9A5]'
                  }`}
                >
                  {t('dashboard.modal.expense')}
                </button>
                <button
                  type="button"
                  onClick={() => handleTxFormBucketSwitch('income')}
                  className={`rounded-lg py-2 text-xs font-medium transition-colors ${
                    txFormBucket === 'income'
                      ? 'bg-[#173D35] text-white shadow-xs dark:bg-[#2A6B5C]'
                      : 'text-[#56615C] dark:text-[#A5B9A5]'
                  }`}
                >
                  {t('dashboard.modal.income')}
                </button>
                <button
                  type="button"
                  onClick={() => handleTxFormBucketSwitch('deduction')}
                  className={`rounded-lg px-2 py-2 text-xs font-medium transition-colors ${
                    txFormBucket === 'deduction'
                      ? 'bg-[#173D35] text-white shadow-xs dark:bg-[#2A6B5C]'
                      : 'text-[#56615C] dark:text-[#A5B9A5]'
                  }`}
                >
                  {t('dashboard.modal.deductions')}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                    {t('dashboard.modal.amount')}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={txFormAmount}
                    onChange={(e) => setTxFormAmount(e.target.value)}
                    placeholder="0.00"
                    className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                    {t('dashboard.modal.date')}
                  </label>
                  <input
                    type="date"
                    required
                    value={txFormDate}
                    onChange={(e) => setTxFormDate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                    {t('dashboard.modal.category')}
                  </label>
                  <select
                    value={txFormCategory}
                    onChange={(e) => setTxFormCategory(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                  >
                    {(txFormBucket === 'income'
                      ? INCOME_CATEGORIES
                      : txFormBucket === 'deduction'
                        ? DEDUCTION_CREDIT_CATEGORIES
                        : EXPENSE_CATEGORIES
                    ).map((c) => (
                      <option key={c} value={c}>
                        {translateCategory(c, t)}
                      </option>
                    ))}
                    {txFormBucket === 'deduction' &&
                      !DEDUCTION_CREDIT_CATEGORIES.includes(txFormCategory as never) &&
                      txFormCategory && <option value={txFormCategory}>{translateCategory(txFormCategory, t)}</option>}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                    {txFormBucket === 'income'
                      ? t('dashboard.modal.payerEmployer', { defaultValue: 'Payer / Employer' })
                      : txFormBucket === 'deduction'
                        ? t('dashboard.modal.institutionCharity', { defaultValue: 'Institution / Charity' })
                        : t('dashboard.modal.merchantVendor', { defaultValue: 'Merchant / Vendor' })}
                  </label>
                  <input
                    type="text"
                    required
                    value={txFormMerchant}
                    onChange={(e) => setTxFormMerchant(e.target.value)}
                    placeholder={
                      txFormBucket === 'income'
                        ? 'e.g., Northstar Systems'
                        : txFormBucket === 'deduction'
                          ? 'e.g., Questrade RRSP or Red Cross'
                          : 'e.g., Staples Canada'
                    }
                    className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                  {t('dashboard.modal.descriptionNotes')}
                </label>
                <input
                  type="text"
                  value={txFormDescription}
                  onChange={(e) => setTxFormDescription(e.target.value)}
                  placeholder="Purpose or invoice reference"
                  className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                  {t('dashboard.modal.attachDoc')}
                </label>
                <select
                  value={txFormDocId}
                  onChange={(e) => setTxFormDocId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                >
                  <option value="">{t('dashboard.modal.noDocAttached')}</option>
                  {documents.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.file_name} ({doc.status})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setTxFormOpen(false)}
                  className="rounded-xl border border-[#DDD8CE] px-4 py-2 text-sm font-medium text-[#323C37] hover:bg-[#F7F5EF] dark:border-[#29443C] dark:text-[#E5ECE8] dark:hover:bg-[#1B332D]"
                >
                  {t('dashboard.modal.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={txSaving}
                  className="rounded-xl bg-[#173D35] px-4 py-2 text-sm font-medium text-white hover:bg-[#1F5146] disabled:opacity-60 dark:bg-[#2A6B5C] dark:hover:bg-[#34806E]"
                >
                  {txSaving ? t('dashboard.modal.saving') : t('dashboard.modal.saveEntry')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================== NET RECORDED CASH FLOW MODAL ==================== */}
      {cashFlowModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D1916]/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cashflow-modal-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setCashFlowModalOpen(false);
          }}
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[28px] border border-[#E6E2D8]/90 bg-gradient-to-b from-white via-[#FDFCF9] to-[#F8F5ED] p-6 shadow-[0_24px_60px_-15px_rgba(13,25,22,0.28)] dark:border-[#243E37] dark:from-[#162A24] dark:via-[#132420] dark:to-[#0F1E1A]">
            <div className="flex items-start justify-between gap-3 border-b border-[#EFECE3] pb-4 dark:border-[#1E352F]">
              <div>
                <h2
                  id="cashflow-modal-title"
                  className="font-display text-lg font-semibold text-[#173D35] dark:text-[#F4F2EC]"
                >
                  {t('dashboard.modal.netCashFlowBreakdown')}
                </h2>
                <p className="mt-0.5 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                  {activePeriodLabel} · {filteredTransactions.length}{' '}
                  {filteredTransactions.length === 1 ? 'record' : 'records'} in CAD
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCashFlowModalOpen(false)}
                aria-label={t('dashboard.modal.closeCashFlow')}
                className="rounded-lg p-1 text-[#7B8681] hover:bg-[#F7F5EF] hover:text-[#1E2421] dark:hover:bg-[#1C332D]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {filteredTransactions.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  pennyMood="helpful"
                  title={t('dashboard.modal.noCashFlowRecords')}
                  description={`There are no recorded income or expense entries for ${activePeriodLabel}. Add a transaction or broaden your tax year and date range.`}
                  actionLabel={t('dashboard.transactions.addTransaction')}
                  onAction={() => {
                    setCashFlowModalOpen(false);
                    openNewTxModal();
                  }}
                />
              </div>
            ) : (
              <div className="mt-5 space-y-5">
                {trendSeries.length >= 2 && (
                  <div className="rounded-2xl border border-[#E6E2D8]/85 bg-gradient-to-br from-white via-[#FDFCF8] to-[#F4F8F4]/70 p-4 shadow-[0_8px_24px_-12px_rgba(23,61,53,0.10)] dark:border-[#243E37] dark:from-[#152A24] dark:via-[#12221E] dark:to-[#0F1E1A]">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-4 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <span className="h-2 w-2 rounded-full bg-[#1F6B54] dark:bg-[#7CD4B2]" />
                          {t('dashboard.modal.income')}
                        </span>
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <span className="h-2 w-2 rounded-full bg-[#C8644B] dark:bg-[#F4A28C]" />
                          {t('dashboard.modal.expense')}
                        </span>
                      </div>
                      <span className="text-[11px] text-[#6B7671] dark:text-[#9AA9A2]">
                        {activePeriodLabel}
                      </span>
                    </div>
                    <div className="h-44 w-full [--cf-grid:rgba(23,61,53,0.10)] [--cf-income:#1F6B54] [--cf-expense:#C8644B] [--cf-tick:#6B7671] dark:[--cf-grid:rgba(165,185,165,0.14)] dark:[--cf-income:#7CD4B2] dark:[--cf-expense:#F4A28C] dark:[--cf-tick:#9AA9A2]">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={trendSeries} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                          <defs>
                            <linearGradient id="cashflowIncomeFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="var(--cf-income)" stopOpacity={0.22} />
                              <stop offset="100%" stopColor="var(--cf-income)" stopOpacity={0} />
                            </linearGradient>
                            <linearGradient id="cashflowExpenseFill" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="var(--cf-expense)" stopOpacity={0.2} />
                              <stop offset="100%" stopColor="var(--cf-expense)" stopOpacity={0} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid
                            vertical={false}
                            stroke="var(--cf-grid)"
                            strokeDasharray="4 4"
                          />
                          <XAxis
                            dataKey="label"
                            axisLine={false}
                            tickLine={false}
                            tick={{ fill: 'var(--cf-tick)', fontSize: 11 }}
                            dy={6}
                          />
                          <YAxis
                            axisLine={false}
                            tickLine={false}
                            tick={{ fill: 'var(--cf-tick)', fontSize: 11 }}
                            tickFormatter={(val: number) =>
                              val >= 1000 ? `$${(val / 1000).toFixed(val % 1000 === 0 ? 0 : 1)}k` : `$${val}`
                            }
                          />
                          <Tooltip
                            formatter={(value: unknown, name: unknown) => [
                              formatMoney(Number(value)),
                              name === 'income' ? t('dashboard.modal.income') : t('dashboard.modal.expense'),
                            ]}
                            contentStyle={{
                              backgroundColor: '#173D35',
                              borderColor: '#2A5C50',
                              borderRadius: '14px',
                              boxShadow: '0 12px 28px -8px rgba(13, 25, 22, 0.34)',
                              color: '#F7F5EF',
                              fontSize: '12px',
                              padding: '8px 12px',
                            }}
                            labelStyle={{ color: '#D9B66F', fontWeight: 600, marginBottom: '4px' }}
                          />
                          <Area
                            type="monotone"
                            dataKey="income"
                            stroke="var(--cf-income)"
                            strokeWidth={2.4}
                            strokeLinecap="round"
                            fill="url(#cashflowIncomeFill)"
                            activeDot={{ r: 4.5, strokeWidth: 2, stroke: '#FFFFFF' }}
                          />
                          <Area
                            type="monotone"
                            dataKey="expenses"
                            stroke="var(--cf-expense)"
                            strokeWidth={2.4}
                            strokeLinecap="round"
                            fill="url(#cashflowExpenseFill)"
                            activeDot={{ r: 4.5, strokeWidth: 2, stroke: '#FFFFFF' }}
                          />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                <div className="rounded-2xl border border-[#E5E1D8] bg-[#FAF8F4] p-4 dark:border-[#223A34] dark:bg-[#0F1E1A]">
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                          {t('dashboard.modal.totalRecordedIncome')}
                        </p>
                        <p className="text-xs text-[#6B7671] tabular-nums dark:text-[#9AA9A2]">
                          {incomeEntryCount} {incomeEntryCount === 1 ? 'entry' : 'entries'} · Verified:{' '}
                          {formatMoney(summary.verifiedIncome)}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="tabular-nums text-base font-semibold text-[#1E6B52] tabular-nums dark:text-[#8FD9B8]">
                          +{formatMoney(summary.totalIncome)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setCashFlowModalOpen(false);
                            navigateToFilteredTransactions('income');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#DDD8CE] bg-white px-2.5 py-1 text-xs font-medium text-[#173D35] transition-colors hover:bg-[#EFECE3] dark:border-[#29443C] dark:bg-[#132420] dark:text-[#D9B66F] dark:hover:bg-[#1B332D] whitespace-nowrap"
                        >
                          {t('dashboard.needsAttention.view')}
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EAE5DC] pt-3 dark:border-[#1E352F]">
                      <div>
                        <p className="text-sm font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                          {t('dashboard.modal.lessTotalRecordedExpenses')}
                        </p>
                        <p className="text-xs text-[#6B7671] tabular-nums dark:text-[#9AA9A2]">
                          {expenseEntryCount} {expenseEntryCount === 1 ? 'entry' : 'entries'} · Verified:{' '}
                          {formatMoney(summary.verifiedExpenses)}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="tabular-nums text-base font-semibold text-[#B85742] tabular-nums dark:text-[#F4A28C]">
                          &minus;{formatMoney(summary.totalExpenses)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setCashFlowModalOpen(false);
                            navigateToFilteredTransactions('expense');
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#DDD8CE] bg-white px-2.5 py-1 text-xs font-medium text-[#173D35] transition-colors hover:bg-[#EFECE3] dark:border-[#29443C] dark:bg-[#132420] dark:text-[#D9B66F] dark:hover:bg-[#1B332D] whitespace-nowrap"
                        >
                          {t('dashboard.needsAttention.view')}
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t-2 border-[#DCD6C8] pt-3.5 dark:border-[#2A473F]">
                      <div>
                        <p className="font-display text-sm font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                          {t('dashboard.modal.netRecordedCashFlow')}
                        </p>
                        <p className="text-xs text-[#6B7671] tabular-nums dark:text-[#9AA9A2]">
                          {t('dashboard.modal.verifiedNet')}: {formatMoney(summary.verifiedIncomeMinusExpenses)}
                          {savingsRatePct !== null ? ` · ${savingsRatePct}% retained` : ''}
                        </p>
                      </div>
                      <span
                        className={`tabular-nums text-xl font-bold tabular-nums ${
                          summary.incomeMinusExpenses < 0
                            ? 'text-[#B5413B] dark:text-[#F4A28C]'
                            : 'text-[#173D35] dark:text-[#D9B66F]'
                        }`}
                      >
                        {formatMoney(summary.incomeMinusExpenses)}
                      </span>
                    </div>
                  </div>
                </div>

                <p className="rounded-xl bg-[#F4F2EC] px-3.5 py-2.5 tabular-nums text-xs text-[#4A5550] tabular-nums dark:bg-[#10201C] dark:text-[#B3C1BA]">
                  Formula: {formatMoney(summary.totalIncome)} &minus; {formatMoney(summary.totalExpenses)} ={' '}
                  {formatMoney(summary.incomeMinusExpenses)}
                </p>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="rounded-2xl border border-[#EFECE3] p-4 dark:border-[#1E352F]">
                    <p className="text-xs font-semibold uppercase tracking-wide text-[#56615C] dark:text-[#A5B9A5]">
                      {t('dashboard.modal.incomeByCat')}
                    </p>
                    {incomeCategoryData.length === 0 ? (
                      <p className="mt-2.5 text-xs text-[#6B7671] dark:text-[#9AA9A2]">
                        {t('dashboard.modal.noIncomeRecords')}
                      </p>
                    ) : (
                      <ul className="mt-3 space-y-2 text-xs">
                        {incomeCategoryData.slice(0, 5).map((item) => (
                          <li key={item.category} className="flex items-center justify-between gap-2">
                            <span className="truncate text-[#323C37] dark:text-[#D6E0DA]">
                              {t(`dashboard.categories.${item.category}`, { defaultValue: item.category })}{' '}
                              <span className="text-[#7B8681]">({item.count})</span>
                            </span>
                            <span className="tabular-nums font-medium text-[#1E6B52] tabular-nums dark:text-[#8FD9B8]">
                              {formatMoney(item.total)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="rounded-2xl border border-[#EFECE3] p-4 dark:border-[#1E352F]">
                    <p className="text-xs font-semibold uppercase tracking-wide text-[#56615C] dark:text-[#A5B9A5]">
                      {t('dashboard.modal.expensesByCat')}
                    </p>
                    {categoryData.length === 0 ? (
                      <p className="mt-2.5 text-xs text-[#6B7671] dark:text-[#9AA9A2]">
                        {t('dashboard.modal.noExpenseRecords')}
                      </p>
                    ) : (
                      <ul className="mt-3 space-y-2 text-xs">
                        {categoryData.slice(0, 5).map((item) => (
                          <li key={item.category} className="flex items-center justify-between gap-2">
                            <span className="truncate text-[#323C37] dark:text-[#D6E0DA]">
                              {t(`dashboard.categories.${item.category}`, { defaultValue: item.category })}{' '}
                              <span className="text-[#7B8681]">({item.count})</span>
                            </span>
                            <span className="tabular-nums font-medium text-[#1E2421] tabular-nums dark:text-[#F4F2EC]">
                              {formatMoney(item.total)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                <p className="text-[11px] leading-relaxed text-[#6B7671] dark:text-[#9AA9A2]">
                  {t('dashboard.modal.cashFlowDisclaimer')}
                </p>
              </div>
            )}

            <div className="mt-6 flex justify-end border-t border-[#EFECE3] pt-4 dark:border-[#1E352F]">
              <button
                type="button"
                onClick={() => setCashFlowModalOpen(false)}
                className="rounded-xl bg-[#173D35] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1F5146] dark:bg-[#2A6B5C] dark:hover:bg-[#34806E]"
              >
                {t('dashboard.modal.close')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
