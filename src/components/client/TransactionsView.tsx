import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  Lock,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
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
import type { FinancialDocument, Transaction, TransactionType } from '../../types';
import {
  calculateFinancialSummary,
  filterTransactionsByYearAndPeriod,
  formatDate,
  formatMoney,
  translateCategory,
  isDeductionCreditTransaction,
} from '../../utils/finance';
import { PageActionsSlot } from '../layout/TopBarContext';
import { ConfirmDialog, EmptyState } from '../shared/UiPrimitives';

interface TransactionsViewProps {
  transactions: Transaction[];
  documents: FinancialDocument[];
  initialCategoryFilter?: string;
  initialTypeFilter?: 'all' | TransactionType;
  initialTaxYear?: string;
  initialPeriodFilter?: string;
  initialCustomStart?: string;
  initialCustomEnd?: string;
  filterResetKey?: number;
  openNewTxTrigger?: number;
  onFilteredTransactionsChange?: (filtered: Transaction[]) => void;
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
  onDeleteTransaction: (id: string) => Promise<void>;
}

export function TransactionsView({
  transactions,
  documents,
  initialCategoryFilter,
  initialTypeFilter,
  initialTaxYear,
  initialPeriodFilter,
  initialCustomStart,
  initialCustomEnd,
  filterResetKey,
  openNewTxTrigger,
  onFilteredTransactionsChange,
  onSaveTransaction,
  onDeleteTransaction,
}: TransactionsViewProps) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'income' | 'expense' | 'deduction'>(
    initialTypeFilter ?? 'all',
  );
  const [statusFilter, setStatusFilter] = useState<'all' | 'verified' | 'recorded'>('all');
  const [categoryFilter, setCategoryFilter] = useState(initialCategoryFilter || 'all');
  const [taxYearFilter, setTaxYearFilter] = useState<string>(initialTaxYear || 'all');
  const [periodFilter, setPeriodFilter] = useState<string>(initialPeriodFilter || 'full');
  const [customStart, setCustomStart] = useState<string>(initialCustomStart || '');
  const [customEnd, setCustomEnd] = useState<string>(initialCustomEnd || '');

  useEffect(() => {
    setTypeFilter(initialTypeFilter ?? 'all');
    setCategoryFilter(initialCategoryFilter || 'all');
    setTaxYearFilter(initialTaxYear || 'all');
    setPeriodFilter(initialPeriodFilter || 'full');
    setCustomStart(initialCustomStart || '');
    setCustomEnd(initialCustomEnd || '');
  }, [
    filterResetKey,
    initialCategoryFilter,
    initialTypeFilter,
    initialTaxYear,
    initialPeriodFilter,
    initialCustomStart,
    initialCustomEnd,
  ]);

  const [formOpen, setFormOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [detailTx, setDetailTx] = useState<Transaction | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Transaction | null>(null);
  const [duplicateConfirmed, setDuplicateConfirmed] = useState(false);

  const duplicatePairs = useMemo(() => {
    if (duplicateConfirmed) return [];
    const pairs: Array<{ tx1: Transaction; tx2: Transaction }> = [];
    const seen = new Set<string>();
    for (let i = 0; i < transactions.length; i++) {
      for (let j = i + 1; j < transactions.length; j++) {
        const t1 = transactions[i];
        const t2 = transactions[j];
        if (
          t1.client_id === t2.client_id &&
          t1.type === t2.type &&
          Math.abs(Number(t1.amount) - Number(t2.amount)) < 0.01 &&
          !seen.has(t1.id) &&
          !seen.has(t2.id)
        ) {
          const d1 = new Date(t1.transaction_date).getTime();
          const d2 = new Date(t2.transaction_date).getTime();
          if (Math.abs(d1 - d2) <= 3 * 86400000) {
            seen.add(t2.id);
            pairs.push({ tx1: t1, tx2: t2 });
          }
        }
      }
    }
    return pairs;
  }, [transactions, duplicateConfirmed]);

  const [txBucket, setTxBucket] = useState<'expense' | 'income' | 'deduction'>('expense');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [merchant, setMerchant] = useState('');
  const [description, setDescription] = useState('');
  const [txDate, setTxDate] = useState(new Date().toISOString().slice(0, 10));
  const [receiptDocId, setReceiptDocId] = useState<string>('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const allCategories = useMemo(
    () =>
      Array.from(
        new Set([
          ...INCOME_CATEGORIES,
          ...EXPENSE_CATEGORIES,
          ...DEDUCTION_CREDIT_CATEGORIES,
          ...transactions.map((t) => t.category),
        ]),
      ),
    [transactions],
  );

  const availableTaxYears = useMemo(() => {
    const years = new Set<string>();
    if (taxYearFilter && taxYearFilter !== 'all') years.add(taxYearFilter);
    if (initialTaxYear && initialTaxYear !== 'all') years.add(initialTaxYear);
    for (const tx of transactions) {
      const yr = tx.transaction_date.slice(0, 4);
      if (/^\d{4}$/.test(yr)) years.add(yr);
    }
    return ['all', ...Array.from(years).sort((a, b) => b.localeCompare(a))];
  }, [transactions, taxYearFilter, initialTaxYear]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const periodScoped = filterTransactionsByYearAndPeriod(
      transactions,
      taxYearFilter,
      periodFilter,
      customStart || undefined,
      customEnd || undefined,
    );
    const matches = periodScoped.filter((tx) => {
      const isDeduction = isDeductionCreditTransaction(tx);
      if (typeFilter === 'income' && tx.type !== 'income') return false;
      if (typeFilter === 'expense' && (tx.type !== 'expense' || isDeduction)) return false;
      if (typeFilter === 'deduction' && !isDeduction) return false;
      if (statusFilter !== 'all' && tx.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && tx.category !== categoryFilter) return false;
      if (q) {
        const hay = `${tx.merchant} ${tx.description} ${tx.category} ${tx.transaction_date}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    // Newest first (ISO dates sort lexically).
    return [...matches].sort((a, b) => b.transaction_date.localeCompare(a.transaction_date));
  }, [transactions, taxYearFilter, periodFilter, customStart, customEnd, search, typeFilter, statusFilter, categoryFilter]);

  useEffect(() => {
    onFilteredTransactionsChange?.(filtered);
  }, [filtered, onFilteredTransactionsChange]);

  const hasActiveFilters =
    search.trim() !== '' ||
    typeFilter !== 'all' ||
    statusFilter !== 'all' ||
    categoryFilter !== 'all' ||
    taxYearFilter !== 'all' ||
    periodFilter !== 'full';

  const activeScopeSummary = useMemo(() => {
    if (periodFilter === 'custom') {
      const startLabel = customStart ? formatDate(customStart) : 'Start';
      const endLabel = customEnd ? formatDate(customEnd) : 'Present';
      return `${t('transactionsPage.filters.customRange')}: ${startLabel} – ${endLabel}`;
    }
    const yearLabel = taxYearFilter === 'all' ? t('transactionsPage.filters.allYears') : t('transactionsPage.filters.taxYear', { yr: taxYearFilter });
    const periodMap: Record<string, string> = {
      full: t('transactionsPage.filters.fullPeriod'),
      q1: 'Q1 (Jan–Mar)',
      q2: 'Q2 (Apr–Jun)',
      q3: 'Q3 (Jul–Sep)',
      q4: 'Q4 (Oct–Dec)',
    };
    return `${yearLabel} · ${periodMap[periodFilter] ?? t('transactionsPage.filters.fullPeriod')}`;
  }, [taxYearFilter, periodFilter, customStart, customEnd, t]);

  const resetAllFilters = () => {
    setSearch('');
    setTypeFilter('all');
    setStatusFilter('all');
    setCategoryFilter('all');
    setTaxYearFilter('all');
    setPeriodFilter('full');
    setCustomStart('');
    setCustomEnd('');
  };

  const summary = useMemo(() => calculateFinancialSummary(filtered), [filtered]);
  const docNameMap = useMemo(() => new Map(documents.map((d) => [d.id, d.file_name])), [documents]);

  const openNewForm = () => {
    setEditingTx(null);
    const defaultBucket: 'expense' | 'income' | 'deduction' =
      typeFilter === 'income' ? 'income' : typeFilter === 'deduction' ? 'deduction' : 'expense';
    setTxBucket(defaultBucket);
    setAmount('');
    setCategory(
      defaultBucket === 'income'
        ? INCOME_CATEGORIES[0]
        : defaultBucket === 'deduction'
          ? DEDUCTION_CREDIT_CATEGORIES[0]
          : EXPENSE_CATEGORIES[0],
    );
    setMerchant('');
    setDescription('');
    setTxDate(new Date().toISOString().slice(0, 10));
    setReceiptDocId('');
    setFormError(null);
    setFormOpen(true);
  };

  const openEditForm = (tx: Transaction) => {
    if (tx.status === 'verified') return;
    setEditingTx(tx);
    setTxBucket(isDeductionCreditTransaction(tx) ? 'deduction' : tx.type);
    setAmount(String(tx.amount));
    setCategory(tx.category);
    setMerchant(tx.merchant);
    setDescription(tx.description);
    setTxDate(tx.transaction_date);
    setReceiptDocId(tx.receipt_document_id ?? '');
    setFormError(null);
    setFormOpen(true);
  };

  const handleBucketSwitch = (nextBucket: 'expense' | 'income' | 'deduction') => {
    setTxBucket(nextBucket);
    const list: readonly string[] =
      nextBucket === 'income'
        ? INCOME_CATEGORIES
        : nextBucket === 'deduction'
          ? DEDUCTION_CREDIT_CATEGORIES
          : EXPENSE_CATEGORIES;
    if (!list.includes(category)) {
      setCategory(list[0]);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const parsedAmount = Number(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setFormError('Amount must be a positive Canadian dollar value greater than 0.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(txDate)) {
      setFormError('Please select a valid transaction date.');
      return;
    }
    if (!merchant.trim()) {
      setFormError('Merchant or payer name is required.');
      return;
    }

    setSaving(true);
    try {
      await onSaveTransaction({
        id: editingTx?.id,
        type: txBucket === 'income' ? 'income' : 'expense',
        amount: Math.round(parsedAmount * 100) / 100,
        category,
        merchant: merchant.trim(),
        description: description.trim(),
        transaction_date: txDate,
        receipt_document_id: receiptDocId || null,
      });
      setFormOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save transaction.');
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (openNewTxTrigger && openNewTxTrigger > 0) {
      openNewForm();
    }
  }, [openNewTxTrigger]);

  const renderRowSubtitle = (tx: Transaction) => {
    const docId = tx.receipt_document_id || tx.statement_import_id;
    const fileName = docId ? docNameMap.get(docId) : null;
    if (fileName) {
      return t('transactionsPage.subtitle.confirmedReceipt', { file: fileName, count: 1 });
    }
    if (tx.description) {
      const confirmedMatch = tx.description.match(/^Confirmed from\s+(.+?)(?:\s+\((\d+)\s+line\s+items?\))?$/i);
      if (confirmedMatch) {
        const file = confirmedMatch[1];
        const count = confirmedMatch[2] ? Number(confirmedMatch[2]) : 1;
        return t('transactionsPage.subtitle.confirmedReceipt', { file, count });
      }
      const importedMatch = tx.description.match(/^Imported from bank statement\s+(.+)$/i);
      if (importedMatch) {
        const file = importedMatch[1];
        return t('transactionsPage.subtitle.bankImport', { file });
      }
      return tx.description;
    }
    return null;
  };

  return (
    <div className="space-y-6">
      {/* Deterministic Filtered Totals Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="relative overflow-hidden rounded-[24px] border border-[#9FCAB4] bg-gradient-to-br from-[#D5ECE0] via-[#E5F4EC] to-[#F3FAF6] p-5 shadow-[0_12px_28px_-10px_rgba(23,61,53,0.18),0_3px_10px_-3px_rgba(23,61,53,0.08)] dark:border-[#2E5E4E] dark:from-[#163B30] dark:via-[#143028] dark:to-[#102620] dark:shadow-[0_14px_34px_-10px_rgba(0,0,0,0.5),0_4px_12px_-4px_rgba(0,0,0,0.3)]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#1D4A3E] dark:text-[#B9D9CB]">
              {t('transactionsPage.kpi.filteredIncome', { count: filtered.filter((t) => t.type === 'income').length })}
            </p>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#173D35] text-[#ECF8F2] shadow-[0_4px_12px_-2px_rgba(23,61,53,0.38)] ring-4 ring-[#173D35]/10 dark:bg-[#236350] dark:text-[#D8FAEA] dark:ring-[#7CD4B2]/15">
              <TrendingUp className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="mt-3 truncate tabular-nums text-2xl font-bold tracking-tight text-[#11332B] dark:text-[#96E6C6]">
            {formatMoney(summary.totalIncome)}
          </p>
        </div>

        <div className="relative overflow-hidden rounded-[24px] border border-[#E6B19E] bg-gradient-to-br from-[#F9DDD2] via-[#FBEAE3] to-[#FEF5F1] p-5 shadow-[0_12px_28px_-10px_rgba(184,87,66,0.18),0_3px_10px_-3px_rgba(184,87,66,0.08)] dark:border-[#5D3930] dark:from-[#38211C] dark:via-[#2C1C19] dark:to-[#211816] dark:shadow-[0_14px_34px_-10px_rgba(0,0,0,0.5),0_4px_12px_-4px_rgba(0,0,0,0.3)]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#6E3426] dark:text-[#E8BDB0]">
              {t('transactionsPage.kpi.filteredExpenses', { count: filtered.filter((t) => t.type === 'expense' && !isDeductionCreditTransaction(t)).length })}
            </p>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#B84E38] text-[#FFF4F0] shadow-[0_4px_12px_-2px_rgba(184,78,56,0.38)] ring-4 ring-[#B84E38]/12 dark:bg-[#9C4230] dark:text-[#FFE2D8] dark:ring-[#F4A28C]/15">
              <TrendingDown className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="mt-3 truncate tabular-nums text-2xl font-bold tracking-tight text-[#4D2016] dark:text-[#F9D5CA]">
            {formatMoney(summary.totalExpenses)}
          </p>
        </div>

        <div className="relative overflow-hidden rounded-[24px] border border-[#B2C9C8] bg-gradient-to-br from-[#DCECEB] via-[#E9F3F3] to-[#F5FAFA] p-5 shadow-[0_12px_28px_-10px_rgba(40,94,107,0.16),0_3px_10px_-3px_rgba(40,94,107,0.08)] dark:border-[#2F5256] dark:from-[#173236] dark:via-[#142A2E] dark:to-[#102124] dark:shadow-[0_14px_34px_-10px_rgba(0,0,0,0.5),0_4px_12px_-4px_rgba(0,0,0,0.3)]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#234C54] dark:text-[#B5D7DC]">
              {t('transactionsPage.kpi.deductionsCredits', { count: filtered.filter((t) => isDeductionCreditTransaction(t)).length })}
            </p>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#285E6B] text-[#EFF8F9] shadow-[0_4px_12px_-2px_rgba(40,94,107,0.38)] ring-4 ring-[#285E6B]/12 dark:bg-[#2E6E7C] dark:text-[#DFF6F9] dark:ring-[#89CBD9]/15">
              <ShieldCheck className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="mt-3 truncate tabular-nums text-2xl font-bold tracking-tight text-[#15363D] dark:text-[#98DAE3]">
            {formatMoney(summary.totalDeductionsCredits)}
          </p>
        </div>

        <div className="relative overflow-hidden rounded-[24px] border border-[#DFC484] bg-gradient-to-br from-[#F4E4BC] via-[#F9EED2] to-[#FDF8EB] p-5 shadow-[0_12px_28px_-10px_rgba(154,113,36,0.18),0_3px_10px_-3px_rgba(154,113,36,0.08)] dark:border-[#5D4E29] dark:from-[#342C16] dark:via-[#292415] dark:to-[#1F1D14] dark:shadow-[0_14px_34px_-10px_rgba(0,0,0,0.5),0_4px_12px_-4px_rgba(0,0,0,0.3)]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#634813] dark:text-[#E6CF99]">
              {t('transactionsPage.kpi.incomeMinusExpenses')}
            </p>
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#9A6E1C] text-[#FFF9EC] shadow-[0_4px_12px_-2px_rgba(154,110,28,0.38)] ring-4 ring-[#9A6E1C]/12 dark:bg-[#8A621B] dark:text-[#FFF0CE] dark:ring-[#D9B66F]/15">
              <Wallet className="h-3.5 w-3.5" />
            </span>
          </div>
          <p
            className={`mt-3 truncate tabular-nums text-2xl font-bold tracking-tight ${
              summary.incomeMinusExpenses < 0
                ? 'text-[#A8322C] dark:text-[#F69D85]'
                : 'text-[#173D35] dark:text-[#E8C97E]'
            }`}
          >
            {formatMoney(summary.incomeMinusExpenses)}
          </p>
        </div>
      </div>

      {duplicatePairs.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-[24px] border border-[#DFC484]/85 bg-gradient-to-br from-[#FBF2DA] via-[#FCF7E8] to-[#FEFBF3] p-4 text-xs text-[#6B5018] shadow-[0_10px_24px_-12px_rgba(154,113,36,0.18)] dark:border-[#5D4E29] dark:from-[#302815] dark:via-[#252013] dark:to-[#1D1A12] dark:text-[#E6CC90]">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#A06218] dark:text-[#D9B66F]" />
            <div>
              <p className="font-semibold">{t('transactionsPage.duplicate.title')}</p>
              <p className="mt-0.5">
                {t('transactionsPage.duplicate.desc', {
                  merchant: duplicatePairs[0].tx1.merchant,
                  amount: formatMoney(duplicatePairs[0].tx1.amount),
                  date: formatDate(duplicatePairs[0].tx1.transaction_date),
                })}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDuplicateConfirmed(true)}
            className="rounded-2xl bg-gradient-to-b from-[#1D4B41] to-[#173D35] px-4 py-2 text-xs font-medium text-white shadow-[0_8px_20px_-8px_rgba(23,61,53,0.45)] transition-all duration-150 hover:-translate-y-0.5 hover:from-[#235A4E] hover:to-[#1C4A40] hover:shadow-[0_12px_24px_-8px_rgba(23,61,53,0.52)] dark:from-[#2E7564] dark:to-[#266254] dark:hover:from-[#368875] dark:hover:to-[#2D7362] whitespace-nowrap shrink-0"
          >
            {t('transactionsPage.duplicate.button')}
          </button>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="relative w-full max-w-xl flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#7B8681]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('transactionsPage.searchPlaceholder')}
              className="w-full rounded-xl border border-[#DDD8CE] bg-white py-2 pl-10 pr-3 text-sm text-[#1E2421] placeholder:text-[#8E9792] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#132420] dark:text-[#F4F2EC]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-2xl border border-[#E6E2D8]/90 bg-gradient-to-b from-white to-[#FAF8F3] p-1 shadow-[0_6px_20px_-8px_rgba(23,61,53,0.10)] dark:border-[#243E37] dark:from-[#162924] dark:to-[#12221E] dark:shadow-[0_6px_20px_-8px_rgba(0,0,0,0.4)]">
              {(
                [
                  { id: 'all', label: t('transactionsPage.tabs.all') },
                  { id: 'income', label: t('transactionsPage.tabs.income') },
                  { id: 'expense', label: t('transactionsPage.tabs.expense') },
                  { id: 'deduction', label: t('transactionsPage.tabs.deduction') },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTypeFilter(opt.id)}
                  className={`rounded-xl px-2.5 py-1 text-xs font-medium transition-all duration-150 whitespace-nowrap shrink-0 ${
                    typeFilter === opt.id
                      ? 'bg-gradient-to-b from-[#1D4B41] to-[#173D35] text-white shadow-[0_4px_12px_-4px_rgba(23,61,53,0.45)] dark:from-[#2F7867] dark:to-[#266254]'
                      : 'text-[#56615C] hover:bg-[#F3EFE6]/70 hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:bg-[#1B332D] dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <select
              aria-label={t('transactionsPage.filters.taxYearAria')}
              value={taxYearFilter}
              onChange={(e) => setTaxYearFilter(e.target.value)}
              disabled={periodFilter === 'custom'}
              className="rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-xs text-[#323C37] focus:border-[#173D35] focus:outline-none disabled:opacity-50 dark:border-[#29443C] dark:bg-[#132420] dark:text-[#E5ECE8]"
            >
              {availableTaxYears.map((yr) => (
                <option key={yr} value={yr}>
                  {yr === 'all' ? t('transactionsPage.filters.allYears') : t('transactionsPage.filters.taxYear', { yr })}
                </option>
              ))}
            </select>

            <select
              aria-label={t('transactionsPage.filters.periodAria')}
              value={periodFilter}
              onChange={(e) => setPeriodFilter(e.target.value)}
              className="rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-xs text-[#323C37] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#132420] dark:text-[#E5ECE8]"
            >
              <option value="full">{t('transactionsPage.filters.fullPeriod')}</option>
              <option value="q1">{t('transactionsPage.filters.q1')}</option>
              <option value="q2">{t('transactionsPage.filters.q2')}</option>
              <option value="q3">{t('transactionsPage.filters.q3')}</option>
              <option value="q4">{t('transactionsPage.filters.q4')}</option>
              <option value="custom">{t('transactionsPage.filters.customRange')}</option>
            </select>

            <select
              aria-label={t('transactionsPage.filters.categoryAria')}
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-xs text-[#323C37] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#132420] dark:text-[#E5ECE8]"
            >
              <option value="all">{t('transactionsPage.filters.allCategories')}</option>
              {allCategories.map((c) => (
                <option key={c} value={c}>
                  {translateCategory(c, t)}
                </option>
              ))}
            </select>

            <select
              aria-label={t('transactionsPage.filters.statusAria')}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'verified' | 'recorded')}
              className="rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-xs text-[#323C37] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#132420] dark:text-[#E5ECE8]"
            >
              <option value="all">{t('transactionsPage.filters.allStatuses')}</option>
              <option value="verified">{t('transactionsPage.filters.verifiedOnly')}</option>
              <option value="recorded">{t('transactionsPage.filters.recorded')}</option>
            </select>
          </div>

          <PageActionsSlot />
        </div>

        {(periodFilter === 'custom' || hasActiveFilters) && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5E1D8] bg-[#FAF8F4] px-4 py-2.5 text-xs dark:border-[#223A34] dark:bg-[#0F1E1A]">
            <div className="flex flex-wrap items-center gap-3">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#173D35] dark:text-[#D9B66F]">
                <Calendar className="h-3.5 w-3.5" />
                {activeScopeSummary}
              </span>
              {typeFilter !== 'all' && (
                <span className="text-[#56615C] dark:text-[#A5B9A5]">
                  · {t('transactionsPage.filters.showing', {
                    type:
                      typeFilter === 'income'
                        ? t('transactionsPage.tabs.income')
                        : typeFilter === 'deduction'
                          ? t('transactionsPage.tabs.deduction')
                          : t('transactionsPage.tabs.expense'),
                  })}
                </span>
              )}
              {periodFilter === 'custom' && (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-1.5 text-[#56615C] dark:text-[#A5B9A5]">
                    <span>{t('transactionsPage.filters.from')}</span>
                    <input
                      type="date"
                      value={customStart}
                      onChange={(e) => setCustomStart(e.target.value)}
                      className="rounded-lg border border-[#DDD8CE] bg-white px-2 py-1 tabular-nums text-xs text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#132420] dark:text-[#F4F2EC]"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 text-[#56615C] dark:text-[#A5B9A5]">
                    <span>{t('transactionsPage.filters.to')}</span>
                    <input
                      type="date"
                      value={customEnd}
                      onChange={(e) => setCustomEnd(e.target.value)}
                      className="rounded-lg border border-[#DDD8CE] bg-white px-2 py-1 tabular-nums text-xs text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#132420] dark:text-[#F4F2EC]"
                    />
                  </label>
                </div>
              )}
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="inline-flex items-center gap-1 font-medium text-[#173D35] hover:underline dark:text-[#D9B66F] whitespace-nowrap"
              >
                <RotateCcw className="h-3 w-3" />
                {t('transactionsPage.filters.reset')}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Ledger Table */}
      <div className="overflow-hidden rounded-[24px] border border-[#E6E2D8]/85 bg-gradient-to-b from-white via-[#FDFCF9] to-[#F8F5ED]/75 shadow-[0_12px_32px_-12px_rgba(23,61,53,0.10),0_2px_10px_-2px_rgba(23,61,53,0.04)] dark:border-[#223A34] dark:from-[#162924] dark:via-[#132420] dark:to-[#0F1E1A] dark:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.42),0_4px_12px_-4px_rgba(0,0,0,0.24)]">
        {filtered.length === 0 ? (
          <div className="p-6">
            <EmptyState
              pennyMood="helpful"
              title={
                transactions.length === 0
                  ? t('transactionsPage.empty.title')
                  : typeFilter === 'income'
                    ? t('transactionsPage.empty.noIncome')
                    : typeFilter === 'expense'
                      ? t('transactionsPage.empty.noExpense')
                      : typeFilter === 'deduction'
                        ? t('transactionsPage.empty.noDeduction')
                        : t('transactionsPage.empty.noMatch')
              }
              description={
                transactions.length === 0
                  ? t('transactionsPage.empty.desc')
                  : t('transactionsPage.empty.noMatchDesc', { scope: activeScopeSummary })
              }
              actionLabel={transactions.length === 0 ? t('transactionsPage.empty.action') : hasActiveFilters ? t('transactionsPage.filters.reset') : t('transactionsPage.empty.action')}
              onAction={transactions.length === 0 ? openNewForm : hasActiveFilters ? resetAllFilters : openNewForm}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#EFECE3] text-xs font-medium text-[#6B7671] dark:border-[#1E352F] dark:text-[#9AA9A2]">
                  <th className="px-5 py-3.5">{t('transactionsPage.columns.date')}</th>
                  <th className="px-4 py-3.5">{t('transactionsPage.columns.merchantDescription')}</th>
                  <th className="px-4 py-3.5">{t('transactionsPage.columns.category')}</th>
                  <th className="px-4 py-3.5">{t('transactionsPage.columns.status')}</th>
                  <th className="px-4 py-3.5 text-right">{t('transactionsPage.columns.amount')}</th>
                  <th className="px-5 py-3.5 text-right">{t('transactionsPage.columns.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2EFE8] dark:divide-[#1B312B]">
                {filtered.map((tx) => (
                  <tr
                    key={tx.id}
                    className="transition-colors hover:bg-[#FAF8F4] dark:hover:bg-[#182E29]"
                  >
                    <td className="px-5 py-3.5 tabular-nums text-xs text-[#56615C] tabular-nums dark:text-[#A5B9A5] whitespace-nowrap">
                      {formatDate(tx.transaction_date)}
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-[#1E2421] dark:text-[#F4F2EC]">{tx.merchant}</span>
                        {tx.receipt_document_id && (
                          <span
                            title={docNameMap.get(tx.receipt_document_id) || t('transactionsPage.receiptAttached')}
                            className="text-[#173D35] dark:text-[#D9B66F]"
                          >
                            <Paperclip className="h-3.5 w-3.5" />
                          </span>
                        )}
                      </div>
                      {renderRowSubtitle(tx) && (
                        <p className="mt-0.5 max-w-xs truncate text-xs text-[#6B7671] dark:text-[#9AA9A2]">
                          {renderRowSubtitle(tx)}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-[#56615C] dark:text-[#C5D2CB] whitespace-nowrap">
                      {translateCategory(tx.category, t)}
                    </td>
                    <td className="px-4 py-3.5">
                      {tx.status === 'verified' ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1E6B52] dark:text-[#7CD4B2]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          {t('transactionsPage.status.verified')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#56615C] dark:text-[#A5B9A5]">
                          <Clock className="h-3.5 w-3.5" />
                          {t('transactionsPage.status.recorded')}
                        </span>
                      )}
                    </td>
                    <td
                      className={`px-4 py-3.5 text-right tabular-nums text-sm font-medium tabular-nums whitespace-nowrap ${
                        tx.type === 'income'
                          ? 'text-[#1E6B52] dark:text-[#7CD4B2]'
                          : 'text-[#1E2421] dark:text-[#F4F2EC]'
                      }`}
                    >
                      {tx.type === 'income' ? '+' : '−'}
                      {formatMoney(tx.amount)}
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setDetailTx(tx)}
                          title={t('transactionsPage.tooltip.view')}
                          aria-label={t('transactionsPage.tooltip.view')}
                          className="rounded-lg p-1.5 text-[#6B7671] hover:bg-[#EFECE3] hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:bg-[#1E3630] dark:hover:text-white"
                        >
                          <Eye className="h-4 w-4" />
                        </button>
                        {tx.status === 'verified' ? (
                          <span
                            tabIndex={0}
                            title={t('transactionsPage.tooltip.verified')}
                            aria-label={t('transactionsPage.tooltip.verified')}
                            className="group relative inline-flex items-center justify-center rounded-lg p-1.5 text-[#6B7671] focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#173D35] dark:text-[#A5B9A5] dark:focus-visible:outline-[#D9B66F]"
                          >
                            <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                            <span
                              role="tooltip"
                              className="pointer-events-none absolute bottom-full right-0 z-30 mb-1.5 rounded-lg bg-[#173D35] px-2.5 py-1 text-[11px] font-medium text-white opacity-0 shadow-md transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 whitespace-nowrap dark:bg-[#F4F2EC] dark:text-[#122621]"
                            >
                              {t('transactionsPage.tooltip.verified')}
                            </span>
                          </span>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditForm(tx)}
                              title={t('transactionsPage.tooltip.edit')}
                              aria-label={t('transactionsPage.tooltip.edit')}
                              className="rounded-lg p-1.5 text-[#6B7671] hover:bg-[#EFECE3] hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:bg-[#1E3630] dark:hover:text-white"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(tx)}
                              title={t('transactionsPage.tooltip.delete')}
                              aria-label={t('transactionsPage.tooltip.delete')}
                              className="rounded-lg p-1.5 text-[#6B7671] hover:bg-[#FDF3F0] hover:text-[#B5413B] dark:text-[#A5B9A5] dark:hover:bg-[#2A1714] dark:hover:text-[#F4A28C]"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Transaction Modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D1916]/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-3xl border border-[#E5E1D8] bg-white p-6 shadow-xl dark:border-[#223A34] dark:bg-[#132420]">
            <div className="flex items-center justify-between border-b border-[#EFECE3] pb-4 dark:border-[#1E352F]">
              <h2 className="font-display text-lg font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                {editingTx ? t('transactionsPage.modal.editTitle') : t('transactionsPage.modal.newTitle')}
              </h2>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                aria-label={t('transactionsPage.modal.closeModal')}
                className="rounded-lg p-1 text-[#7B8681] hover:bg-[#F7F5EF] hover:text-[#1E2421] dark:hover:bg-[#1C332D]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError && (
              <div className="mt-4 rounded-xl border border-[#F0C7BF] bg-[#FDF3F0] p-3 text-xs text-[#98362B] dark:border-[#5C2D26] dark:bg-[#2A1714] dark:text-[#F4A28C]">
                {formError}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-4 space-y-4">
              <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[#F7F5EF] p-1 dark:bg-[#0E1C18]">
                <button
                  type="button"
                  onClick={() => handleBucketSwitch('expense')}
                  className={`rounded-lg py-2 text-xs font-medium transition-colors ${
                    txBucket === 'expense'
                      ? 'bg-[#173D35] text-white shadow-xs dark:bg-[#2A6B5C]'
                      : 'text-[#56615C] dark:text-[#A5B9A5]'
                  }`}
                >
                  {t('transactionsPage.modal.expense')}
                </button>
                <button
                  type="button"
                  onClick={() => handleBucketSwitch('income')}
                  className={`rounded-lg py-2 text-xs font-medium transition-colors ${
                    txBucket === 'income'
                      ? 'bg-[#173D35] text-white shadow-xs dark:bg-[#2A6B5C]'
                      : 'text-[#56615C] dark:text-[#A5B9A5]'
                  }`}
                >
                  {t('transactionsPage.modal.income')}
                </button>
                <button
                  type="button"
                  onClick={() => handleBucketSwitch('deduction')}
                  className={`rounded-lg px-2 py-2 text-xs font-medium transition-colors ${
                    txBucket === 'deduction'
                      ? 'bg-[#173D35] text-white shadow-xs dark:bg-[#2A6B5C]'
                      : 'text-[#56615C] dark:text-[#A5B9A5]'
                  }`}
                >
                  {t('transactionsPage.modal.deductions')}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                    {t('transactionsPage.modal.amount')}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0.00"
                    className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                    {t('transactionsPage.modal.date')}
                  </label>
                  <input
                    type="date"
                    required
                    value={txDate}
                    onChange={(e) => setTxDate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                    {t('transactionsPage.modal.category')}
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                  >
                    {(txBucket === 'income'
                      ? INCOME_CATEGORIES
                      : txBucket === 'deduction'
                        ? DEDUCTION_CREDIT_CATEGORIES
                        : EXPENSE_CATEGORIES
                    ).map((c) => (
                      <option key={c} value={c}>
                        {translateCategory(c, t)}
                      </option>
                    ))}
                    {txBucket === 'deduction' &&
                      !DEDUCTION_CREDIT_CATEGORIES.includes(category as never) &&
                      category && <option value={category}>{translateCategory(category, t)}</option>}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                    {txBucket === 'income'
                      ? t('transactionsPage.modal.payerEmployer')
                      : txBucket === 'deduction'
                        ? t('transactionsPage.modal.institutionCharity')
                        : t('transactionsPage.modal.merchantVendor')}
                  </label>
                  <input
                    type="text"
                    required
                    value={merchant}
                    onChange={(e) => setMerchant(e.target.value)}
                    placeholder={
                      txBucket === 'income'
                        ? 'e.g., Northstar Systems'
                        : txBucket === 'deduction'
                          ? 'e.g., Questrade RRSP or Red Cross'
                          : 'e.g., Staples Canada'
                    }
                    className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                  {t('transactionsPage.modal.description')}
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Purpose or invoice reference"
                  className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                  {t('transactionsPage.modal.attachDoc')}
                </label>
                <select
                  value={receiptDocId}
                  onChange={(e) => setReceiptDocId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                >
                  <option value="">{t('transactionsPage.modal.noDoc')}</option>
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
                  onClick={() => setFormOpen(false)}
                  className="rounded-xl border border-[#DDD8CE] px-4 py-2 text-sm font-medium text-[#323C37] hover:bg-[#F7F5EF] dark:border-[#29443C] dark:text-[#E5ECE8] dark:hover:bg-[#1B332D]"
                >
                  {t('transactionsPage.modal.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-2xl bg-gradient-to-b from-[#1D4B41] to-[#173D35] px-4 py-2 text-sm font-medium text-white shadow-[0_8px_20px_-8px_rgba(23,61,53,0.45)] transition-all duration-150 hover:-translate-y-0.5 hover:from-[#235A4E] hover:to-[#1C4A40] hover:shadow-[0_12px_24px_-8px_rgba(23,61,53,0.52)] disabled:opacity-60 disabled:hover:translate-y-0 dark:from-[#2E7564] dark:to-[#266254] dark:hover:from-[#368875] dark:hover:to-[#2D7362]"
                >
                  {saving ? t('transactionsPage.modal.saving') : editingTx ? t('transactionsPage.modal.update') : t('transactionsPage.modal.save')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Transaction Details Modal */}
      {detailTx && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0D1916]/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-3xl border border-[#E5E1D8] bg-white p-6 shadow-xl dark:border-[#223A34] dark:bg-[#132420]">
            <div className="flex items-center justify-between border-b border-[#EFECE3] pb-4 dark:border-[#1E352F]">
              <h3 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                {t('transactionsPage.modal.detailsTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setDetailTx(null)}
                aria-label={t('transactionsPage.modal.closeDetails')}
                className="rounded-lg p-1 text-[#7B8681] hover:bg-[#F7F5EF] hover:text-[#1E2421] dark:hover:bg-[#1C332D]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-[#56615C] dark:text-[#A5B9A5]">{t('transactionsPage.columns.status')}</dt>
                <dd className="font-medium capitalize text-[#1E2421] dark:text-[#F4F2EC]">
                  {detailTx.type === 'income'
                    ? t('transactionsPage.tabs.income')
                    : isDeductionCreditTransaction(detailTx)
                      ? t('transactionsPage.tabs.deduction')
                      : t('transactionsPage.tabs.expense')}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#56615C] dark:text-[#A5B9A5]">{t('transactionsPage.columns.amount')}</dt>
                <dd className="tabular-nums font-semibold text-[#1E2421] tabular-nums dark:text-[#F4F2EC]">
                  {formatMoney(detailTx.amount)}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#56615C] dark:text-[#A5B9A5]">{t('transactionsPage.columns.date')}</dt>
                <dd className="tabular-nums text-[#1E2421] tabular-nums dark:text-[#F4F2EC]">
                  {formatDate(detailTx.transaction_date)}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#56615C] dark:text-[#A5B9A5]">{t('transactionsPage.columns.category')}</dt>
                <dd className="text-[#1E2421] dark:text-[#F4F2EC]">
                  {translateCategory(detailTx.category, t)}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#56615C] dark:text-[#A5B9A5]">{t('transactionsPage.columns.merchantDescription')}</dt>
                <dd className="text-[#1E2421] dark:text-[#F4F2EC]">{detailTx.merchant}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-[#56615C] dark:text-[#A5B9A5]">{t('transactionsPage.columns.status')}</dt>
                <dd>
                  {detailTx.status === 'verified' ? (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#1E6B52] dark:text-[#7CD4B2]">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {t('transactionsPage.status.verified')}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-[#56615C] dark:text-[#A5B9A5]">
                      <Clock className="h-3.5 w-3.5" />
                      {t('transactionsPage.status.recorded')}
                    </span>
                  )}
                </dd>
              </div>
              <div className="border-t border-[#EFECE3] pt-3 dark:border-[#1E352F]">
                <dt className="text-xs text-[#56615C] dark:text-[#A5B9A5]">{t('transactionsPage.modal.description')}</dt>
                <dd className="mt-1 text-[#1E2421] dark:text-[#E5ECE8]">{detailTx.description || '—'}</dd>
              </div>
              {detailTx.receipt_document_id && (
                <div className="border-t border-[#EFECE3] pt-3 dark:border-[#1E352F]">
                  <dt className="text-xs text-[#56615C] dark:text-[#A5B9A5]">Linked Receipt</dt>
                  <dd className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-[#173D35] dark:text-[#D9B66F]">
                    <Paperclip className="h-3.5 w-3.5" />
                    {docNameMap.get(detailTx.receipt_document_id) || 'Attached Document'}
                  </dd>
                </div>
              )}
            </dl>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('transactionsPage.modal.deleteTitle')}
        description={
          deleteTarget
            ? t('transactionsPage.modal.deleteDesc', {
                type: deleteTarget.type,
                merchant: deleteTarget.merchant,
                amount: formatMoney(deleteTarget.amount),
                date: formatDate(deleteTarget.transaction_date),
              })
            : ''
        }
        confirmLabel={t('transactionsPage.modal.deleteConfirm')}
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          const id = deleteTarget.id;
          setDeleteTarget(null);
          await onDeleteTransaction(id);
        }}
      />
    </div>
  );
}
