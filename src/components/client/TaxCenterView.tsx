import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  ArrowUpRight,
  BookOpen,
  Calculator,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  ExternalLink,
  FileText,
  Info,
  Loader2,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { CANADIAN_PROVINCES, CRA_REFERENCES } from '../../data/craReferences';
import { getCraReferenceUrl } from '../../utils/finance';
import type {
  DocumentExtraction,
  DocumentType,
  FinancialDocument,
  Transaction,
  UserProfile,
} from '../../types';
import {
  CRA_TAX_YEAR_RULES,
  calculateCategoryBreakdown,
  calculateFederalTaxWorksheet,
  calculateFinancialSummary,
  formatCAD,
  formatCADWhole,
  formatDate,
  formatMoney,
  isDeductionCreditTransaction,
} from '../../utils/finance';
import { calculateTaxDocumentChecklist } from '../../utils/taxDocuments';
import { PageActionsSlot } from '../layout/TopBarContext';
import { EmptyState, StatusLabel } from '../shared/UiPrimitives';

interface TaxCenterViewProps {
  profile: UserProfile;
  transactions: Transaction[];
  documents: FinancialDocument[];
  extractions: DocumentExtraction[];
  selectedYear: number;
  openUploadTrigger?: number;
  onUploadDocument?: (file: File, docType: DocumentType, notes: string) => Promise<void>;
  onNavigate: (
    section: string,
    options?: {
      category?: string;
      taxYear?: string;
      period?: string;
      customStart?: string;
      customEnd?: string;
      prompt?: string;
    },
  ) => void;
}

const CRA_CATEGORY_GUIDANCE: Record<string, { form: string; note: string }> = {
  'Home Office & Utilities': {
    form: 'Form T2125 / T2200',
    note: 'Workspace-in-the-home costs require eligibility & area proration.',
  },
  'Software & Subscriptions': {
    form: 'Form T2125 (Line 8810 / 9270)',
    note: 'Current business software expenses incurred to earn business income.',
  },
  'Office Supplies': {
    form: 'Form T2125 (Line 8810)',
    note: 'Consumable office items; retain itemized receipts for 6 years.',
  },
  'Professional Fees': {
    form: 'Form T2125 (Line 8860)',
    note: 'Accounting, legal, or advisory fees related to business operations.',
  },
  'Meals & Client Meetings': {
    form: 'Form T2125 (Line 8523)',
    note: 'Typically limited to 50% of reasonable business meal expenses.',
  },
  'Travel & Transit': {
    form: 'Form T2125 (Line 9200)',
    note: 'Business travel costs; retain itineraries and proof of business purpose.',
  },
  'Equipment & Hardware': {
    form: 'Form T2125 (CCA — Class 50 / 8)',
    note: 'Capital equipment is typically depreciated via Capital Cost Allowance (CCA).',
  },
  'Medical Expenses': {
    form: 'Lines 33099 / 33199',
    note: 'Eligible unreimbursed medical expenses exceeding 3% of net income or annual cap.',
  },
  'RRSP Contributions': {
    form: 'Line 20800',
    note: 'Requires official RRSP contribution receipts; subject to your annual CRA deduction limit.',
  },
  'Charitable Donations': {
    form: 'Line 34900 (Schedule 9)',
    note: 'Requires official tax receipts from registered Canadian charities.',
  },
  'RRSP / Charitable': {
    form: 'Line 20800 / Line 34900',
    note: 'Requires official RRSP contribution receipts or registered charity tax receipts.',
  },
  'Insurance & Licensing': {
    form: 'Form T2125 (Line 8690 / 8760)',
    note: 'Business liability insurance and professional membership or licensing dues.',
  },
};

function LimitInfoTooltip({ text }: { text: string }) {
  return (
    <span className="group relative inline-flex items-center align-middle">
      <button
        type="button"
        aria-label={text}
        title={text}
        className="inline-flex items-center justify-center rounded-full text-[#8E9792] transition-colors hover:text-[#173D35] focus:text-[#173D35] focus:outline-none dark:text-[#7E948A] dark:hover:text-[#D9B66F] dark:focus:text-[#D9B66F]"
      >
        <Info className="h-3.5 w-3.5" />
      </button>
      <span
        role="tooltip"
        className="pointer-events-none invisible absolute bottom-full left-1/2 z-20 mb-1.5 -translate-x-1/2 whitespace-nowrap rounded-lg bg-[#173D35] px-2.5 py-1 text-[11px] font-medium text-white opacity-0 shadow-md transition-opacity group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100 dark:bg-[#0B1714] dark:text-[#F4F2EC] dark:ring-1 dark:ring-[#29443C]"
      >
        {text}
      </span>
    </span>
  );
}

