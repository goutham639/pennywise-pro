import type { Transaction } from '../types';
import i18n from '../i18n';

export function formatMoney(amount: number): string {
  const lng = i18n.language || 'en';
  const locale = lng.startsWith('fr') ? 'fr-CA' : 'en-CA';
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'CAD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safe);
}

export function formatDate(dateString: string): string {
  if (!dateString) return '';
  const lng = i18n.language || 'en';
  const locale = lng.startsWith('fr') ? 'fr-CA' : 'en-CA';
  try {
    const cleanDate = dateString.split('T')[0];
    const parts = cleanDate.split('-');
    let d: Date;
    if (parts.length === 3) {
      const year = Number(parts[0]);
      const month = Number(parts[1]);
      const day = Number(parts[2]);
      if (Number.isInteger(year) && Number.isInteger(month) && Number.isInteger(day)) {
        d = new Date(year, month - 1, day);
      } else {
        d = new Date(dateString);
      }
    } else {
      d = new Date(dateString);
    }
    if (isNaN(d.getTime())) return dateString;
    return new Intl.DateTimeFormat(locale, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(d);
  } catch {
    return dateString;
  }
}

export function formatPercent(value: number): string {
  const lng = i18n.language || 'en';
  const locale = lng.startsWith('fr') ? 'fr-CA' : 'en-CA';
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(safe / 100);
}

const cadFormatter = new Intl.NumberFormat('en-CA', {
  style: 'currency',
  currency: 'CAD',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatCAD(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return cadFormatter.format(safe);
}

export function getCraReferenceUrl(ref: { url: string; urlFr?: string }, language?: string): string {
  const isFrench = language === 'fr' || language?.startsWith('fr');
  return isFrench && ref.urlFr ? ref.urlFr : ref.url;
}

export function formatCADWhole(amount: number): string {
  const lng = i18n.language || 'en';
  const locale = lng.startsWith('fr') ? 'fr-CA' : 'en-CA';
  const safe = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'CAD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(safe);
}

const SHORT_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const FRENCH_MONTH_NAMES = [
  'janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juill.', 'août', 'sept.', 'oct.', 'nov.', 'déc.',
];

// "Mar 1, 2027" in English, "1 mars 2027" in French (follows the UI language).
function formatShortDateParts(year: number, monthIndex: number, day: number, language?: string): string {
  const isFrench = (language || i18n.language || 'en').toLowerCase().startsWith('fr');
  return isFrench
    ? `${day} ${FRENCH_MONTH_NAMES[monthIndex]} ${year}`
    : `${SHORT_MONTH_NAMES[monthIndex]} ${day}, ${year}`;
}

// Pass language 'en' for text that is stored (e.g. notifications) rather than displayed.
export function formatShortDate(isoDate: string, language?: string): string {
  if (!isoDate) return '—';
  const parts = isoDate.split('T')[0].split('-');
  if (parts.length === 3) {
    const year = Number(parts[0]);
    const month = Number(parts[1]);
    const day = Number(parts[2]);
    if (
      Number.isInteger(year) &&
      Number.isInteger(month) &&
      Number.isInteger(day) &&
      month >= 1 &&
      month <= 12 &&
      day >= 1 &&
      day <= 31
    ) {
      return formatShortDateParts(year, month - 1, day, language);
    }
  }
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return formatShortDateParts(parsed.getFullYear(), parsed.getMonth(), parsed.getDate(), language);
}

export function getTodayIsoDate(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isAppointmentPast(
  apt: { appointment_date: string; start_time: string },
  now: Date = new Date(),
): boolean {
  if (!apt.appointment_date) return false;
  const dateParts = apt.appointment_date.split('T')[0].split('-').map(Number);
  if (dateParts.length !== 3 || dateParts.some((n) => !Number.isFinite(n))) return false;
  const timeParts = (apt.start_time || '00:00').split(':').map(Number);
  const hours = Number.isFinite(timeParts[0]) ? timeParts[0] : 0;
  const minutes = Number.isFinite(timeParts[1]) ? timeParts[1] : 0;
  const aptStart = new Date(dateParts[0], dateParts[1] - 1, dateParts[2], hours, minutes, 0, 0);
  if (Number.isNaN(aptStart.getTime())) return false;
  return aptStart.getTime() < now.getTime();
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

const UPPERCASE_NAME_SUFFIXES = new Set([
  'CPA',
  'CFA',
  'CFP',
  'MBA',
  'MD',
  'JD',
  'LLB',
  'PHD',
  'II',
  'III',
  'IV',
]);

export function normalizeFullName(value?: string | null): string {
  const collapsed = (value ?? '').trim().replace(/\s+/g, ' ');
  if (!collapsed) return '';
  return collapsed
    .split(' ')
    .map((word) => {
      const bare = word.replace(/[,.;:]+$/, '');
      if (bare === bare.toUpperCase() && UPPERCASE_NAME_SUFFIXES.has(bare)) {
        return word;
      }
      return word.replace(
        /(^|['’\-])(\p{L})(\p{L}*)/gu,
        (_match, sep: string, first: string, rest: string) =>
          `${sep}${first.toUpperCase()}${rest.toLowerCase()}`,
      );
    })
    .join(' ');
}

export function formatDisplayName(fullName?: string | null, fallbackEmail?: string | null): string {
  const normalized = normalizeFullName(fullName);
  if (!normalized) {
    return (fallbackEmail ?? '').trim();
  }
  return normalized;
}

export function formatFirstName(
  fullName?: string | null,
  fallback?: string | null,
): string {
  const formattedFull = formatDisplayName(fullName);
  if (formattedFull) {
    return formattedFull.split(/\s+/)[0];
  }
  const fb = (fallback ?? '').trim();
  if (!fb) return '';
  if (fb.includes('@')) {
    const localPart = fb.split('@')[0];
    return formatDisplayName(localPart) || fb;
  }
  return fb;
}

const DEDUCTION_CREDIT_CATEGORY_SET = new Set<string>([
  'RRSP Contributions',
  'Charitable Donations',
  'RRSP / Charitable',
  'RRSP Contribution',
  'Charitable Donation',
]);

export function isDeductionCreditCategory(category?: string | null): boolean {
  const normalized = (category ?? '').trim();
  if (!normalized) return false;
  if (DEDUCTION_CREDIT_CATEGORY_SET.has(normalized)) return true;
  const lower = normalized.toLowerCase();
  return lower.includes('rrsp') || lower.includes('charit');
}

export function isDeductionCreditTransaction(tx: Pick<Transaction, 'type' | 'category'>): boolean {
  return tx.type !== 'income' && isDeductionCreditCategory(tx.category);
}

/**
 * Deterministic financial summary calculation using exact integer-cent math
 * to prevent floating-point drift. Never relies on AI arithmetic.
 * RRSP contributions and charitable donations are tracked in a separate
 * Deductions & credits bucket and excluded from Total Expenses.
 */
export function getCleanTransactionsWithoutDuplicates(transactions: Transaction[]): Transaction[] {
  const processedIds = new Set<string>();
  const result: Transaction[] = [];

  for (let i = 0; i < transactions.length; i++) {
    const t1 = transactions[i];
    if (processedIds.has(t1.id)) continue;

    let current = { ...t1 };
    for (let j = i + 1; j < transactions.length; j++) {
      const t2 = transactions[j];
      if (processedIds.has(t2.id)) continue;

      if (
        t1.client_id === t2.client_id &&
        t1.type === t2.type &&
        Math.abs(Number(t1.amount) - Number(t2.amount)) < 0.01
      ) {
        const date1 = new Date(t1.transaction_date).getTime();
        const date2 = new Date(t2.transaction_date).getTime();
        const dayDiff = Math.abs(date1 - date2) / (1000 * 60 * 60 * 24);

        if (dayDiff <= 3) {
          processedIds.add(t2.id);
          if (!current.receipt_document_id && t2.receipt_document_id) {
            current.receipt_document_id = t2.receipt_document_id;
          }
        }
      }
    }
    result.push(current);
  }
  return result;
}

export function calculateFinancialSummary(transactions: Transaction[]) {
  const cleanTransactions = getCleanTransactionsWithoutDuplicates(transactions);
  let incomeCents = 0;
  let expenseCents = 0;
  let deductionsCreditsCents = 0;
  let verifiedIncomeCents = 0;
  let verifiedExpenseCents = 0;
  let verifiedDeductionsCreditsCents = 0;

  for (const tx of cleanTransactions) {
    const cents = Math.round(Number(tx.amount) * 100);
    if (!Number.isFinite(cents) || cents <= 0) continue;
    if (tx.type === 'income') {
      incomeCents += cents;
      if (tx.status === 'verified') verifiedIncomeCents += cents;
    } else if (isDeductionCreditTransaction(tx)) {
      deductionsCreditsCents += cents;
      if (tx.status === 'verified') verifiedDeductionsCreditsCents += cents;
    } else {
      expenseCents += cents;
      if (tx.status === 'verified') verifiedExpenseCents += cents;
    }
  }

  return {
    totalIncome: incomeCents / 100,
    totalExpenses: expenseCents / 100,
    totalDeductionsCredits: deductionsCreditsCents / 100,
    incomeMinusExpenses: (incomeCents - expenseCents) / 100,
    verifiedIncome: verifiedIncomeCents / 100,
    verifiedExpenses: verifiedExpenseCents / 100,
    verifiedDeductionsCredits: verifiedDeductionsCreditsCents / 100,
    verifiedIncomeMinusExpenses: (verifiedIncomeCents - verifiedExpenseCents) / 100,
  };
}

export interface MonthlySummaryPoint {
  monthKey: string; // YYYY-MM
  label: string; // e.g. Jan 2026
  income: number;
  expenses: number;
  difference: number;
}

export function formatMonthLabel(year: number, month: number): string {
  const lng = i18n.language || 'en';
  const locale = lng.startsWith('fr') ? 'fr-CA' : 'en-CA';
  try {
    const d = new Date(year, month - 1, 1);
    if (isNaN(d.getTime())) return `${year}-${String(month).padStart(2, '0')}`;
    return new Intl.DateTimeFormat(locale, {
      month: 'short',
      year: 'numeric',
    }).format(d);
  } catch {
    return `${year}-${String(month).padStart(2, '0')}`;
  }
}

export function calculateMonthlySeries(transactions: Transaction[]): MonthlySummaryPoint[] {
  const map = new Map<string, { incomeCents: number; expenseCents: number }>();

  for (const tx of transactions) {
    const monthKey = tx.transaction_date.slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(monthKey)) continue;
    const entry = map.get(monthKey) ?? { incomeCents: 0, expenseCents: 0 };
    const cents = Math.round(Number(tx.amount) * 100);
    if (tx.type === 'income') entry.incomeCents += cents;
    else if (!isDeductionCreditTransaction(tx)) entry.expenseCents += cents;
    map.set(monthKey, entry);
  }

  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([monthKey, val]) => {
      const [y, m] = monthKey.split('-').map(Number);
      const label = formatMonthLabel(y, m);
      return {
        monthKey,
        label,
        income: val.incomeCents / 100,
        expenses: val.expenseCents / 100,
        difference: (val.incomeCents - val.expenseCents) / 100,
      };
    });
}

export interface CategoryBreakdownItem {
  category: string;
  total: number;
  count: number;
  percentage: number;
}

export function calculateCategoryBreakdown(
  transactions: Transaction[],
  type: 'income' | 'expense' | 'deduction' = 'expense',
): CategoryBreakdownItem[] {
  const cleanTransactions = getCleanTransactionsWithoutDuplicates(transactions);
  const filtered = cleanTransactions.filter((t) => {
    if (type === 'income') return t.type === 'income';
    if (type === 'deduction') return isDeductionCreditTransaction(t);
    return t.type === 'expense' && !isDeductionCreditTransaction(t);
  });
  const map = new Map<string, { cents: number; count: number }>();
  let grandTotalCents = 0;

  for (const tx of filtered) {
    const cents = Math.round(Number(tx.amount) * 100);
    grandTotalCents += cents;
    const existing = map.get(tx.category) ?? { cents: 0, count: 0 };
    existing.cents += cents;
    existing.count += 1;
    map.set(tx.category, existing);
  }

  return Array.from(map.entries())
    .map(([category, val]) => ({
      category,
      total: val.cents / 100,
      count: val.count,
      percentage: grandTotalCents > 0 ? Number(((val.cents / grandTotalCents) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.total - a.total);
}

export function filterTransactionsByDateRange(
  transactions: Transaction[],
  dateFilter: string,
  customStart?: string,
  customEnd?: string,
): Transaction[] {
  if (dateFilter === 'all') return transactions;

  return transactions.filter((tx) => {
    const d = tx.transaction_date;
    if (dateFilter === '2026') return d >= '2026-01-01' && d <= '2026-12-31';
    if (dateFilter === '2025') return d >= '2025-01-01' && d <= '2025-12-31';
    if (dateFilter === 'q1-2026') return d >= '2026-01-01' && d <= '2026-03-31';
    if (dateFilter === 'q2-2026') return d >= '2026-04-01' && d <= '2026-06-30';
    if (dateFilter === 'q3-2026') return d >= '2026-07-01' && d <= '2026-09-30';
    if (dateFilter === 'q4-2026') return d >= '2026-10-01' && d <= '2026-12-31';
    if (dateFilter === 'custom') {
      if (customStart && d < customStart) return false;
      if (customEnd && d > customEnd) return false;
      return true;
    }
    return true;
  });
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportTransactionsToCsv(transactions: Transaction[], filename: string): void {
  const headers = [
    'Date',
    'Type',
    'Category',
    'Merchant / Payer',
    'Description',
    'Amount (CAD)',
    'Verification Status',
  ];

  const rows = transactions.map((tx) => [
    tx.transaction_date,
    tx.type === 'income'
      ? 'Income'
      : isDeductionCreditTransaction(tx)
        ? 'Deductions & credits'
        : 'Expense',
    tx.category,
    tx.merchant,
    tx.description,
    Number(tx.amount).toFixed(2),
    tx.status === 'verified' ? 'Verified' : 'Recorded (Unverified)',
  ]);

  const csvContent = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export type ChartPeriodRange = '1M' | '3M' | '6M' | '1Y';

/**
 * Combines a tax-year selector ('2026' | '2025' | '2024' | 'all') with a period filter
 * ('full' | 'q1' | 'q2' | 'q3' | 'q4' | 'custom'). Strictly deterministic.
 */
export function filterTransactionsByYearAndPeriod(
  transactions: Transaction[],
  taxYear: string,
  period: string,
  customStart?: string,
  customEnd?: string,
): Transaction[] {
  return transactions.filter((tx) => {
    const d = tx.transaction_date;
    if (period === 'custom') {
      if (customStart && d < customStart) return false;
      if (customEnd && d > customEnd) return false;
      return true;
    }

    if (taxYear !== 'all') {
      if (!d.startsWith(`${taxYear}-`)) return false;
      const month = Number(d.slice(5, 7));
      if (period === 'q1') return month >= 1 && month <= 3;
      if (period === 'q2') return month >= 4 && month <= 6;
      if (period === 'q3') return month >= 7 && month <= 9;
      if (period === 'q4') return month >= 10 && month <= 12;
      return true;
    }

    // All years with quarter filter
    const month = Number(d.slice(5, 7));
    if (period === 'q1') return month >= 1 && month <= 3;
    if (period === 'q2') return month >= 4 && month <= 6;
    if (period === 'q3') return month >= 7 && month <= 9;
    if (period === 'q4') return month >= 10 && month <= 12;
    return true;
  });
}

export interface DashboardPeriodSelection {
  taxYear: number | string;
  period: string;
  customStart?: string;
  customEnd?: string;
}

export interface DashboardSummarySnapshot {
  taxYear: string;
  period: string;
  customStart?: string;
  customEnd?: string;
  periodLabel: string;
  filteredTransactions: Transaction[];
  transactionCount: number;
  summary: ReturnType<typeof calculateFinancialSummary>;
  topCategories: Array<{ category: string; total: number }>;
}

export interface PennyContextTotals {
  totalIncome: number;
  totalExpenses: number;
  incomeMinusExpenses?: number;
  verifiedIncome: number;
  verifiedExpenses: number;
  transactionCount: number;
}

export function formatDashboardPeriodLabel(selection: DashboardPeriodSelection): string {
  const taxYearStr = String(selection.taxYear);
  const isFrench = (i18n.language || 'en').toLowerCase().startsWith('fr');
  if (selection.period === 'custom') {
    const startLabel = selection.customStart ? formatShortDate(selection.customStart) : isFrench ? 'Début' : 'Start';
    const endLabel = selection.customEnd ? formatShortDate(selection.customEnd) : isFrench ? "Aujourd'hui" : 'Present';
    return isFrench
      ? `Période personnalisée (${startLabel} – ${endLabel})`
      : `Custom Range (${startLabel} – ${endLabel})`;
  }
  const periodMap: Record<string, string> = isFrench
    ? {
        full: 'Période complète',
        q1: 'T1 (janv.–mars)',
        q2: 'T2 (avr.–juin)',
        q3: 'T3 (juill.–sept.)',
        q4: 'T4 (oct.–déc.)',
      }
    : {
        full: 'Full Period',
        q1: 'Q1 (Jan–Mar)',
        q2: 'Q2 (Apr–Jun)',
        q3: 'Q3 (Jul–Sep)',
        q4: 'Q4 (Oct–Dec)',
      };
  const yearLabel = isFrench
    ? taxYearStr === 'all'
      ? "Toutes les années d'imposition"
      : `Année d'imposition ${taxYearStr}`
    : taxYearStr === 'all'
      ? 'All Tax Years'
      : `${taxYearStr} Tax Year`;
  return `${yearLabel} · ${periodMap[selection.period] ?? periodMap.full}`;
}

/**
 * Single source of truth for Dashboard KPI totals and Penny assistant context.
 * Both views must call this function with the same taxYear + period filter so
 * income, expenses, net cash flow, and transaction counts never drift.
 */
export function calculateDashboardSummary(
  transactions: Transaction[],
  selection: DashboardPeriodSelection,
): DashboardSummarySnapshot {
  const taxYearStr = String(selection.taxYear);
  const filteredTransactions = filterTransactionsByYearAndPeriod(
    transactions,
    taxYearStr,
    selection.period,
    selection.customStart,
    selection.customEnd,
  );
  const summary = calculateFinancialSummary(filteredTransactions);
  const topCategories = calculateCategoryBreakdown(filteredTransactions, 'expense')
    .slice(0, 5)
    .map((c) => ({ category: c.category, total: c.total }));

  return {
    taxYear: taxYearStr,
    period: selection.period,
    customStart: selection.period === 'custom' ? selection.customStart : undefined,
    customEnd: selection.period === 'custom' ? selection.customEnd : undefined,
    periodLabel: formatDashboardPeriodLabel(selection),
    filteredTransactions,
    // Count each purchase once (receipt + bank statement duplicates collapse), matching the
    // KPI totals above and the tax-assistant edge function's deduped count.
    transactionCount: getCleanTransactionsWithoutDuplicates(filteredTransactions).length,
    summary,
    topCategories,
  };
}

/**
 * Verifies that Penny's context totals match the Dashboard KPI totals in exact integer cents.
 * Logs an error with the field-by-field diff if any total or transaction count differs.
 */
export function verifyPennyMatchesDashboardTotals(
  pennyTotals: PennyContextTotals,
  dashboardSnapshot: DashboardSummarySnapshot,
  sourceLabel = 'Penny context',
): boolean {
  const expected = {
    totalIncome: dashboardSnapshot.summary.totalIncome,
    totalExpenses: dashboardSnapshot.summary.totalExpenses,
    incomeMinusExpenses: dashboardSnapshot.summary.incomeMinusExpenses,
    verifiedIncome: dashboardSnapshot.summary.verifiedIncome,
    verifiedExpenses: dashboardSnapshot.summary.verifiedExpenses,
    transactionCount: dashboardSnapshot.transactionCount,
  };

  const diffs: Record<string, { penny: number; dashboard: number }> = {};

  const compareMoney = (
    key: 'totalIncome' | 'totalExpenses' | 'incomeMinusExpenses' | 'verifiedIncome' | 'verifiedExpenses',
    pennyValue: number | undefined,
  ) => {
    if (pennyValue === undefined) return;
    const pennyCents = Math.round(Number(pennyValue) * 100);
    const dashCents = Math.round(Number(expected[key]) * 100);
    if (pennyCents !== dashCents) {
      diffs[key] = { penny: pennyValue, dashboard: expected[key] };
    }
  };

  compareMoney('totalIncome', pennyTotals.totalIncome);
  compareMoney('totalExpenses', pennyTotals.totalExpenses);
  compareMoney('incomeMinusExpenses', pennyTotals.incomeMinusExpenses);
  compareMoney('verifiedIncome', pennyTotals.verifiedIncome);
  compareMoney('verifiedExpenses', pennyTotals.verifiedExpenses);

  if (pennyTotals.transactionCount !== expected.transactionCount) {
    diffs.transactionCount = {
      penny: pennyTotals.transactionCount,
      dashboard: expected.transactionCount,
    };
  }

  if (Object.keys(diffs).length > 0) {
    console.error(
      `[Penny/Dashboard Totals Mismatch] ${sourceLabel} differs from Dashboard KPI totals:`,
      {
        taxYear: dashboardSnapshot.taxYear,
        period: dashboardSnapshot.period,
        periodLabel: dashboardSnapshot.periodLabel,
        diffs,
        pennyTotals,
        dashboardTotals: expected,
      },
    );
    return false;
  }

  return true;
}

/**
 * Computes income vs. expense chart series strictly from real transactions for 1M, 3M, 6M, or 1Y.
 * Anchors the lookback window to the latest transaction date in the filtered set so historical
 * tax years also chart accurately without inventing synthetic data points.
 */
export function calculateRangeSeries(
  transactions: Transaction[],
  range: ChartPeriodRange,
): MonthlySummaryPoint[] {
  if (transactions.length === 0) return [];

  const validDates = transactions
    .map((t) => t.transaction_date)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort((a, b) => a.localeCompare(b));

  if (validDates.length === 0) return [];

  const latestIso = validDates[validDates.length - 1];
  const [latestY, latestM, latestD] = latestIso.split('-').map(Number);
  const anchorDate = new Date(latestY, latestM - 1, latestD);

  if (range === '1M') {
    const cutoff = new Date(anchorDate);
    cutoff.setDate(cutoff.getDate() - 30);
    const cutoffIso = `${cutoff.getFullYear()}-${String(cutoff.getMonth() + 1).padStart(2, '0')}-${String(
      cutoff.getDate(),
    ).padStart(2, '0')}`;

    const recent = transactions.filter((t) => t.transaction_date >= cutoffIso && t.transaction_date <= latestIso);
    const byDay = new Map<string, { incomeCents: number; expenseCents: number }>();

    for (const tx of recent) {
      const key = tx.transaction_date.slice(0, 10);
      const entry = byDay.get(key) ?? { incomeCents: 0, expenseCents: 0 };
      const cents = Math.round(Number(tx.amount) * 100);
      if (tx.type === 'income') entry.incomeCents += cents;
      else if (!isDeductionCreditTransaction(tx)) entry.expenseCents += cents;
      byDay.set(key, entry);
    }

    return Array.from(byDay.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([dayKey, val]) => {
        const [y, m, d] = dayKey.split('-').map(Number);
        const label = `${SHORT_MONTH_NAMES[m - 1]} ${d}`;
        return {
          monthKey: dayKey,
          label,
          income: val.incomeCents / 100,
          expenses: val.expenseCents / 100,
          difference: (val.incomeCents - val.expenseCents) / 100,
        };
      });
  }

  const monthsCount = range === '3M' ? 3 : range === '6M' ? 6 : 12;
  const startMonthDate = new Date(latestY, latestM - 1 - (monthsCount - 1), 1);
  const startMonthKey = `${startMonthDate.getFullYear()}-${String(startMonthDate.getMonth() + 1).padStart(2, '0')}`;
  const endMonthKey = `${latestY}-${String(latestM).padStart(2, '0')}`;

  const monthlyAll = calculateMonthlySeries(transactions);
  return monthlyAll.filter((pt) => pt.monthKey >= startMonthKey && pt.monthKey <= endMonthKey);
}

/**
 * Verified CRA Federal Personal Income Tax Brackets (Illustrative Federal-Only Worksheet).
 * Explicitly excludes provincial/territorial taxes, CPP/EI, surtaxes, and non-BPA credits.
 * Source: Canada Revenue Agency (canada.ca) published annual indexed brackets.
 */
export interface FederalTaxBracketRule {
  upTo: number; // Infinity for top bracket
  rate: number; // e.g., 0.15
  label: string;
}

export interface CraTaxYearRules {
  taxYear: number;
  basicPersonalAmount: number;
  rrspAnnualCap: number;
  tfsaAnnualLimit: number;
  fhsaAnnualLimit: number;
  medicalThresholdCap: number;
  gstHstSmallSupplierThreshold: number;
  filingDeadline: string;
  selfEmployedFilingDeadline: string;
  rrspContributionDeadline: string;
  brackets: FederalTaxBracketRule[];
  isIndexedEstimate?: boolean;
}

export const CRA_TAX_YEAR_RULES: Record<number, CraTaxYearRules> = {
  2024: {
    taxYear: 2024,
    basicPersonalAmount: 15705,
    rrspAnnualCap: 31560,
    tfsaAnnualLimit: 7000,
    fhsaAnnualLimit: 8000,
    medicalThresholdCap: 2759,
    gstHstSmallSupplierThreshold: 30000,
    filingDeadline: 'April 30, 2025',
    selfEmployedFilingDeadline: 'June 15, 2025 (balance due April 30, 2025)',
    rrspContributionDeadline: 'March 3, 2025',
    brackets: [
      { upTo: 55867, rate: 0.15, label: '15.0% up to $55,867' },
      { upTo: 111733, rate: 0.205, label: '20.5% ($55,867 – $111,733)' },
      { upTo: 173205, rate: 0.26, label: '26.0% ($111,733 – $173,205)' },
      { upTo: 246752, rate: 0.29, label: '29.0% ($173,205 – $246,752)' },
      { upTo: Infinity, rate: 0.33, label: '33.0% over $246,752' },
    ],
  },
  2025: {
    taxYear: 2025,
    basicPersonalAmount: 16129,
    rrspAnnualCap: 32490,
    tfsaAnnualLimit: 7000,
    fhsaAnnualLimit: 8000,
    medicalThresholdCap: 2834,
    gstHstSmallSupplierThreshold: 30000,
    filingDeadline: 'April 30, 2026',
    selfEmployedFilingDeadline: 'June 15, 2026 (balance due April 30, 2026)',
    rrspContributionDeadline: 'March 2, 2026',
    brackets: [
      { upTo: 57375, rate: 0.15, label: '15.0% up to $57,375' },
      { upTo: 114750, rate: 0.205, label: '20.5% ($57,375 – $114,750)' },
      { upTo: 177882, rate: 0.26, label: '26.0% ($114,750 – $177,882)' },
      { upTo: 253414, rate: 0.29, label: '29.0% ($177,882 – $253,414)' },
      { upTo: Infinity, rate: 0.33, label: '33.0% over $253,414' },
    ],
  },
  2026: {
    taxYear: 2026,
    basicPersonalAmount: 16452,
    rrspAnnualCap: 33810,
    tfsaAnnualLimit: 7000,
    fhsaAnnualLimit: 8000,
    medicalThresholdCap: 2891,
    gstHstSmallSupplierThreshold: 30000,
    filingDeadline: 'April 30, 2027',
    selfEmployedFilingDeadline: 'June 15, 2027 (balance due April 30, 2027)',
    rrspContributionDeadline: 'March 1, 2027',
    isIndexedEstimate: true,
    brackets: [
      { upTo: 58523, rate: 0.15, label: '15.0% up to $58,523' },
      { upTo: 117045, rate: 0.205, label: '20.5% ($58,523 – $117,045)' },
      { upTo: 181440, rate: 0.26, label: '26.0% ($117,045 – $181,440)' },
      { upTo: 258482, rate: 0.29, label: '29.0% ($181,440 – $258,482)' },
      { upTo: Infinity, rate: 0.33, label: '33.0% over $258,482' },
    ],
  },
};

export interface FederalTaxWorksheetResult {
  rules: CraTaxYearRules;
  grossIncome: number;
  rrspDeductionApplied: number;
  illustrativeTaxableIncome: number;
  grossFederalTax: number;
  basicPersonalCredit: number;
  illustrativeFederalTaxAfterBpa: number;
  illustrativeFederalTaxWithoutRrsp: number;
  illustrativeFederalReductionFromRrsp: number;
  marginalFederalRate: number;
  effectiveFederalRate: number;
  bracketBreakdown: Array<{
    label: string;
    rate: number;
    /** Lower bound of the bracket (0 for the first). */
    from: number;
    /** Upper bound of the bracket (Infinity for the top bracket). */
    upTo: number;
    taxableInBracket: number;
    federalTaxInBracket: number;
  }>;
}

function computeProgressiveFederalTax(taxableIncome: number, brackets: FederalTaxBracketRule[]) {
  const safeIncome = Math.max(0, taxableIncome);
  let remaining = safeIncome;
  let prevCap = 0;
  let totalTax = 0;
  let marginalRate = brackets[0]?.rate ?? 0.15;

  const breakdown = brackets.map((b) => {
    const from = prevCap;
    const bandWidth = b.upTo === Infinity ? Infinity : b.upTo - prevCap;
    const taxableInBracket = Math.max(0, Math.min(remaining, bandWidth));
    const federalTaxInBracket = Math.round(taxableInBracket * b.rate * 100) / 100;
    if (taxableInBracket > 0) {
      marginalRate = b.rate;
    }
    remaining = Math.max(0, remaining - taxableInBracket);
    prevCap = b.upTo;
    totalTax += federalTaxInBracket;
    return {
      label: b.label,
      rate: b.rate,
      from,
      upTo: b.upTo,
      taxableInBracket: Math.round(taxableInBracket * 100) / 100,
      federalTaxInBracket,
    };
  });

  return {
    totalTax: Math.round(totalTax * 100) / 100,
    marginalRate,
    breakdown,
  };
}

/**
 * Explicit, transparent illustrative federal-only tax worksheet.
 * Uses only the verified CRA federal bracket table and federal Basic Personal Amount (lowest rate).
 * Does NOT calculate provincial tax, refunds, CPP/EI, or personalized CRA assessments.
 */
export function calculateFederalTaxWorksheet(params: {
  taxYear: number;
  grossIncome: number;
  plannedRrspContribution: number;
}): FederalTaxWorksheetResult {
  const rules = CRA_TAX_YEAR_RULES[params.taxYear] ?? CRA_TAX_YEAR_RULES[2025];
  const grossIncome = Math.max(0, Math.round(params.grossIncome * 100) / 100);
  const rrspDeductionApplied = Math.max(
    0,
    Math.min(grossIncome, Math.round(params.plannedRrspContribution * 100) / 100),
  );
  const illustrativeTaxableIncome = Math.max(0, Math.round((grossIncome - rrspDeductionApplied) * 100) / 100);

  const lowestRate = rules.brackets[0]?.rate ?? 0.15;
  const basicPersonalCredit = Math.round(rules.basicPersonalAmount * lowestRate * 100) / 100;

  const withRrsp = computeProgressiveFederalTax(illustrativeTaxableIncome, rules.brackets);
  const withoutRrsp = computeProgressiveFederalTax(grossIncome, rules.brackets);

  const illustrativeFederalTaxAfterBpa = Math.max(
    0,
    Math.round((withRrsp.totalTax - basicPersonalCredit) * 100) / 100,
  );
  const illustrativeFederalTaxWithoutRrsp = Math.max(
    0,
    Math.round((withoutRrsp.totalTax - basicPersonalCredit) * 100) / 100,
  );
  const illustrativeFederalReductionFromRrsp = Math.max(
    0,
    Math.round((illustrativeFederalTaxWithoutRrsp - illustrativeFederalTaxAfterBpa) * 100) / 100,
  );

  const effectiveFederalRate =
    grossIncome > 0 ? Number(((illustrativeFederalTaxAfterBpa / grossIncome) * 100).toFixed(1)) : 0;

  return {
    rules,
    grossIncome,
    rrspDeductionApplied,
    illustrativeTaxableIncome,
    grossFederalTax: withRrsp.totalTax,
    basicPersonalCredit,
    illustrativeFederalTaxAfterBpa,
    illustrativeFederalTaxWithoutRrsp,
    illustrativeFederalReductionFromRrsp,
    marginalFederalRate: Number((withRrsp.marginalRate * 100).toFixed(1)),
    effectiveFederalRate,
    bracketBreakdown: withRrsp.breakdown,
  };
}

export function translateCategory(
  categoryName: string | null | undefined,
  t: any,
): string {
  if (!categoryName) return '';
  const directKey = `categories.${categoryName}`;
  if (i18n.exists(directKey, { fallbackLng: false })) {
    return t(directKey);
  }
  const dashboardKey = `dashboard.categories.${categoryName}`;
  if (i18n.exists(dashboardKey, { fallbackLng: false })) {
    return t(dashboardKey);
  }
  if (i18n.exists(directKey)) {
    return t(directKey);
  }
  return categoryName;
}


export function formatMerchantTitleCase(raw: string): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (trimmed === trimmed.toUpperCase() && trimmed.length > 3) {
    return trimmed
      .toLowerCase()
      .split(' ')
      .map((w) => (w ? w.charAt(0).toUpperCase() + w.slice(1) : ''))
      .join(' ');
  }
  return trimmed;
}
