import React from 'react';
import { useTranslation } from 'react-i18next';
import clownImg from '../../assets/images/clown_banner.png';

/** Dashboard welcome banner with the clown mascot. */
export function ClownBanner() {
  const { t } = useTranslation();

  return (
    <div className="no-print flex items-center gap-4 overflow-hidden rounded-2xl border border-[#DDD8CE]/90 bg-gradient-to-r from-white via-[#FAF8F3] to-[#FDF1EE] p-4 sm:gap-6 sm:p-5 dark:border-[#2A443D] dark:from-[#172C26] dark:via-[#152822] dark:to-[#241A1C]">
      <img
        src={clownImg}
        alt=""
        aria-hidden="true"
        className="h-20 w-auto shrink-0 select-none drop-shadow-[0_8px_14px_rgba(23,61,53,0.18)] sm:h-24"
        draggable={false}
      />
      <div className="min-w-0">
        <p className="font-display text-lg font-semibold leading-snug text-[#173D35] sm:text-xl dark:text-[#F4F2EC]">
          {t('dashboard.clownBanner.title')}
        </p>
        <p className="mt-1 text-sm leading-relaxed text-[#46524D] dark:text-[#C5D2CB]">
          {t('dashboard.clownBanner.body')}{' '}
          <span className="font-semibold text-[#173D35] underline decoration-[#E8335A] decoration-2 underline-offset-4 dark:text-[#F4F2EC]">
            {t('dashboard.clownBanner.cta')}
          </span>
        </p>
      </div>
    </div>
  );
}

export default ClownBanner;
