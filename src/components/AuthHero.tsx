import React from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle2 } from 'lucide-react';
import { BrandMark } from './shared/UiPrimitives';

const SAMPLE_ROWS = ['receipt', 't4', 'rrsp'] as const;

/**
 * Logged-out intro panel: tells a first-time visitor what PennyWise Pro does.
 * Desktop shows a sample of what the app produces; mobile keeps only the
 * headline and summary so the sign-in form stays near the top.
 */
export function AuthHero() {
  const { t } = useTranslation();
  return (
    <div className="mt-8 rounded-3xl bg-[#173D35] p-6 text-white shadow-sm lg:mt-0 lg:p-10 dark:bg-[#132420] dark:ring-1 dark:ring-[#223A34]">
      <div className="flex items-center gap-2.5">
        <BrandMark className="h-8 w-8" />
        <span className="font-display text-lg font-bold tracking-tight text-white">PennyWise Pro</span>
      </div>
      <h1 className="mt-5 font-display text-2xl font-bold leading-tight tracking-tight lg:mt-8 lg:text-4xl">
        {t('account.auth.hero.title')}
      </h1>
      <p className="mt-4 max-w-md text-sm leading-relaxed text-white/75 lg:text-base">
        {t('account.auth.hero.subtitle')}
      </p>

      <div className="mt-8 hidden rounded-2xl bg-white/[0.06] p-5 ring-1 ring-white/10 lg:block">
        <div className="flex items-baseline justify-between">
          <span className="text-xs text-white/60">{t('account.auth.hero.sample.estimate')}</span>
          <span className="font-display text-2xl font-bold tabular-nums text-[#D9B66F]">
            {t('account.auth.hero.sample.amount')}
          </span>
        </div>
        <div className="mt-4 space-y-2.5 text-sm">
          {SAMPLE_ROWS.map((k) => (
            <div key={k} className="flex items-center gap-2.5 text-white/85">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#D9B66F]" />
              <span>{t(`account.auth.hero.sample.${k}`)}</span>
            </div>
          ))}
        </div>
      </div>

      <p className="mt-6 hidden max-w-md text-[11px] leading-relaxed text-white/55 lg:block">
        {t('account.auth.hero.disclaimer')}
      </p>
    </div>
  );
}

export function AuthHeroDisclaimer({ className = '' }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <p className={`text-[11px] leading-relaxed text-[#56615C] dark:text-[#A5B9A5] ${className}`}>
      {t('account.auth.hero.disclaimer')}
    </p>
  );
}
