import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import {
  BookOpen,
  ExternalLink,
  MessageSquare,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { PageHeader } from '../components/shared/PageHeader';
import { CRA_REFERENCES } from '../data/craReferences';
import { fetchLearnTips, type LearnTipItem } from '../services/dataService';
import type {
  DocumentExtraction,
  FinancialDocument,
  Transaction,
  UserProfile,
} from '../types';
import { CRA_TAX_YEAR_RULES, formatShortDate, getCraReferenceUrl } from '../utils/finance';
import { calculateTaxDocumentChecklist } from '../utils/taxDocuments';

export interface LearnPageProps {
  profile: UserProfile;
  transactions: Transaction[];
  documents: FinancialDocument[];
  extractions: DocumentExtraction[];
  selectedTaxYear: number;
  onAskPenny: (prefilledQuestion: string) => void;
}

const GUIDE_CATEGORIES = [
  'All',
  'Employment Income',
  'Self-Employment',
  'Registered Plans',
  'Deductions',
  'Tax Credits',
  'GST/HST',
  'Compliance',
] as const;

type GuideCategoryFilter = (typeof GUIDE_CATEGORIES)[number];

interface ParsedCraDeadline {
  id: string;
  taxYear: number;
  kind: 'rrsp' | 'filing' | 'self-employed';
  label: string;
  isoDate: string;
  formattedDate: string;
  detail: string;
  timestamp: number;
  filingDateFormatted?: string;
}

const MONTH_NAME_TO_NUMBER: Record<string, number> = {
  january: 1,
  february: 2,
  march: 3,
  april: 4,
  may: 5,
  june: 6,
  july: 7,
  august: 8,
  september: 9,
  october: 10,
  november: 11,
  december: 12,
};

const sessionTipsMemoryCache = new Map<string, LearnTipItem[]>();

function normalizeCategory(category: string): string {
  return category.trim().replace(/\s*\/\s*/g, '/');
}

function parseRuleDateToIso(raw: string): string | null {
  const match = raw.match(/\b([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})\b/);
  if (!match) return null;
  const monthNum = MONTH_NAME_TO_NUMBER[match[1].toLowerCase()];
  const day = Number(match[2]);
  const year = Number(match[3]);
  if (!monthNum || !Number.isInteger(day) || !Number.isInteger(year)) return null;
  return `${year}-${String(monthNum).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function getUpcomingCraDeadlines(selectedTaxYear: number): ParsedCraDeadline[] {
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayMs = todayStart.getTime();

  const allDeadlines: ParsedCraDeadline[] = [];

  for (const rules of Object.values(CRA_TAX_YEAR_RULES)) {
    const filingIso = parseRuleDateToIso(rules.filingDeadline);
    const filingDateFormatted = filingIso ? formatShortDate(filingIso) : rules.filingDeadline;

    const entries: Array<{
      kind: ParsedCraDeadline['kind'];
      label: string;
      rawDate: string;
      detail: string;
      filingDateFormatted?: string;
    }> = [
      {
        kind: 'rrsp',
        label: `${rules.taxYear} RRSP contribution deadline`,
        rawDate: rules.rrspContributionDeadline,
        detail: `Contributions made by this date can generally be reported for the ${rules.taxYear} tax year up to your CRA deduction limit.`,
      },
      {
        kind: 'filing',
        label: `${rules.taxYear} individual T1 filing & payment due date`,
        rawDate: rules.filingDeadline,
        detail: `Standard CRA due date to file most individual ${rules.taxYear} T1 returns and pay any balance owing.`,
      },
      {
        kind: 'self-employed',
        label: `${rules.taxYear} self-employed T1 filing deadline`,
        rawDate: rules.selfEmployedFilingDeadline,
        detail: `Self-employed individuals and spouses have until this date to file, while any ${rules.taxYear} balance owing is still due ${filingDateFormatted}.`,
        filingDateFormatted,
      },
    ];

    for (const entry of entries) {
      const isoDate = parseRuleDateToIso(entry.rawDate);
      if (!isoDate) continue;
      const [y, m, d] = isoDate.split('-').map(Number);
      const timestamp = new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
      allDeadlines.push({
        id: `${rules.taxYear}-${entry.kind}`,
        taxYear: rules.taxYear,
        kind: entry.kind,
        label: entry.label,
        isoDate,
        formattedDate: formatShortDate(isoDate),
        detail: entry.detail,
        timestamp,
        filingDateFormatted: entry.filingDateFormatted,
      });
    }
  }

  const upcoming = allDeadlines
    .filter((d) => d.timestamp >= todayMs)
    .sort((a, b) => a.timestamp - b.timestamp);

  if (upcoming.length >= 3) {
    return upcoming.slice(0, 3);
  }

  // Fallback if current clock is beyond configured CRA_TAX_YEAR_RULES years
  const selectedYearDeadlines = allDeadlines
    .filter((d) => d.taxYear === selectedTaxYear)
    .sort((a, b) => a.timestamp - b.timestamp);
  return (selectedYearDeadlines.length > 0 ? selectedYearDeadlines : allDeadlines).slice(0, 3);
}

function buildDeadlineFallbackTips(
  deadlines: ParsedCraDeadline[],
  language: string,
  t: TFunction,
): LearnTipItem[] {
  const isFr = language.startsWith('fr');
  const refById = new Map(CRA_REFERENCES.map((r) => [r.id, r]));
  const rrspRef = refById.get('cra-rrsp') ?? CRA_REFERENCES[0];
  const deadlinesRef = refById.get('cra-deadlines') ?? CRA_REFERENCES[CRA_REFERENCES.length - 1];

  return deadlines.slice(0, 3).map((deadline, index) => {
    const ref = deadline.kind === 'rrsp' ? rrspRef : deadlinesRef;
    const refTitle = isFr && ref.titleFr ? ref.titleFr : ref.title;

    let title = '';
    let body = '';

    if (deadline.kind === 'rrsp') {
      title = t('learn.deadlines.rrspTitle', { date: deadline.formattedDate });
      body = t('learn.deadlines.rrspDetail', { year: deadline.taxYear });
    } else if (deadline.kind === 'filing') {
      title = t('learn.deadlines.filingTitle', { date: deadline.formattedDate });
      body = t('learn.deadlines.filingDetail', { year: deadline.taxYear });
    } else {
      title = t('learn.deadlines.selfEmployedTitle', { date: deadline.formattedDate });
      body = t('learn.deadlines.selfEmployedDetail', {
        year: deadline.taxYear,
        date: deadline.filingDateFormatted ?? deadline.formattedDate,
      });
    }

    return {
      id: `deadline-fallback-${index + 1}`,
      title,
      body,
      referenceId: ref.id,
      referenceTitle: refTitle,
      referenceUrl: getCraReferenceUrl(ref, language),
    };
  });
}

function readCachedTips(cacheKey: string): LearnTipItem[] | null {
  const fromMemory = sessionTipsMemoryCache.get(cacheKey);
  if (fromMemory && fromMemory.length > 0) return fromMemory;
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(cacheKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (
      Array.isArray(parsed) &&
      parsed.length > 0 &&
      parsed.every(
        (item) =>
          item &&
          typeof item === 'object' &&
          typeof (item as LearnTipItem).title === 'string' &&
          typeof (item as LearnTipItem).body === 'string' &&
          typeof (item as LearnTipItem).referenceUrl === 'string',
      )
    ) {
      const valid = parsed.slice(0, 3) as LearnTipItem[];
      sessionTipsMemoryCache.set(cacheKey, valid);
      return valid;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

function writeCachedTips(cacheKey: string, tips: LearnTipItem[]): void {
  sessionTipsMemoryCache.set(cacheKey, tips);
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(cacheKey, JSON.stringify(tips));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function Learn({
  profile,
  transactions,
  documents,
  extractions,
  selectedTaxYear,
  onAskPenny,
}: LearnPageProps) {
  const { t, i18n } = useTranslation();
  const isFr = i18n.language.startsWith('fr');
  const [selectedCategory, setSelectedCategory] = useState<GuideCategoryFilter>('All');
  const [guideSearch, setGuideSearch] = useState('');

  const incomeTypes = useMemo(() => {
    const yearIncome = transactions.filter(
      (tx) => tx.type === 'income' && tx.transaction_date.startsWith(`${selectedTaxYear}-`),
    );
    const source = yearIncome.length > 0 ? yearIncome : transactions.filter((tx) => tx.type === 'income');
    return Array.from(new Set(source.map((tx) => tx.category).filter(Boolean))).sort();
  }, [transactions, selectedTaxYear]);

  const missingChecklistDocs = useMemo(() => {
    const checklist = calculateTaxDocumentChecklist(documents, extractions);
    return checklist.items.filter((item) => item.state === 'missing').map((item) => item.title);
  }, [documents, extractions]);

  const upcomingDeadlines = useMemo(
    () => getUpcomingCraDeadlines(selectedTaxYear),
    // i18n.language: formattedDate follows the UI language.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedTaxYear, i18n.language],
  );

  const fallbackTips = useMemo(
    () => buildDeadlineFallbackTips(upcomingDeadlines, i18n.language, t),
    [upcomingDeadlines, i18n.language, t],
  );

  const cacheKey = useMemo(() => {
    const contextSignature = [
      profile.id,
      profile.province,
      selectedTaxYear,
      i18n.language,
      incomeTypes.join('|'),
      missingChecklistDocs.join('|'),
      upcomingDeadlines.map((d) => `${d.id}:${d.isoDate}`).join('|'),
    ].join('::');
    return `pennywise-pro-learn-tips:v2:${contextSignature}`;
  }, [profile.id, profile.province, selectedTaxYear, i18n.language, incomeTypes, missingChecklistDocs, upcomingDeadlines]);

  const [tips, setTips] = useState<LearnTipItem[]>(() => readCachedTips(cacheKey) ?? []);
  const [loadingTips, setLoadingTips] = useState<boolean>(() => !readCachedTips(cacheKey));

  useEffect(() => {
    const cached = readCachedTips(cacheKey);
    if (cached) {
      setTips(cached);
      setLoadingTips(false);
      return;
    }

    let cancelled = false;
    setLoadingTips(true);

    fetchLearnTips({
      language: i18n.language,
      province: profile.province,
      taxYear: selectedTaxYear,
      incomeTypes,
      missingChecklistDocs,
      upcomingDeadlines: upcomingDeadlines.map((d) => ({
        label: d.label,
        date: d.formattedDate,
        detail: d.detail,
      })),
    })
      .then((aiTips) => {
        if (cancelled) return;
        writeCachedTips(cacheKey, aiTips);
        setTips(aiTips);
        setLoadingTips(false);
      })
      .catch(() => {
        if (cancelled) return;
        writeCachedTips(cacheKey, fallbackTips);
        setTips(fallbackTips);
        setLoadingTips(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    cacheKey,
    profile.province,
    selectedTaxYear,
    incomeTypes,
    missingChecklistDocs,
    upcomingDeadlines,
    fallbackTips,
  ]);

  const filteredGuides = useMemo(() => {
    const q = guideSearch.trim().toLowerCase();
    return CRA_REFERENCES.filter((ref) => {
      const normalized = normalizeCategory(ref.category);
      if (selectedCategory !== 'All' && normalized !== selectedCategory) {
        return false;
      }
      if (!q) return true;
      const title = (isFr && ref.titleFr ? ref.titleFr : ref.title).toLowerCase();
      const summary = (isFr && ref.summaryFr ? ref.summaryFr : ref.summary).toLowerCase();
      const catTranslated = t(`learn.categories.${ref.category}`, ref.category).toLowerCase();
      return (
        title.includes(q) ||
        summary.includes(q) ||
        normalized.toLowerCase().includes(q) ||
        catTranslated.includes(q)
      );
    });
  }, [selectedCategory, guideSearch, isFr, t]);

  return (
    <div className="space-y-8">
      <PageHeader title={t('learn.pageTitle')} />

      {/* Section 1: Tips for you */}
      <section aria-labelledby="learn-tips-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#173D35] dark:text-[#D9B66F]" />
            <h2
              id="learn-tips-heading"
              className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]"
            >
              {t('learn.tipsTitle')}
            </h2>
          </div>
          <span className="text-[11px] text-[#6B7671] dark:text-[#9AA9A2]">
            {t('learn.disclaimer')}
          </span>
        </div>

        {loadingTips ? (
          <div
            aria-label={t('learn.loadingTips')}
            className="grid grid-cols-1 gap-4 md:grid-cols-3"
          >
            {[0, 1, 2].map((slot) => (
              <div
                key={slot}
                className="flex flex-col justify-between rounded-2xl border border-[#E5E1D8] bg-white p-5 shadow-xs dark:border-[#223A34] dark:bg-[#132420]"
              >
                <div className="animate-pulse space-y-3">
                  <div className="h-4 w-3/4 rounded-md bg-[#EAE6DD] dark:bg-[#1E352F]" />
                  <div className="space-y-2">
                    <div className="h-3 w-full rounded bg-[#F2EFE8] dark:bg-[#192E29]" />
                    <div className="h-3 w-5/6 rounded bg-[#F2EFE8] dark:bg-[#192E29]" />
                  </div>
                </div>
                <div className="mt-5 animate-pulse">
                  <div className="h-3.5 w-1/2 rounded bg-[#EAE6DD] dark:bg-[#1E352F]" />
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {tips.map((tip) => {
              // Tip text comes from the AI in the UI language; localize the CRA link client-side.
              const tipRef = CRA_REFERENCES.find((r) => r.id === tip.referenceId);
              const tipRefTitle = tipRef ? (isFr && tipRef.titleFr ? tipRef.titleFr : tipRef.title) : tip.referenceTitle;
              const tipRefUrl = tipRef ? getCraReferenceUrl(tipRef, i18n.language) : tip.referenceUrl;
              return (
              <article
                key={tip.id}
                className="flex flex-col justify-between rounded-2xl border border-[#E5E1D8] bg-white p-5 shadow-[0_2px_10px_rgba(23,61,53,0.03)] dark:border-[#223A34] dark:bg-[#132420]"
              >
                <div>
                  <h3
                    title={tip.title}
                    className="truncate font-display text-sm font-semibold text-[#173D35] dark:text-[#F4F2EC]"
                  >
                    {tip.title}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-[#4C5752] dark:text-[#B9C7C0]">
                    {tip.body}
                  </p>
                </div>

                <div className="mt-4 border-t border-[#F2EFE8] pt-3 dark:border-[#1B312B]">
                  <a
                    href={tipRefUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex max-w-full items-center gap-1.5 text-xs font-medium text-[#173D35] transition-colors hover:underline dark:text-[#D9B66F]"
                  >
                    <span className="truncate">{tipRefTitle}</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  </a>
                </div>
              </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2: Guides */}
      <section aria-labelledby="learn-guides-heading" className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-[#173D35] dark:text-[#D9B66F]" />
            <h2
              id="learn-guides-heading"
              className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]"
            >
              {t('learn.guidesTitle')}
            </h2>
          </div>

          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#73827B] dark:text-[#86A092]" />
            <input
              type="text"
              value={guideSearch}
              onChange={(e) => setGuideSearch(e.target.value)}
              placeholder={t('learn.searchPlaceholder')}
              aria-label={t('learn.searchAria')}
              className="w-full rounded-xl border border-[#DDD8CE] bg-white py-2 pl-9 pr-8 text-xs text-[#1E2421] placeholder:text-[#73827B] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#132420] dark:text-white dark:placeholder:text-[#7D9489] dark:focus:border-[#D9B66F]"
            />
            {guideSearch && (
              <button
                type="button"
                onClick={() => setGuideSearch('')}
                aria-label={t('learn.clearSearch')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#73827B] hover:text-[#1E2421] dark:text-[#86A092] dark:hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Category Filter Chips */}
        <div
          role="group"
          aria-label={t('learn.filterAria')}
          className="flex flex-wrap items-center gap-2"
        >
          {GUIDE_CATEGORIES.map((category) => {
            const active = selectedCategory === category;
            const categoryLabel = t(`learn.categories.${category}`, category);
            return (
              <button
                key={category}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedCategory(category)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#173D35] bg-[#173D35] text-white dark:border-[#D9B66F] dark:bg-[#D9B66F] dark:text-[#122621]'
                    : 'border-[#E5E1D8] bg-white text-[#4C5752] hover:border-[#173D35]/40 hover:text-[#173D35] dark:border-[#223A34] dark:bg-[#132420] dark:text-[#B9C7C0] dark:hover:border-[#D9B66F]/50 dark:hover:text-[#F4F2EC]'
                }`}
              >
                {categoryLabel}
              </button>
            );
          })}
        </div>

        {/* Guide Cards Grid */}
        {filteredGuides.length === 0 ? (
          <div className="rounded-2xl border border-[#E5E1D8] bg-white px-6 py-12 text-center dark:border-[#223A34] dark:bg-[#132420]">
            <p className="text-sm font-medium text-[#1E2421] dark:text-[#F4F2EC]">
              {t('learn.noGuidesMatch')}
            </p>
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('All');
                setGuideSearch('');
              }}
              className="mt-2.5 text-xs font-medium text-[#173D35] underline underline-offset-4 hover:text-[#1F5146] dark:text-[#D9B66F]"
            >
              {t('learn.resetFilters')}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredGuides.map((ref) => {
              const displayTitle = isFr && ref.titleFr ? ref.titleFr : ref.title;
              const displaySummary = isFr && ref.summaryFr ? ref.summaryFr : ref.summary;
              const displayCategory = t(`learn.categories.${ref.category}`, ref.category);
              const prefilledQuestion = t('learn.askPennyQuestion', { title: displayTitle });

              return (
                <article
                  key={ref.id}
                  className="flex flex-col justify-between rounded-2xl border border-[#E5E1D8] bg-white p-5 shadow-[0_2px_10px_rgba(23,61,53,0.03)] dark:border-[#223A34] dark:bg-[#132420]"
                >
                  <div className="min-w-0">
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7671] dark:text-[#9AA9A2]">
                      {displayCategory}
                    </span>
                    <h3 className="mt-1 font-display text-sm font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                      {displayTitle}
                    </h3>
                    <p
                      title={displaySummary}
                      className="mt-2 line-clamp-1 text-xs text-[#4C5752] dark:text-[#B9C7C0]"
                    >
                      {displaySummary}
                    </p>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#F2EFE8] pt-3 dark:border-[#1B312B]">
                    <a
                      href={getCraReferenceUrl(ref, i18n.language)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#173D35] transition-colors hover:underline dark:text-[#D9B66F] whitespace-nowrap"
                    >
                      <span>{t('learn.readOnCra')}</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>

                    <button
                      type="button"
                      onClick={() => onAskPenny(prefilledQuestion)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#DDD8CE] bg-[#FAF8F4] px-2.5 py-1.5 text-xs font-medium text-[#173D35] transition-colors hover:border-[#173D35]/40 hover:bg-[#F2EFE8] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-[#E5ECE8] dark:hover:border-[#D9B66F]/50 dark:hover:bg-[#1A312B] whitespace-nowrap"
                    >
                      <MessageSquare className="h-3.5 w-3.5" />
                      <span>{t('learn.askPenny')}</span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export default Learn;
