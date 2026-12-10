import type { TFunction } from 'i18next';
import { formatShortDate } from './finance';

/**
 * Notifications are stored in the database in English (the sender's language is not the
 * recipient's). This translates the known, app-generated titles and messages at display
 * time so each reader sees their own UI language. Free text written by an advisor
 * (custom instructions, notes) and unknown formats are shown unchanged.
 */

// Stored dates are either ISO ("2026-12-04") or English short dates ("Dec 4, 2026").
function toIsoDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  const mm = String(parsed.getMonth() + 1).padStart(2, '0');
  const dd = String(parsed.getDate()).padStart(2, '0');
  return `${parsed.getFullYear()}-${mm}-${dd}`;
}

function localDate(raw: string): string {
  const iso = toIsoDate(raw);
  return iso ? formatShortDate(iso) : raw;
}

export function localizeNotificationTitle(title: string, t: TFunction): string {
  let m = title.match(/^Appointment Confirmed — (.+) at (\S+)$/);
  if (m) return t('notificationText.appointmentConfirmed', { date: localDate(m[1]), time: m[2] });
  m = title.match(/^Appointment Rescheduled — (.+) at (\S+)$/);
  if (m) return t('notificationText.appointmentRescheduled', { date: localDate(m[1]), time: m[2] });
  m = title.match(/^Appointment Cancelled — (.+)$/);
  if (m) return t('notificationText.appointmentCancelled', { date: localDate(m[1]) });
  m = title.match(/^Missing Document Request: (.+)$/);
  if (m) return t('notificationText.missingDocument', { document: m[1] });
  if (title === 'Your tax advisor has been assigned') return t('notificationText.advisorAssignedTitle');
  return title;
}

/** True when the title names an appointment ("… — Dec 4, 2026 at 10:00") whose time has passed. */
function appointmentHasPassed(title: string | undefined, now: Date = new Date()): boolean {
  if (!title) return false;
  const m = title.match(/^Appointment (?:Confirmed|Rescheduled) — (.+) at (\d{1,2}):(\d{2})$/);
  if (!m) return false;
  const iso = toIsoDate(m[1]);
  if (!iso) return false;
  const [y, mo, d] = iso.split('-').map(Number);
  const when = new Date(y, mo - 1, d, Number(m[2]), Number(m[3]));
  return when.getTime() < now.getTime();
}

/**
 * `title` is optional; when given, confirmed/rescheduled appointment messages whose
 * appointment is already over say so instead of calling it "upcoming".
 */
export function localizeNotificationMessage(message: string, t: TFunction, title?: string): string {
  if (
    appointmentHasPassed(title) &&
    (message === 'Your tax administrator has confirmed your upcoming consultation.' ||
      message === 'Your tax administrator updated the date and time of your upcoming appointment.')
  ) {
    return t('notificationText.appointmentPassedMessage');
  }
  switch (message) {
    case 'Your tax administrator has confirmed your upcoming consultation.':
      return t('notificationText.confirmedMessage');
    case 'Your tax administrator updated the date and time of your upcoming appointment.':
      return t('notificationText.rescheduledMessage');
    case 'Your scheduled consultation was cancelled by your tax administrator. Please book a new time in PennyWise Pro.':
      return t('notificationText.cancelledMessage');
    default:
      break;
  }
  let m = message.match(/^(.+) is now your tax advisor\. You can message them or book an appointment from My Tax Team\.$/);
  if (m) return t('notificationText.advisorAssignedMessage', { name: m[1] });
  m = message.match(/^Please upload "(.+)" to your PennyWise Pro Document Vault when convenient\.$/);
  if (m) return t('notificationText.missingDocumentMessage', { document: m[1] });
  return message;
}
