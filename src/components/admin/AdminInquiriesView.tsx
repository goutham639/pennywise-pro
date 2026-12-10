import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Mail,
  Send,
  XCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ClientInquiry, ClientInquiryStatus, UserProfile } from '../../types';
import { formatDate } from '../../utils/finance';
import { PageHeader } from '../shared/PageHeader';
import { PageActionsSlot } from '../layout/TopBarContext';
import { EmptyState, StatusLabel } from '../shared/UiPrimitives';

interface AdminInquiriesViewProps {
  assignedClients: UserProfile[];
  inquiries: ClientInquiry[];
  initialStatusFilter?: 'all' | 'open' | 'answered' | 'closed';
  initialInquiryId?: string | null;
  filterResetKey?: number;
  onAnswerInquiry: (params: {
    inquiry: ClientInquiry;
    reply: string;
    status: 'answered' | 'closed';
  }) => Promise<void>;
}

const STATUS_SORT_RANK: Record<ClientInquiryStatus, number> = {
  open: 0,
  answered: 1,
  closed: 2,
};

export function AdminInquiriesView({
  assignedClients,
  inquiries,
  initialStatusFilter,
  initialInquiryId,
  filterResetKey,
  onAnswerInquiry,
}: AdminInquiriesViewProps) {
  const { t } = useTranslation();

  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'answered' | 'closed'>(
    initialStatusFilter ?? 'all',
  );
  const [selectedId, setSelectedId] = useState<string | null>(initialInquiryId ?? null);

  useEffect(() => {
    setStatusFilter(initialStatusFilter ?? 'all');
    if (initialInquiryId !== undefined) {
      setSelectedId(initialInquiryId);
    }
  }, [initialStatusFilter, initialInquiryId, filterResetKey]);

  const [replyText, setReplyText] = useState('');
  const [savingAction, setSavingAction] = useState<'answered' | 'closed' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const clientMap = useMemo(
    () => new Map(assignedClients.map((c) => [c.id, c])),
    [assignedClients],
  );

  // Always sort open inquiries first, then newest first within each status
  const filteredInquiries = useMemo(() => {
    return inquiries
      .filter((inq) => (statusFilter === 'all' ? true : inq.status === statusFilter))
      .slice()
      .sort((a, b) => {
        const rankDiff = STATUS_SORT_RANK[a.status] - STATUS_SORT_RANK[b.status];
        if (rankDiff !== 0) return rankDiff;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      });
  }, [inquiries, statusFilter]);

  const activeInquiry = useMemo(
    () => filteredInquiries.find((i) => i.id === selectedId) ?? filteredInquiries[0] ?? null,
    [filteredInquiries, selectedId],
  );

  const openCount = useMemo(
    () => inquiries.filter((i) => i.status === 'open').length,
    [inquiries],
  );

  useEffect(() => {
    if (!activeInquiry) {
      setReplyText('');
      setErrorMsg(null);
      return;
    }
    setReplyText(activeInquiry.admin_reply ?? '');
    setErrorMsg(null);
  }, [activeInquiry]);

  const handleAction = async (targetStatus: 'answered' | 'closed') => {
    if (!activeInquiry) return;
    const trimmedReply = replyText.trim();

    if (targetStatus === 'answered' && !trimmedReply) {
      setErrorMsg(t('admin.inquiries.replyError'));
      return;
    }

    setSavingAction(targetStatus);
    setErrorMsg(null);
    try {
      await onAnswerInquiry({
        inquiry: activeInquiry,
        reply: trimmedReply,
        status: targetStatus,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : t('admin.inquiries.generalError'),
      );
    } finally {
      setSavingAction(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-end">
        <PageActionsSlot />
      </div>
      <PageHeader
        title={t('admin.inquiries.title')}
        actions={
          <div className="flex items-center gap-1 rounded-xl border border-[#E5E1D8] bg-white p-1 dark:border-[#223A34] dark:bg-[#132420]">
            {(
              [
                { id: 'all', label: t('admin.inquiries.filterAll', { count: inquiries.length }) },
                { id: 'open', label: t('admin.inquiries.filterOpen', { count: openCount }) },
                { id: 'answered', label: t('admin.inquiries.filterAnswered') },
                { id: 'closed', label: t('admin.inquiries.filterClosed') },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setStatusFilter(item.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  statusFilter === item.id
                    ? 'bg-[#173D35] text-white dark:bg-[#D9B66F] dark:text-[#122621]'
                    : 'text-[#56615C] hover:text-[#1E2421] dark:text-[#A5B9A5] dark:hover:text-[#F4F2EC]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Left Queue */}
        <div className="rounded-2xl border border-[#E5E1D8] bg-white shadow-[0_1px_2px_rgba(23,61,53,0.04)] xl:col-span-5 dark:border-[#223A34] dark:bg-[#132420]">
          <div className="border-b border-[#E5E1D8] px-5 py-4 dark:border-[#223A34]">
            <h2 className="font-display text-sm font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
              {t('admin.inquiries.queueTitle', { count: filteredInquiries.length })}
            </h2>
          </div>

          {filteredInquiries.length === 0 ? (
            <div className="p-6">
              <EmptyState
                pennyMood="celebrating"
                title={t('admin.inquiries.emptyQueueTitle')}
                description={t('admin.inquiries.emptyQueueDesc')}
              />
            </div>
          ) : (
            <ul className="divide-y divide-[#EFECE4] dark:divide-[#1E332D]">
              {filteredInquiries.map((inq) => {
                const client = clientMap.get(inq.client_id);
                return (
                  <li key={inq.id}>
                    <button
                      type="button"
                      onClick={() => setSelectedId(inq.id)}
                      className={`w-full p-4 text-left transition-colors ${
                        activeInquiry?.id === inq.id
                          ? 'bg-[#F7F5EF] dark:bg-[#192F2A]'
                          : 'hover:bg-[#FAF8F4] dark:hover:bg-[#192F2A]/50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="inline-flex min-w-0 items-center gap-2 text-sm font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                          <Mail className="h-4 w-4 shrink-0 text-[#173D35] dark:text-[#D9B66F]" />
                          <span className="truncate">{inq.subject}</span>
                        </span>
                        <StatusLabel status={inq.status} />
                      </div>
                      <p className="mt-1 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                        {client?.full_name ?? t('admin.inquiries.fallbackClient')} · {formatDate(inq.created_at)}
                      </p>
                      <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[#6B7671] dark:text-[#9AB0A6]">
                        {inq.message}
                      </p>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Right Detail & Reply */}
        <div className="rounded-2xl border border-[#E5E1D8] bg-white p-6 shadow-[0_1px_2px_rgba(23,61,53,0.04)] xl:col-span-7 dark:border-[#223A34] dark:bg-[#132420]">
          {!activeInquiry ? (
            <EmptyState
              pennyMood="helpful"
              title={t('admin.inquiries.emptyDetailTitle')}
              description={t('admin.inquiries.emptyDetailDesc')}
            />
          ) : (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5E1D8] pb-4 dark:border-[#223A34]">
                <div className="min-w-0">
                  <h2 className="font-display text-base font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
                    {activeInquiry.subject}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                    {t('admin.inquiries.fromLabel', {
                      name: clientMap.get(activeInquiry.client_id)?.full_name ?? t('admin.inquiries.fallbackClient'),
                      province: clientMap.get(activeInquiry.client_id)?.province
                        ? ` (${clientMap.get(activeInquiry.client_id)?.province})`
                        : '',
                      date: formatDate(activeInquiry.created_at),
                    })}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <StatusLabel status={activeInquiry.status} />
                  <StatusLabel status={activeInquiry.email_delivery_status} />
                </div>
              </div>

              {/* Full Client Message */}
              <div className="rounded-xl border border-[#E5E1D8] bg-[#FAF8F4] p-4 dark:border-[#223A34] dark:bg-[#0D1916]">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-[#56615C] dark:text-[#A5B9A5]">
                  {t('admin.inquiries.clientMessage')}
                </p>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-[#1E2421] dark:text-[#F4F2EC]">
                  {activeInquiry.message}
                </p>
              </div>

              {activeInquiry.admin_reply && activeInquiry.responded_at && (
                <div className="rounded-xl border border-[#DCE5DC] bg-[#F4F8F4] p-4 dark:border-[#26423A] dark:bg-[#172B26]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#173D35] dark:text-[#D9B66F]">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {t('admin.inquiries.lastSavedReply')}
                    </span>
                    <span className="text-[11px] text-[#56615C] dark:text-[#A5B9A5]">
                      {formatDate(activeInquiry.responded_at)}
                    </span>
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[#1E2421] dark:text-[#E5ECE6]">
                    {activeInquiry.admin_reply}
                  </p>
                </div>
              )}

              {/* Reply Box */}
              <div className="space-y-2">
                <label
                  htmlFor="admin-inquiry-reply"
                  className="block text-xs font-medium text-[#1E2421] dark:text-[#D5DDD5]"
                >
                  {t('admin.inquiries.replyLabel')}
                </label>
                <textarea
                  id="admin-inquiry-reply"
                  rows={6}
                  maxLength={5000}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  disabled={savingAction !== null}
                  placeholder={t('admin.inquiries.replyPlaceholder')}
                  className="w-full resize-y rounded-xl border border-[#D8D3C6] bg-[#FAF8F4] px-3.5 py-2.5 text-sm leading-relaxed text-[#1E2421] outline-none placeholder:text-[#8E9792] focus:border-[#173D35] focus:bg-white disabled:opacity-60 dark:border-[#2B473F] dark:bg-[#0D1916] dark:text-[#F4F2EC] dark:focus:border-[#D9B66F]"
                />
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-[#DFB6B2] bg-[#FDF4F3] p-3 text-xs text-[#8C2D25] dark:border-[#632E2B] dark:bg-[#2B1716] dark:text-[#F09A94]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#E5E1D8] pt-4 dark:border-[#223A34]">
                <button
                  type="button"
                  disabled={savingAction !== null}
                  onClick={() => handleAction('closed')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD8CE] bg-white px-4 py-2 text-xs font-semibold text-[#323C37] transition-colors hover:bg-[#F7F5EF] disabled:opacity-50 dark:border-[#2A443D] dark:bg-[#132420] dark:text-[#E5ECE8] dark:hover:bg-[#1A312B]"
                >
                  {savingAction === 'closed' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5" />
                  )}
                  {t('admin.inquiries.closeBtn')}
                </button>
                <button
                  type="button"
                  disabled={savingAction !== null || !replyText.trim()}
                  onClick={() => handleAction('answered')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#173D35] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#1F5146] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-[#D9B66F] dark:text-[#122621] dark:hover:bg-[#E4C687]"
                >
                  {savingAction === 'answered' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Send className="h-3.5 w-3.5" />
                  )}
                  {savingAction === 'answered' ? t('admin.inquiries.sendingBtn') : t('admin.inquiries.sendReplyBtn')}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
