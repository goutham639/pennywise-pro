import { useSyncExternalStore } from 'react';

/**
 * Festive (holiday) mode.
 *
 * - On by default during the holiday season (Dec 1 – Jan 6), off otherwise.
 * - An explicit choice from the header toggle is remembered and always wins.
 * - Applied as a `festive` class on <html> so CSS (the `festive:` variant)
 *   can style without prop drilling, same pattern as `dark`.
 */

const STORAGE_KEY = 'pennywise-pro-festive';

export function isHolidaySeason(now: Date = new Date()): boolean {
  const month = now.getMonth();
  return month === 11 || (month === 0 && now.getDate() <= 6);
}

function readInitial(): boolean {
  if (typeof window === 'undefined') return false;
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored === 'on') return true;
  if (stored === 'off') return false;
  return isHolidaySeason();
}

let festive = readInitial();
const listeners = new Set<() => void>();

function apply() {
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('festive', festive);
  }
}
apply();

export function setFestiveMode(next: boolean) {
  festive = next;
  localStorage.setItem(STORAGE_KEY, next ? 'on' : 'off');
  apply();
  listeners.forEach((l) => l());
}

export function toggleFestiveMode() {
  setFestiveMode(!festive);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useFestiveMode(): boolean {
  return useSyncExternalStore(subscribe, () => festive, () => false);
}

/**
 * Tax-relevant dates for the season's greeting.
 * The greeting refers to the tax year that is closing: in January that is last year.
 * RRSP deadline = 60th day of the following year (March 1, or Feb 29 in a leap year).
 */
export function getSeasonTaxDates(now: Date = new Date()) {
  const taxYear = now.getMonth() === 0 ? now.getFullYear() - 1 : now.getFullYear();
  const rrspDeadline = new Date(taxYear + 1, 0, 60);
  return { taxYear, rrspDeadline, yearEndPassed: now.getMonth() === 0 };
}