export function TaxCenterView({
  profile,
  transactions,
  documents,
  extractions,
  selectedYear,
  openUploadTrigger,
  onUploadDocument,
  onNavigate,
}: TaxCenterViewProps) {
  const { t, i18n } = useTranslation();
  const [uploadDialogItem, setUploadDialogItem] = useState<{
    id: string;
    title: string;
    description: string;
    statusDetail: string | null;
    defaultDocType: DocumentType;
    docsCount: number;
  } | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadDocType, setUploadDocType] = useState<DocumentType>('t4');
  const [uploadNotes, setUploadNotes] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [incomeBasis, setIncomeBasis] = useState<'verified' | 'recorded' | 'custom'>('recorded');
  const [customIncomeInput, setCustomIncomeInput] = useState<string>('');
  const [plannedRrspInput, setPlannedRrspInput] = useState<string>('');

  const yearTransactions = useMemo(
    () => transactions.filter((t) => t.transaction_date.startsWith(`${selectedYear}-`)),
    [transactions, selectedYear],
  );

  const summary = useMemo(() => calculateFinancialSummary(yearTransactions), [yearTransactions]);

  const expenseBreakdown = useMemo(
    () => calculateCategoryBreakdown(yearTransactions, 'expense'),
    [yearTransactions],
  );

  const incomeBreakdown = useMemo(
    () => calculateCategoryBreakdown(yearTransactions, 'income'),
    [yearTransactions],
  );

  const deductionCreditBreakdown = useMemo(
    () => calculateCategoryBreakdown(yearTransactions, 'deduction'),
    [yearTransactions],
  );

  const recordedRrspAndCharity = useMemo(
    () =>
      yearTransactions
        .filter((t) => isDeductionCreditTransaction(t) && t.category.toLowerCase().includes('rrsp'))
        .reduce((sum, t) => sum + Number(t.amount), 0),
    [yearTransactions],
  );

  const freelanceIncome = useMemo(
    () =>
      yearTransactions
        .filter((t) => t.type === 'income' && t.category === 'Freelance / Consulting')
        .reduce((sum, t) => sum + Number(t.amount), 0),
    [yearTransactions],
  );

  const rules = CRA_TAX_YEAR_RULES[selectedYear] ?? CRA_TAX_YEAR_RULES[2025];
  const provinceName =
    CANADIAN_PROVINCES.find((p) => p.code === profile.province)?.name ?? profile.province;
  // French needs the article with the province ("de l’Ontario", "du Québec"); English strings ignore this.
  const FRENCH_PROVINCE_OF: Record<string, string> = {
    AB: 'de l’Alberta',
    BC: 'de la Colombie-Britannique',
    MB: 'du Manitoba',
    NB: 'du Nouveau-Brunswick',
    NL: 'de Terre-Neuve-et-Labrador',
    NS: 'de la Nouvelle-Écosse',
    NT: 'des Territoires du Nord-Ouest',
    NU: 'du Nunavut',
    ON: 'de l’Ontario',
    PE: 'de l’Île-du-Prince-Édouard',
    QC: 'du Québec',
    SK: 'de la Saskatchewan',
    YT: 'du Yukon',
  };
  const provinceOf = FRENCH_PROVINCE_OF[profile.province] ?? `(${provinceName})`;
  const isFrenchUi = (i18n.language || 'en').toLowerCase().startsWith('fr');
  const formatBracketLabel = (row: { rate: number; from: number; upTo: number }) => {
    const rate = isFrenchUi ? `${(row.rate * 100).toFixed(1).replace('.', ',')} %` : `${(row.rate * 100).toFixed(1)}%`;
    if (row.upTo === Infinity) return t('taxCenter.bracketTop', { rate, from: formatCADWhole(row.from) });
    if (row.from === 0) return t('taxCenter.bracketFirst', { rate, upTo: formatCADWhole(row.upTo) });
    return t('taxCenter.bracketMiddle', { rate, from: formatCADWhole(row.from), upTo: formatCADWhole(row.upTo) });
  };

  // Tax Document Checklist derived via shared calculation used by Dashboard & TaxCenter
  const taxChecklist = useMemo(
    () => calculateTaxDocumentChecklist(documents, extractions),
    [documents, extractions],
  );
  const checklistItems = taxChecklist.items;

  const openUploadDialog = (item: (typeof checklistItems)[number]) => {
    setUploadDialogItem({
      id: item.id,
      title: item.title,
      description: item.description,
      statusDetail: item.statusDetail,
      defaultDocType: item.defaultDocType,
      docsCount: item.docs.length,
    });
    setUploadDocType(item.defaultDocType);
    setSelectedFile(null);
    setUploadNotes('');
    setUploadError(null);
  };

  const closeUploadDialog = () => {
    if (uploading) return;
    setUploadDialogItem(null);
    setSelectedFile(null);
    setUploadNotes('');
    setUploadError(null);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setUploadError('Select a PDF, JPG, or PNG file to upload.');
      return;
    }
    if (selectedFile.size > 10 * 1024 * 1024) {
      setUploadError('File exceeds the 10 MB maximum upload limit.');
      return;
    }
    if (!onUploadDocument) {
      onNavigate('documents');
      return;
    }

    setUploading(true);
    setUploadError(null);
    try {
      await onUploadDocument(selectedFile, uploadDocType, uploadNotes.trim());
      setUploadDialogItem(null);
      setSelectedFile(null);
      setUploadNotes('');
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Unable to upload document.');
    } finally {
      setUploading(false);
    }
  };

  const { confirmedCategoriesCount, totalCategories } = taxChecklist;

  // Illustrative Federal-Only Bracket Worksheet
  const activeGrossIncome = useMemo(() => {
    if (incomeBasis === 'verified') return summary.verifiedIncome;
    if (incomeBasis === 'custom') {
      const parsed = Number(customIncomeInput);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
    }
    return summary.totalIncome;
  }, [incomeBasis, customIncomeInput, summary.totalIncome, summary.verifiedIncome]);

  const effectiveRrspInput = useMemo(() => {
    if (plannedRrspInput.trim() === '') return Math.min(recordedRrspAndCharity, rules.rrspAnnualCap);
    const parsed = Number(plannedRrspInput);
    if (!Number.isFinite(parsed) || parsed < 0) return 0;
    return parsed;
  }, [plannedRrspInput, recordedRrspAndCharity, rules.rrspAnnualCap]);

  const rrspRuleCap = Math.min(rules.rrspAnnualCap, Math.round(activeGrossIncome * 0.18 * 100) / 100);
  // What-if slider: whole dollars from 0 to the 18%-of-income rule cap; it drives the same
  // plannedRrspInput as the number field below, so both always agree.
  const rrspSliderMax = Math.max(0, Math.floor(rrspRuleCap));
  const rrspSliderValue = Math.min(Math.max(0, Math.round(effectiveRrspInput)), rrspSliderMax);
  const worksheet = useMemo(
    () =>
      calculateFederalTaxWorksheet({
        taxYear: selectedYear,
        grossIncome: activeGrossIncome,
        plannedRrspContribution: effectiveRrspInput,
      }),
    [selectedYear, activeGrossIncome, effectiveRrspInput],
  );

  const gstProgressPct = Math.min(
    100,
    Math.round((freelanceIncome / rules.gstHstSmallSupplierThreshold) * 100),
  );

  useEffect(() => {
    if (openUploadTrigger && openUploadTrigger > 0 && checklistItems[0]) {
      openUploadDialog(checklistItems[0]);
    }
  }, [openUploadTrigger]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-end">
        <PageActionsSlot />
      </div>

      {/* Four Tax-Year Summary Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="relative overflow-hidden rounded-[24px] border border-[#9FCAB4] bg-gradient-to-br from-[#D5ECE0] via-[#E5F4EC] to-[#F3FAF6] p-5 shadow-[0_12px_28px_-10px_rgba(23,61,53,0.18),0_3px_10px_-3px_rgba(23,61,53,0.08)] dark:border-[#2E5E4E] dark:from-[#163B30] dark:via-[#143028] dark:to-[#102620] dark:shadow-[0_14px_34px_-10px_rgba(0,0,0,0.5),0_4px_12px_-4px_rgba(0,0,0,0.3)]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#1D4A3E] dark:text-[#B9D9CB]">
              {t('taxCenter.income', { year: selectedYear })}
            </p>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#173D35] text-[#ECF8F2] shadow-[0_4px_12px_-2px_rgba(23,61,53,0.38)] ring-4 ring-[#173D35]/10 dark:bg-[#236350] dark:text-[#D8FAEA] dark:ring-[#7CD4B2]/15">
              <TrendingUp className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 truncate tabular-nums text-2xl font-bold tracking-tight text-[#11332B] dark:text-[#96E6C6]">
            {formatMoney(summary.totalIncome)}
          </p>
        </div>

        <div className="relative overflow-hidden rounded-[24px] border border-[#E6B19E] bg-gradient-to-br from-[#F9DDD2] via-[#FBEAE3] to-[#FEF5F1] p-5 shadow-[0_12px_28px_-10px_rgba(184,87,66,0.18),0_3px_10px_-3px_rgba(184,87,66,0.08)] dark:border-[#5D3930] dark:from-[#38211C] dark:via-[#2C1C19] dark:to-[#211816] dark:shadow-[0_14px_34px_-10px_rgba(0,0,0,0.5),0_4px_12px_-4px_rgba(0,0,0,0.3)]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#6E3426] dark:text-[#E8BDB0]">
              {t('taxCenter.expenses', { year: selectedYear })}
            </p>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#B84E38] text-[#FFF4F0] shadow-[0_4px_12px_-2px_rgba(184,78,56,0.38)] ring-4 ring-[#B84E38]/12 dark:bg-[#9C4230] dark:text-[#FFE2D8] dark:ring-[#F4A28C]/15">
              <TrendingDown className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 truncate tabular-nums text-2xl font-bold tracking-tight text-[#4D2016] dark:text-[#F9D5CA]">
            {formatMoney(summary.totalExpenses)}
          </p>
        </div>

        <div className="relative overflow-hidden rounded-[24px] border border-[#DFC484] bg-gradient-to-br from-[#F4E4BC] via-[#F9EED2] to-[#FDF8EB] p-5 shadow-[0_12px_28px_-10px_rgba(154,113,36,0.18),0_3px_10px_-3px_rgba(154,113,36,0.08)] dark:border-[#5D4E29] dark:from-[#342C16] dark:via-[#292415] dark:to-[#1F1D14] dark:shadow-[0_14px_34px_-10px_rgba(0,0,0,0.5),0_4px_12px_-4px_rgba(0,0,0,0.3)]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#634813] dark:text-[#E6CF99]">
              {t('taxCenter.netDifference')}
            </p>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#9A6E1C] text-[#FFF9EC] shadow-[0_4px_12px_-2px_rgba(154,110,28,0.38)] ring-4 ring-[#9A6E1C]/12 dark:bg-[#8A621B] dark:text-[#FFF0CE] dark:ring-[#D9B66F]/15">
              <Wallet className="h-4 w-4" />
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

        <div className="relative overflow-hidden rounded-[24px] border border-[#B2C9C8] bg-gradient-to-br from-[#DCECEB] via-[#E9F3F3] to-[#F5FAFA] p-5 shadow-[0_12px_28px_-10px_rgba(40,94,107,0.16),0_3px_10px_-3px_rgba(40,94,107,0.08)] dark:border-[#2F5256] dark:from-[#173236] dark:via-[#142A2E] dark:to-[#102124] dark:shadow-[0_14px_34px_-10px_rgba(0,0,0,0.5),0_4px_12px_-4px_rgba(0,0,0,0.3)]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#234C54] dark:text-[#B5D7DC]">
              {t('taxCenter.readiness')}
            </p>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#285E6B] text-[#EFF8F9] shadow-[0_4px_12px_-2px_rgba(40,94,107,0.38)] ring-4 ring-[#285E6B]/12 dark:bg-[#2E6E7C] dark:text-[#DFF6F9] dark:ring-[#89CBD9]/15">
              <ClipboardCheck className="h-4 w-4" />
            </span>
          </div>
          <p className="mt-3 flex items-baseline gap-1.5 tabular-nums text-2xl font-bold tracking-tight text-[#15363D] dark:text-[#98DAE3]">
            <span>
              {t('taxCenter.categoriesCount', { done: confirmedCategoriesCount, total: totalCategories })}
            </span>
          </p>
        </div>
      </section>

      {/* Main Two-Column Grid: Document Checklist + CRA Limits & Deadlines */}
      <section className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Interactive Tax Document Checklist */}
        <div className="rounded-[24px] border border-[#E6E2D8]/85 bg-gradient-to-br from-white via-[#FDFCF9] to-[#F7F4EC]/75 p-6 shadow-[0_12px_32px_-12px_rgba(23,61,53,0.10),0_2px_10px_-2px_rgba(23,61,53,0.04)] xl:col-span-7 dark:border-[#223A34] dark:from-[#162924] dark:via-[#132420] dark:to-[#0F1E1A] dark:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.42),0_4px_12px_-4px_rgba(0,0,0,0.24)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE3] pb-4 dark:border-[#1E352F]">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="h-4 w-4 text-[#173D35] dark:text-[#D9B66F]" />
              <div>
                <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                  {t('taxCenter.checklistTitle')}
                </h2>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#173D35] hover:underline dark:text-[#D9B66F] whitespace-nowrap"
            >
              {t('taxCenter.openVault')}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <ul className="mt-4 divide-y divide-[#F2EFE8] dark:divide-[#1B312B]">
            {checklistItems.map((item) => {
              const docNameKey =
                item.id === 'chk-t4'
                  ? 't4'
                  : item.id === 'chk-receipts'
                    ? 'receipts'
                    : item.id === 'chk-invoices'
                      ? 'invoices'
                      : item.id === 'chk-statements'
                        ? 'statements'
                        : 'deductions';
              return (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div className="shrink-0">
                      {item.state === 'confirmed' ? (
                        <CheckCircle2 className="h-4 w-4 text-[#1E6B52] dark:text-[#7CD4B2]" />
                      ) : item.state === 'attention' ? (
                        <AlertCircle className="h-4 w-4 text-[#A06218] dark:text-[#D9B66F]" />
                      ) : (
                        <FileText className="h-4 w-4 text-[#8E9792] dark:text-[#6B8077]" />
                      )}
                    </div>
                    <p className="truncate text-sm font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                      {t(`dashboard.needsAttention.docNames.${docNameKey}`)}
                    </p>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {item.state === 'confirmed' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#EAF5F0] px-2.5 py-0.5 text-xs font-medium text-[#1E6B52] dark:bg-[#1A332C] dark:text-[#7CD4B2]">
                        {t('taxCenter.confirmed')}
                      </span>
                    ) : item.state === 'attention' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#FDF6EC] px-2.5 py-0.5 text-xs font-medium text-[#A06218] dark:bg-[#332516] dark:text-[#D9B66F]">
                        {t('taxCenter.review')}
                      </span>
                    ) : (
                      <span className="text-xs font-medium text-[#6B7671] dark:text-[#9AA9A2] whitespace-nowrap">
                        {t('taxCenter.notUploaded')}
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => openUploadDialog(item)}
                      className="rounded-xl border border-[#DDD8CE]/90 bg-gradient-to-b from-white to-[#FAF8F3] px-3 py-1.5 text-xs font-medium text-[#173D35] shadow-[0_4px_12px_-6px_rgba(23,61,53,0.14)] transition-all duration-150 hover:-translate-y-0.5 hover:bg-[#EFECE3] dark:border-[#2A443D] dark:from-[#172C26] dark:to-[#132420] dark:text-[#E5ECE8] dark:hover:bg-[#1F3A34] whitespace-nowrap"
                    >
                      {item.docs.length > 0 ? t('taxCenter.reviewAction') : t('taxCenter.upload')}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        {/* RRSP, Registered Accounts & Key CRA Dates */}
        <div className="space-y-6 xl:col-span-5">
          {(() => {
            const selfEmployedMatch = rules.selfEmployedFilingDeadline.match(
              /^([^(]+?)(?:\s*\(([^)]+)\))?$/,
            );
            const selfEmployedDate =
              selfEmployedMatch?.[1]?.trim() ?? rules.selfEmployedFilingDeadline;
            const selfEmployedBalanceDate =
              selfEmployedMatch?.[2]?.replace(/^balance due\s+/i, '').trim() ??
              rules.filingDeadline;

            return (
              <div className="rounded-[24px] border border-[#E6E2D8]/85 bg-gradient-to-br from-white via-[#FDFCF9] to-[#F7F4EC]/75 p-6 shadow-[0_12px_32px_-12px_rgba(23,61,53,0.10),0_2px_10px_-2px_rgba(23,61,53,0.04)] dark:border-[#223A34] dark:from-[#162924] dark:via-[#132420] dark:to-[#0F1E1A] dark:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.42),0_4px_12px_-4px_rgba(0,0,0,0.24)]">
                <div className="flex items-center gap-2 border-b border-[#EFECE3] pb-4 dark:border-[#1E352F]">
                  <ShieldCheck className="h-4 w-4 text-[#173D35] dark:text-[#D9B66F]" />
                  <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                    {t('taxCenter.limitsTitle', { year: selectedYear })}
                  </h2>
                </div>

                <dl className="mt-4 divide-y divide-[#F2EFE8] text-sm dark:divide-[#1B312B]">
                  <div className="flex items-baseline justify-between gap-4 py-2.5">
                    <dt className="flex items-center gap-1.5 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                      <span>{t('taxCenter.rrspCap')}</span>
                      <LimitInfoTooltip text={t('taxCenter.tooltips.rrspEarned')} />
                    </dt>
                    <dd className="tabular-nums text-sm font-semibold text-[#173D35] tabular-nums dark:text-[#8FD9B8]">
                      {formatCADWhole(rules.rrspAnnualCap)}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-4 py-2.5">
                    <dt className="text-xs text-[#56615C] dark:text-[#A5B9A5]">
                      {t('taxCenter.tfsaLimit')}
                    </dt>
                    <dd className="tabular-nums text-sm font-semibold text-[#1E2421] tabular-nums dark:text-[#F4F2EC]">
                      {formatCADWhole(rules.tfsaAnnualLimit)}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-4 py-2.5">
                    <dt className="flex items-center gap-1.5 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                      <span>{t('taxCenter.fhsaLimit')}</span>
                      <LimitInfoTooltip text={t('taxCenter.tooltips.fhsaLifetime')} />
                    </dt>
                    <dd className="tabular-nums text-sm font-semibold text-[#1E2421] tabular-nums dark:text-[#F4F2EC]">
                      {formatCADWhole(rules.fhsaAnnualLimit)}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-4 py-2.5">
                    <dt className="flex items-center gap-1.5 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                      <span>{t('taxCenter.medicalThreshold')}</span>
                      <LimitInfoTooltip text={t('taxCenter.tooltips.medicalThresholdTip')} />
                    </dt>
                    <dd className="tabular-nums text-sm font-semibold text-[#1E2421] tabular-nums dark:text-[#F4F2EC]">
                      {formatCADWhole(rules.medicalThresholdCap)}
                    </dd>
                  </div>
                </dl>

                {/* GST/HST Small Supplier Threshold Monitor */}
                <div className="mt-4 rounded-2xl bg-[#FAF8F4] p-4 dark:bg-[#0F1E1A]">
                  <p className="text-xs font-medium text-[#173D35] tabular-nums dark:text-[#F4F2EC]">
                    {t('taxCenter.gstProgress', {
                      current: formatCADWhole(freelanceIncome),
                      limit: formatCADWhole(rules.gstHstSmallSupplierThreshold),
                    })}
                  </p>
                  <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E6E2D8] dark:bg-[#1E352F]">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        freelanceIncome >= rules.gstHstSmallSupplierThreshold
                          ? 'bg-[#C95A49]'
                          : 'bg-[#173D35] dark:bg-[#7FA18A]'
                      }`}
                      style={{ width: `${gstProgressPct}%` }}
                    />
                  </div>
                </div>

                {/* Key Filing Dates */}
                <div className="mt-4 space-y-2 border-t border-[#EFECE3] pt-4 text-xs dark:border-[#1E352F]">
                  <p className="flex items-center gap-1.5 font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                    <Calendar className="h-3.5 w-3.5 text-[#D9B66F]" />
                    {t('taxCenter.keyDatesTitle', { year: selectedYear })}
                  </p>
                  <div className="flex justify-between gap-3 text-[#56615C] dark:text-[#B3C1BA]">
                    <span>{t('taxCenter.rrspDeadline')}</span>
                    <span className="font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                      {formatDate(rules.rrspContributionDeadline)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 text-[#56615C] dark:text-[#B3C1BA]">
                    <span>{t('taxCenter.filingDeadline')}</span>
                    <span className="font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                      {formatDate(rules.filingDeadline)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 text-[#56615C] dark:text-[#B3C1BA]">
                    <span>{t('taxCenter.selfEmployedDeadline')}</span>
                    <span className="font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                      {formatDate(selfEmployedDate)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-3 text-[#56615C] dark:text-[#B3C1BA]">
                    <span>{t('taxCenter.selfEmployedBalanceDue')}</span>
                    <span className="font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                      {formatDate(selfEmployedBalanceDate)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      </section>

      {/* Recorded Expense Categories & CRA Form Mapping */}
      <section className="rounded-[24px] border border-[#E6E2D8]/85 bg-gradient-to-b from-white via-[#FDFCF9] to-[#F8F5ED]/75 p-6 shadow-[0_12px_32px_-12px_rgba(23,61,53,0.10),0_2px_10px_-2px_rgba(23,61,53,0.04)] dark:border-[#223A34] dark:from-[#162924] dark:via-[#132420] dark:to-[#0F1E1A] dark:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.42),0_4px_12px_-4px_rgba(0,0,0,0.24)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE3] pb-4 dark:border-[#1E352F]">
          <div>
            <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
              {t('taxCenter.expensesCategoryTitle', { year: selectedYear })}
            </h2>
            <p className="mt-0.5 text-xs text-[#56615C] dark:text-[#A5B9A5]">
              {t('taxCenter.expensesCategorySubtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#173D35] hover:underline dark:text-[#D9B66F] whitespace-nowrap"
          >
            {t('taxCenter.openReports')}
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {expenseBreakdown.length === 0 ? (
          <div className="mt-4">
            <EmptyState
              pennyMood="helpful"
              title={t('taxCenter.noExpensesTitle', { year: selectedYear })}
              description={t('taxCenter.noExpensesDesc')}
              actionLabel={t('taxCenter.addTransaction')}
              onAction={() => onNavigate('transactions')}
            />
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#EFECE3] text-xs font-medium text-[#6B7671] dark:border-[#1E352F] dark:text-[#9AA9A2]">
                  <th className="py-3 pr-4">{t('taxCenter.category')}</th>
                  <th className="px-4 py-3">{t('taxCenter.craReference')}</th>
                  <th className="px-4 py-3 text-right">{t('taxCenter.entries')}</th>
                  <th className="py-3 pl-4 text-right">{t('taxCenter.recordedTotal')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2EFE8] dark:divide-[#1B312B]">
                {expenseBreakdown.map((item) => {
                  const guidance = CRA_CATEGORY_GUIDANCE[item.category] ?? {
                    form: 'Review with Tax Advisor',
                    note: 'Confirm deductibility and retain original receipts.',
                  };
                  return (
                    <tr
                      key={item.category}
                      onClick={() => onNavigate('transactions', { category: item.category })}
                      className="cursor-pointer transition-colors hover:bg-[#FAF8F4] dark:hover:bg-[#182E29]"
                    >
                      <td className="py-3.5 pr-4">
                        <p className="font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                          {t(`dashboard.categories.${item.category}`, { defaultValue: item.category })}
                        </p>
                        <p className="mt-0.5 text-xs text-[#6B7671] dark:text-[#9AA9A2]">
                          {guidance.note}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 tabular-nums text-xs text-[#173D35] dark:text-[#D9B66F] whitespace-nowrap">
                        {guidance.form}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-xs text-[#56615C] tabular-nums dark:text-[#A5B9A5]">
                        {item.count}
                      </td>
                      <td className="py-3.5 pl-4 text-right tabular-nums text-sm font-semibold text-[#1E2421] tabular-nums dark:text-[#F4F2EC] whitespace-nowrap">
                        {formatMoney(item.total)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Deductions & Credits (Separate from Expenses) */}
      <section className="rounded-[24px] border border-[#E6E2D8]/85 bg-gradient-to-b from-white via-[#FDFCF9] to-[#F8F5ED]/75 p-6 shadow-[0_12px_32px_-12px_rgba(23,61,53,0.10),0_2px_10px_-2px_rgba(23,61,53,0.04)] dark:border-[#223A34] dark:from-[#162924] dark:via-[#132420] dark:to-[#0F1E1A] dark:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.42),0_4px_12px_-4px_rgba(0,0,0,0.24)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE3] pb-4 dark:border-[#1E352F]">
          <div>
            <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
              {t('taxCenter.deductionsTitle', { year: selectedYear })}
            </h2>
            <p className="mt-0.5 text-xs text-[#56615C] dark:text-[#A5B9A5]">
              {t('taxCenter.deductionsSubtitle')}
            </p>
          </div>
          <span className="tabular-nums text-sm font-semibold text-[#173D35] tabular-nums dark:text-[#8FD9B8]">
            {formatMoney(summary.totalDeductionsCredits)}
          </span>
        </div>

        {deductionCreditBreakdown.length === 0 ? (
          <p className="mt-4 text-xs text-[#56615C] dark:text-[#A5B9A5]">
            {t('taxCenter.noDeductions', { year: selectedYear })}
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#EFECE3] text-xs font-medium text-[#6B7671] dark:border-[#1E352F] dark:text-[#9AA9A2]">
                  <th className="py-3 pr-4">{t('taxCenter.category')}</th>
                  <th className="px-4 py-3">{t('taxCenter.craReference')}</th>
                  <th className="px-4 py-3 text-right">{t('taxCenter.entries')}</th>
                  <th className="py-3 pl-4 text-right">{t('taxCenter.recordedTotal')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2EFE8] dark:divide-[#1B312B]">
                {deductionCreditBreakdown.map((item) => {
                  const guidance = CRA_CATEGORY_GUIDANCE[item.category] ?? {
                    form: 'Line 20800 / Line 34900',
                    note: 'Retain official RRSP or registered charity tax receipts.',
                  };
                  return (
                    <tr
                      key={item.category}
                      onClick={() => onNavigate('transactions', { category: item.category })}
                      className="cursor-pointer transition-colors hover:bg-[#FAF8F4] dark:hover:bg-[#182E29]"
                    >
                      <td className="py-3.5 pr-4">
                        <p className="font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                          {t(`dashboard.categories.${item.category}`, { defaultValue: item.category })}
                        </p>
                        <p className="mt-0.5 text-xs text-[#6B7671] dark:text-[#9AA9A2]">
                          {guidance.note}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 tabular-nums text-xs text-[#173D35] dark:text-[#D9B66F] whitespace-nowrap">
                        {guidance.form}
                      </td>
                      <td className="px-4 py-3.5 text-right tabular-nums text-xs text-[#56615C] tabular-nums dark:text-[#A5B9A5]">
                        {item.count}
                      </td>
                      <td className="py-3.5 pl-4 text-right tabular-nums text-sm font-semibold text-[#1E2421] tabular-nums dark:text-[#F4F2EC] whitespace-nowrap">
                        {formatMoney(item.total)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Transparent, Verified-Rules Illustrative Federal Bracket Worksheet */}
      <section className="rounded-[24px] border border-[#E6E2D8]/85 bg-gradient-to-br from-white via-[#FDFCF9] to-[#F7F4EC]/75 p-6 shadow-[0_12px_32px_-12px_rgba(23,61,53,0.10),0_2px_10px_-2px_rgba(23,61,53,0.04)] dark:border-[#223A34] dark:from-[#162924] dark:via-[#132420] dark:to-[#0F1E1A] dark:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.42),0_4px_12px_-4px_rgba(0,0,0,0.24)]">
        <div className="flex flex-col gap-3 border-b border-[#EFECE3] pb-4 sm:flex-row sm:items-center sm:justify-between dark:border-[#1E352F]">
          <div className="flex items-center gap-2.5">
            <Calculator className="h-4 w-4 text-[#173D35] dark:text-[#D9B66F]" />
            <div>
              <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                {t('taxCenter.worksheetTitle', { year: selectedYear })}
              </h2>
              <p className="text-xs text-[#56615C] dark:text-[#A5B9A5]">
                {t('taxCenter.worksheetSubtitle')}
              </p>
            </div>
          </div>
          <span className="text-xs font-medium text-[#A06218] dark:text-[#D9B66F]">
            {t('taxCenter.federalOnly')}
          </span>
        </div>

        {/* Explicit Assumptions Disclosure */}
        <div className="mt-4 flex items-start gap-2.5 rounded-2xl bg-[#FAF8F4] p-4 text-xs leading-relaxed text-[#56615C] dark:bg-[#0F1E1A] dark:text-[#B3C1BA]">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#173D35] dark:text-[#D9B66F]" />
          <div>
            <strong className="font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
              {t('taxCenter.assumptionsTitle')}
            </strong>{' '}
            {t('taxCenter.assumptionsText', {
              year: selectedYear,
              amount: formatMoney(rules.basicPersonalAmount),
              credit: formatMoney(worksheet.basicPersonalCredit),
            })}{' '}
            <strong className="font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
              {t('taxCenter.assumptionsExclude')}
            </strong>{' '}
            {t('taxCenter.assumptionsExcludeText', { province: provinceName, provinceOf })}
          </div>
        </div>

        {/* Worksheet Controls */}
        <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-5">
            <div>
              <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                {t('taxCenter.incomeBasisLabel')}
              </label>
              <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-2xl border border-[#E6E2D8]/90 bg-gradient-to-b from-white to-[#FAF8F3] p-1 shadow-[0_4px_14px_-6px_rgba(23,61,53,0.10)] dark:border-[#243E37] dark:from-[#162924] dark:to-[#12221E]">
                {[
                  { id: 'recorded' as const, label: t('taxCenter.recorded') },
                  { id: 'verified' as const, label: t('taxCenter.verified') },
                  { id: 'custom' as const, label: t('taxCenter.custom') },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setIncomeBasis(opt.id)}
                    className={`rounded-xl px-2 py-1.5 text-xs font-medium transition-all duration-150 whitespace-nowrap ${
                      incomeBasis === opt.id
                        ? 'bg-gradient-to-b from-[#1D4B41] to-[#173D35] text-white shadow-[0_4px_12px_-4px_rgba(23,61,53,0.45)] dark:from-[#2F7867] dark:to-[#266254]'
                        : 'text-[#56615C] hover:bg-[#F3EFE6]/70 hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:bg-[#1B332D] dark:hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {incomeBasis === 'custom' ? (
                <input
                  type="number"
                  min="0"
                  step="100"
                  value={customIncomeInput}
                  onChange={(e) => setCustomIncomeInput(e.target.value)}
                  placeholder={t('taxCenter.customIncomePlaceholder')}
                  className="mt-2 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                />
              ) : (
                <p className="mt-2 tabular-nums text-sm font-semibold text-[#173D35] tabular-nums dark:text-[#8FD9B8]">
                  {t('taxCenter.activeGrossIncome')} {formatMoney(activeGrossIncome)}
                </p>
              )}
            </div>

            <div className="rounded-2xl border border-[#CFE6DA] bg-gradient-to-br from-[#F1F8F4] to-[#E6F2EB] p-4 dark:border-[#24463B] dark:from-[#14302A] dark:to-[#112822]">
              <label
                htmlFor="rrsp-what-if-slider"
                className="block font-display text-sm font-semibold text-[#173D35] dark:text-[#E6F4EC]"
              >
                {t('taxCenter.whatIf.title')}
              </label>
              {rrspSliderMax > 0 ? (
                <>
                  <input
                    id="rrsp-what-if-slider"
                    type="range"
                    min={0}
                    max={rrspSliderMax}
                    step={100}
                    value={rrspSliderValue}
                    onChange={(e) => setPlannedRrspInput(e.target.value)}
                    aria-label={t('taxCenter.whatIf.sliderAria')}
                    aria-valuetext={formatCADWhole(rrspSliderValue)}
                    className="mt-3 h-2 w-full cursor-pointer accent-[#173D35] dark:accent-[#7CD4B2]"
                  />
                  <div className="mt-1 flex justify-between text-[11px] tabular-nums text-[#56615C] dark:text-[#A5B9A5]">
                    <span>{t('taxCenter.whatIf.min')}</span>
                    <span>{t('taxCenter.whatIf.max', { amount: formatCADWhole(rrspSliderMax) })}</span>
                  </div>
                  <div data-testid="rrsp-what-if-result" aria-live="polite" className="mt-3">
                    {worksheet.illustrativeFederalReductionFromRrsp > 0 && effectiveRrspInput > 0 ? (
                      <>
                        <p className="text-sm font-semibold leading-snug text-[#11332B] dark:text-[#96E6C6]">
                          {t('taxCenter.whatIf.result', {
                            contribution: formatCADWhole(effectiveRrspInput),
                            saving: formatCADWhole(worksheet.illustrativeFederalReductionFromRrsp),
                          })}
                        </p>
                        <p className="mt-1 text-[11px] text-[#3F5A50] dark:text-[#A9C9BC]">
                          {t('taxCenter.whatIf.perDollar', {
                            cents: Math.round((worksheet.illustrativeFederalReductionFromRrsp / effectiveRrspInput) * 100),
                            province: provinceName,
                            provinceOf,
                          })}
                        </p>
                      </>
                    ) : (
                      <p className="text-xs text-[#3F5A50] dark:text-[#A9C9BC]">{t('taxCenter.whatIf.resultZero')}</p>
                    )}
                  </div>
                  <p className="mt-2 text-[10.5px] leading-relaxed text-[#6B7671] dark:text-[#8FA79C]">
                    {t('taxCenter.whatIf.disclaimer')}
                  </p>
                </>
              ) : (
                <p className="mt-2 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                  {t('taxCenter.whatIf.noRoom', { year: selectedYear })}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="planned-rrsp-input"
                className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]"
              >
                {t('taxCenter.rrspInputLabel')}
              </label>
              <input
                id="planned-rrsp-input"
                type="number"
                min="0"
                step="100"
                value={plannedRrspInput}
                onChange={(e) => setPlannedRrspInput(e.target.value)}
                placeholder={
                  recordedRrspAndCharity > 0
                    ? t('taxCenter.rrspDefaultPlaceholder', { amount: formatCADWhole(recordedRrspAndCharity) })
                    : '0.00'
                }
                className="mt-1.5 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
              />
              <p className="mt-1.5 text-[11px] text-[#6B7671] tabular-nums dark:text-[#9AA9A2]">
                {t('taxCenter.rrspRuleCapNote', {
                  ruleCap: formatMoney(rrspRuleCap),
                  annualCap: formatMoney(rules.rrspAnnualCap),
                })}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 border-t border-[#EFECE3] pt-4 dark:border-[#1E352F]">
              <div>
                <p className="text-[11px] text-[#56615C] dark:text-[#A5B9A5]">
                  {t('taxCenter.taxableIncome')}
                </p>
                <p className="mt-1 tabular-nums text-base font-semibold text-[#1E2421] tabular-nums dark:text-[#F4F2EC]">
                  {formatMoney(worksheet.illustrativeTaxableIncome)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#56615C] dark:text-[#A5B9A5]">
                  {t('taxCenter.federalTaxAfterBpa')}
                </p>
                <p className="mt-1 tabular-nums text-base font-semibold text-[#173D35] tabular-nums dark:text-[#D9B66F]">
                  {formatMoney(worksheet.illustrativeFederalTaxAfterBpa)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#56615C] dark:text-[#A5B9A5]">
                  {t('taxCenter.rates')}
                </p>
                <p className="mt-1 tabular-nums text-sm font-semibold text-[#1E2421] tabular-nums dark:text-[#F4F2EC]">
                  {worksheet.marginalFederalRate}% / {worksheet.effectiveFederalRate}%
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#56615C] dark:text-[#A5B9A5]">
                  {t('taxCenter.rrspImpact')}
                </p>
                <p className="mt-1 tabular-nums text-sm font-semibold text-[#1E6B52] tabular-nums dark:text-[#7CD4B2]">
                  -{formatMoney(worksheet.illustrativeFederalReductionFromRrsp)}
                </p>
              </div>
            </div>
          </div>

          {/* Progressive Federal Bracket Breakdown */}
          <div className="lg:col-span-7">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#EFECE3] font-medium text-[#6B7671] dark:border-[#1E352F] dark:text-[#9AA9A2]">
                    <th className="py-2.5 pr-3">{t('taxCenter.bracketHeader', { year: selectedYear })}</th>
                    <th className="px-3 py-2.5 text-right">{t('taxCenter.taxablePortion')}</th>
                    <th className="py-2.5 pl-3 text-right">{t('taxCenter.federalTax')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2EFE8] dark:divide-[#1B312B]">
                  {worksheet.bracketBreakdown.map((row) => (
                    <tr key={row.label}>
                      <td className="py-2.5 pr-3 text-[#2E3833] dark:text-[#D6E0DA]">{formatBracketLabel(row)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-[#56615C] tabular-nums dark:text-[#A5B9A5]">
                        {formatMoney(row.taxableInBracket)}
                      </td>
                      <td className="py-2.5 pl-3 text-right tabular-nums font-medium text-[#1E2421] tabular-nums dark:text-[#F4F2EC]">
                        {formatMoney(row.federalTaxInBracket)}
                      </td>
                    </tr>
                  ))}
                  <tr className="border-t border-[#DDD8CE] dark:border-[#243E37]">
                    <td className="py-2.5 pr-3 font-medium text-[#56615C] dark:text-[#A5B9A5]">
                      {t('taxCenter.bpaCredit')}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums text-[#56615C] tabular-nums dark:text-[#A5B9A5]">
                      {formatMoney(rules.basicPersonalAmount)}
                    </td>
                    <td className="py-2.5 pl-3 text-right tabular-nums font-medium text-[#1E6B52] tabular-nums dark:text-[#7CD4B2]">
                      -{formatMoney(worksheet.basicPersonalCredit)}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-3 pr-3 font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                      {t('taxCenter.federalTaxFinal', { province: provinceName, provinceOf })}
                    </td>
                    <td />
                    <td className="py-3 pl-3 text-right tabular-nums text-sm font-bold text-[#173D35] tabular-nums dark:text-[#D9B66F]">
                      {formatMoney(worksheet.illustrativeFederalTaxAfterBpa)}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {/* Official CRA Knowledge Links */}
      <section className="rounded-[24px] border border-[#E6E2D8]/85 bg-gradient-to-br from-white via-[#FDFCF9] to-[#F7F4EC]/75 p-6 shadow-[0_12px_32px_-12px_rgba(23,61,53,0.10),0_2px_10px_-2px_rgba(23,61,53,0.04)] dark:border-[#223A34] dark:from-[#162924] dark:via-[#132420] dark:to-[#0F1E1A] dark:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.42),0_4px_12px_-4px_rgba(0,0,0,0.24)]">
        <div className="flex items-center gap-2 border-b border-[#EFECE3] pb-4 dark:border-[#1E352F]">
          <BookOpen className="h-4 w-4 text-[#173D35] dark:text-[#D9B66F]" />
          <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
            {t('taxCenter.craReferencesTitle')}
          </h2>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          {CRA_REFERENCES.map((ref) => (
            <a
              key={ref.id}
              href={getCraReferenceUrl(ref, i18n.language)}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex flex-col justify-between rounded-2xl bg-[#FAF8F4] p-4 transition-colors hover:bg-[#F2EFE7] dark:bg-[#0F1E1A] dark:hover:bg-[#162B25]"
            >
              <div>
                <p className="text-[11px] font-medium text-[#6B7671] dark:text-[#A5B9A5]">
                  {ref.category} · {ref.taxYear}
                </p>
                <p className="mt-1 inline-flex items-start gap-1 text-sm font-semibold text-[#173D35] group-hover:underline dark:text-[#F4F2EC]">
                  <span>{ref.title}</span>
                  <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-70" />
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-[#56615C] dark:text-[#B3C1BA]">
                  {ref.summary}
                </p>
              </div>
            </a>
          ))}
        </div>
      </section>
      {/* Checklist Document Upload Dialog */}
      {uploadDialogItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1613]/60 p-4 backdrop-blur-[1px]">
          <div
            className="fixed inset-0"
            onClick={closeUploadDialog}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="tax-checklist-upload-title"
            className="relative z-10 w-full max-w-lg rounded-3xl border border-[#E5E1D8] bg-white p-6 shadow-2xl dark:border-[#223A34] dark:bg-[#132420]"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[#EFECE3] pb-4 dark:border-[#1E352F]">
              <div className="min-w-0">
                <h2
                  id="tax-checklist-upload-title"
                  className="font-display text-lg font-semibold text-[#173D35] dark:text-[#F4F2EC]"
                >
                  {uploadDialogItem.title}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#56615C] dark:text-[#A5B9A5]">
                  {uploadDialogItem.description}
                </p>
                {uploadDialogItem.statusDetail && (
                  <p className="mt-1.5 text-xs font-medium text-[#173D35] dark:text-[#8FD9B8]">
                    {uploadDialogItem.statusDetail}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={closeUploadDialog}
                aria-label={t('taxCenter.modal.closeModal')}
                className="rounded-lg p-1.5 text-[#56615C] hover:bg-[#F7F5EF] dark:text-[#A5B9A5] dark:hover:bg-[#192F2A]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleUploadSubmit} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                  {t('taxCenter.modal.selectDoc')}
                </label>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                  onChange={(e) => {
                    const file = e.target.files?.[0] ?? null;
                    setSelectedFile(file);
                    setUploadError(null);
                  }}
                  className="mt-1.5 block w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-1.5 text-xs text-[#3C4641] file:mr-3 file:rounded-lg file:border-0 file:bg-[#F7F5EF] file:px-3 file:py-1.5 file:text-xs font-medium file:text-[#173D35] hover:file:bg-[#EFECE3] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-[#C5D2CB] dark:file:bg-[#1C332D] dark:file:text-[#F4F2EC]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                  {t('taxCenter.modal.docType')}
                </label>
                <select
                  value={uploadDocType}
                  onChange={(e) => setUploadDocType(e.target.value as DocumentType)}
                  className="mt-1.5 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-xs text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                >
                  <option value="t4">{t('taxCenter.modal.t4Slip')}</option>
                  <option value="receipt">{t('taxCenter.modal.receipt')}</option>
                  <option value="invoice">{t('taxCenter.modal.invoice')}</option>
                  <option value="statement">{t('taxCenter.modal.statement')}</option>
                  <option value="other">{t('taxCenter.modal.other')}</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                  {t('taxCenter.modal.notes')}
                </label>
                <input
                  type="text"
                  value={uploadNotes}
                  onChange={(e) => setUploadNotes(e.target.value)}
                  placeholder={t('taxCenter.modal.notesPlaceholder')}
                  className="mt-1.5 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-xs text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                />
              </div>

              {uploadError && (
                <p className="flex items-center gap-1.5 text-xs text-[#B5413B] dark:text-[#F4A28C]">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  {uploadError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                {uploadDialogItem.docsCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setUploadDialogItem(null);
                      onNavigate('documents');
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#173D35] hover:underline dark:text-[#D9B66F]"
                  >
                    {t('taxCenter.openVault')}
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={closeUploadDialog}
                    disabled={uploading}
                    className="rounded-xl border border-[#DDD8CE] px-3.5 py-2 text-xs font-medium text-[#56615C] transition-colors hover:bg-[#F7F5EF] disabled:opacity-50 dark:border-[#2A443D] dark:text-[#A5B9A5] dark:hover:bg-[#192F2A]"
                  >
                    {t('taxCenter.modal.cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={uploading || !selectedFile}
                    className="inline-flex items-center gap-1.5 rounded-2xl bg-gradient-to-b from-[#1D4B41] to-[#173D35] px-4 py-2 text-xs font-medium text-white shadow-[0_8px_20px_-8px_rgba(23,61,53,0.45)] transition-all duration-150 hover:-translate-y-0.5 hover:from-[#235A4E] hover:to-[#1C4A40] hover:shadow-[0_12px_24px_-8px_rgba(23,61,53,0.52)] disabled:opacity-50 disabled:hover:translate-y-0 dark:from-[#2E7564] dark:to-[#266254] dark:hover:from-[#368875] dark:hover:to-[#2D7362]"
                  >
                    {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
                    {t('taxCenter.modal.uploadBtn')}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
