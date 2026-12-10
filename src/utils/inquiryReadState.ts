import type { ClientInquiry } from '../types';

const STORAGE_PREFIX = 'pennywise_read_inquiry_replies_';

export function getInquiryReplyKey(inquiry: ClientInquiry): string {
  return `${inquiry.id}:${inquiry.responded_at ?? inquiry.updated_at}`;
}

export function getReadInquiryReplyKeys(userId: string): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${userId}`);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === 'string'));
  } catch {
    return new Set();
  }
}

export function markInquiryRepliesRead(userId: string, inquiries: ClientInquiry[]): void {
  if (typeof window === 'undefined') return;
  const answeredKeys = inquiries
    .filter((i) => Boolean(i.admin_reply && i.admin_reply.trim()))
    .map(getInquiryReplyKey);
  if (answeredKeys.length === 0) return;

  try {
    const existing = getReadInquiryReplyKeys(userId);
    let changed = false;
    for (const key of answeredKeys) {
      if (!existing.has(key)) {
        existing.add(key);
        changed = true;
      }
    }
    if (changed) {
      window.localStorage.setItem(`${STORAGE_PREFIX}${userId}`, JSON.stringify(Array.from(existing)));
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function getUnreadTaxTeamReplies(
  userId: string,
  inquiries: ClientInquiry[],
): ClientInquiry[] {
  const readKeys = getReadInquiryReplyKeys(userId);
  return inquiries
    .filter((inquiry) => Boolean(inquiry.admin_reply && inquiry.admin_reply.trim()))
    .filter((inquiry) => !readKeys.has(getInquiryReplyKey(inquiry)))
    .sort((a, b) =>
      (b.responded_at ?? b.updated_at).localeCompare(a.responded_at ?? a.updated_at),
    );
}
