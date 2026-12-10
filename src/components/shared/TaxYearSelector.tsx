import React from 'react';
import { CRA_TAX_YEAR_RULES } from '../../utils/finance';

export const DEFAULT_TAX_YEARS: readonly number[] = [2026, 2025, 2024];

export function resolveSupportedTaxYear(year?: number | string | null): number {
  const parsed =
    typeof year === 'number' ? year : year && year !== 'all' ? Number(year) : NaN;
  if (Number.isFinite(parsed) && CRA_TAX_YEAR_RULES[parsed]) {
    return parsed;
  }
  return 2026;
}

export function getAvailableTaxYears(preferredTaxYear?: number | null): number[] {
  const years = new Set<number>(DEFAULT_TAX_YEARS);
  if (preferredTaxYear && CRA_TAX_YEAR_RULES[preferredTaxYear]) {
    years.add(preferredTaxYear);
  }
  return Array.from(years).sort((a, b) => b - a);
}

interface TaxYearSelectorProps {
  years?: readonly number[];
  selectedYear: number;
  onChange: (year: number) => void;
  ariaLabel?: string;
}

export function TaxYearSelector({
  years = DEFAULT_TAX_YEARS,
  selectedYear,
  onChange,
  ariaLabel = 'Select tax year',
}: TaxYearSelectorProps) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className="flex items-center gap-1 rounded-2xl border border-[#E6E2D8]/90 bg-gradient-to-b from-white to-[#FAF8F3] p-1 shadow-[0_6px_20px_-8px_rgba(23,61,53,0.10)] dark:border-[#243E37] dark:from-[#162924] dark:to-[#12221E] dark:shadow-[0_6px_20px_-8px_rgba(0,0,0,0.4)]"
    >
      {years.map((yr) => (
        <button
          key={yr}
          type="button"
          aria-pressed={selectedYear === yr}
          onClick={() => onChange(yr)}
          className={`rounded-xl px-3 py-1.5 text-xs font-medium transition-all duration-150 whitespace-nowrap shrink-0 ${
            selectedYear === yr
              ? 'bg-gradient-to-b from-[#1D4B41] to-[#173D35] text-white shadow-[0_4px_12px_-4px_rgba(23,61,53,0.45)] dark:from-[#2F7867] dark:to-[#266254]'
              : 'text-[#56615C] hover:bg-[#F3EFE6]/70 hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:bg-[#1B332D] dark:hover:text-white'
          }`}
        >
          {yr}
        </button>
      ))}
    </div>
  );
}
