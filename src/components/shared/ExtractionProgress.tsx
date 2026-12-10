import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileText } from 'lucide-react';

/** Stages shown while Gemini reads a document. Timings are cosmetic (we get no real progress events). */
const STAGES = [
  { key: 'reading', at: 0 },
  { key: 'amounts', at: 5 },
  { key: 'taxes', at: 11 },
  { key: 'category', at: 18 },
  { key: 'duplicates', at: 26 },
] as const;
const SLOW_AFTER_S = 40;

/** Icon tile with a scan line sweeping over a document. Replaces the plain file icon while processing. */
export function ScanningDocIcon() {
  return (
    <div
      aria-hidden="true"
      className="penny-scan-tile relative mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#EEF3EE] text-[#173D35] dark:bg-[#17302A] dark:text-[#A5D0BF]"
    >
      <FileText className="h-5 w-5" />
      <span className="penny-scan-line" />
    </div>
  );
}

/**
 * Progress strip shown under a document card while extraction runs:
 * staged messages, elapsed time and an indeterminate shimmer bar.
 */
export function ExtractionProgress() {
  const { t } = useTranslation();
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    const started = Date.now();
    const id = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(id);
  }, []);

  const slow = elapsed >= SLOW_AFTER_S;
  const stageIndex = STAGES.reduce((acc, s, i) => (elapsed >= s.at ? i : acc), 0);

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-t border-[#EEF0EA] px-4 pb-4 pt-3 sm:px-5 dark:border-[#1B312B]"
    >
      <div className="mb-2.5 flex items-center justify-between gap-3 text-xs">
        <p
          key={slow ? 'slow' : STAGES[stageIndex].key}
          className="penny-stage-in font-medium text-[#173D35] dark:text-[#E5ECE6]"
        >
          {slow ? t('shell.extraction.slow') : t(`shell.extraction.stages.${STAGES[stageIndex].key}`)}
        </p>
        <span className="tabular-nums shrink-0 text-[#7B8681] dark:text-[#89A096]">
          {t('shell.extraction.elapsed', { seconds: elapsed })}
        </span>
      </div>

      <div className="relative h-1.5 overflow-hidden rounded-full bg-[#EEF0EA] dark:bg-[#1B312B]">
        <span className={`penny-progress-sweep ${slow ? 'penny-progress-slow' : ''}`} />
      </div>

      <ol className="mt-2.5 flex flex-wrap gap-x-3 gap-y-1">
        {STAGES.map((s, i) => {
          const done = i < stageIndex;
          const active = i === stageIndex;
          return (
            <li
              key={s.key}
              className={`inline-flex items-center gap-1.5 text-[11px] transition-colors ${
                done
                  ? 'text-[#1E6B52] dark:text-[#7CD4B2]'
                  : active
                    ? 'text-[#173D35] dark:text-[#F4F2EC]'
                    : 'text-[#A4ACA8] dark:text-[#5C7068]'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  done
                    ? 'bg-[#1E6B52] dark:bg-[#7CD4B2]'
                    : active
                      ? 'penny-dot-pulse bg-[#D9B66F]'
                      : 'bg-[#D4D8D3] dark:bg-[#2A4038]'
                }`}
              />
              {t(`shell.extraction.steps.${s.key}`)}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export default ExtractionProgress;
