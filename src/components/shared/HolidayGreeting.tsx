import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, X } from 'lucide-react';
import { PennyMascot } from './PennyMascot';
import { getSeasonTaxDates, useFestiveMode } from '../../utils/festive';

/** Dismissible seasonal greeting with real year-end tax reminders. Festive mode only. */
export function HolidayGreeting({ onOpenTaxCenter }: { onOpenTaxCenter: () => void }) {
  const { t, i18n } = useTranslation();
  const festive = useFestiveMode();
  const { taxYear, rrspDeadline, yearEndPassed } = getSeasonTaxDates();
  const dismissKey = `pennywise-pro-holiday-greeting-${taxYear}`;
  const [dismissed, setDismissed] = useState(
    () => typeof window !== 'undefined' && localStorage.getItem(dismissKey) === '1',
  );

  if (!festive || dismissed) return null;

  const locale = i18n.language?.startsWith('fr') ? 'fr-CA' : 'en-CA';
  let deadline = rrspDeadline.toLocaleDateString(locale, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  // French writes the first of the month as an ordinal: « 1er mars 2027 ».
  if (locale === 'fr-CA' && rrspDeadline.getDate() === 1) deadline = deadline.replace(/^1 /, '1er ');

  return (
    <div className="no-print relative flex flex-col gap-3 overflow-visible rounded-2xl border border-[#E8C4C9] bg-gradient-to-r from-[#FBF1F2] via-[#FBF8F1] to-[#F2F6F2] p-4 pr-11 sm:flex-row sm:items-center sm:justify-between dark:border-[#4A2A30] dark:from-[#241418] dark:via-[#1A1E1A] dark:to-[#142722]">
      <div className="flex items-center gap-3.5">
        <PennyMascot mood="celebrating" size="sm" />
        <div className="min-w-0">
          <p className="font-display text-sm font-semibold text-[#7E1526] dark:text-[#F0A3AE]">
            {t('shell.festive.greetingTitle')}
          </p>
          <p className="text-sm leading-relaxed text-[#46524D] dark:text-[#C5D2CB]">
            {t(yearEndPassed ? 'shell.festive.greetingBodyAfterYearEnd' : 'shell.festive.greetingBody', {
              year: taxYear,
              rrspDeadline: deadline,
            })}
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={onOpenTaxCenter}
        className="inline-flex items-center justify-center gap-1.5 self-start rounded-xl bg-[#173D35] px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-[#1F5146] sm:self-center dark:bg-[#2A6B5C] dark:hover:bg-[#34806E] whitespace-nowrap shrink-0"
      >
        <span>{t('shell.festive.reviewTaxCenter')}</span>
        <ArrowRight className="h-3.5 w-3.5" />
      </button>

      <button
        type="button"
        onClick={() => {
          localStorage.setItem(dismissKey, '1');
          setDismissed(true);
        }}
        aria-label={t('shell.festive.dismiss')}
        className="absolute right-2.5 top-2.5 rounded-lg p-1.5 text-[#6B7671] transition-colors hover:bg-white/70 hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:bg-[#192F2A] dark:hover:text-[#F4F2EC]"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export default HolidayGreeting;
