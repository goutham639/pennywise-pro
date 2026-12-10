import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  Mail,
  MessageSquareText,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ClientInquiry, UserProfile } from '../../types';
import { formatDate } from '../../utils/finance';
import { EmptyState, StatusLabel } from '../shared/UiPrimitives';

const MAX_SUBJECT_LENGTH = 150;
const MAX_MESSAGE_LENGTH = 5000;

interface ContactTaxTeamViewProps {
  assignedAdmin: UserProfile | null;
  hasAssignedAdmin?: boolean;
  inquiries: ClientInquiry[];
  onSubmitInquiry: (params: { subject: string; message: string }) => Promise<void>;
}

export function ContactTaxTeamView({
  assignedAdmin,
  hasAssignedAdmin,
  inquiries,
  onSubmitInquiry,
}: ContactTaxTeamViewProps) {
  const { t } = useTranslation();
  const isAssigned = hasAssignedAdmin ?? Boolean(assignedAdmin);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const sortedInquiries = useMemo(
    () =>
      [...inquiries].sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      ),
    [inquiries],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAssigned) return;
    const cleanSubject = subject.trim();
    const cleanMessage = message.trim();

    if (!cleanSubject) {
      setErrorMsg(t('taxTeamPage.form.errors.subjectRequired'));
      return;
    }
    if (cleanSubject.length > MAX_SUBJECT_LENGTH) {
      setErrorMsg(t('taxTeamPage.form.errors.subjectTooLong', { max: MAX_SUBJECT_LENGTH }));
      return;
    }
    if (!cleanMessage) {
      setErrorMsg(t('taxTeamPage.form.errors.messageRequired'));
      return;
    }
    if (cleanMessage.length > MAX_MESSAGE_LENGTH) {
      setErrorMsg(t('taxTeamPage.form.errors.messageTooLong', { max: MAX_MESSAGE_LENGTH }));
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onSubmitInquiry({ subject: cleanSubject, message: cleanMessage });
      setSubject('');
      setMessage('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : t('taxTeamPage.form.errors.submitFailed'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* New Inquiry Form */}
        <section className="rounded-[24px] border border-[#E6E2D8]/85 bg-gradient-to-br from-white via-[#FDFCF9] to-[#F7F4EC]/75 p-6 shadow-[0_12px_32px_-12px_rgba(23,61,53,0.10),0_2px_10px_-2px_rgba(23,61,53,0.04)] xl:col-span-5 dark:border-[#223A34] dark:from-[#162924] dark:via-[#132420] dark:to-[#0F1E1A] dark:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.42),0_4px_12px_-4px_rgba(0,0,0,0.24)]">
          <div className="flex items-center gap-2 border-b border-[#EFECE3] pb-4 dark:border-[#1E352F]">
            <Mail className="h-4 w-4 text-[#173D35] dark:text-[#D9B66F]" />
            <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
              {t('taxTeamPage.form.title')}
            </h2>
          </div>

          {!isAssigned && (
            <p className="mt-4 rounded-xl border border-[#E6D4B4] bg-[#FCF7EC] px-3.5 py-2.5 text-xs text-[#7D5A1A] dark:border-[#4E3E1F] dark:bg-[#231D11] dark:text-[#E7C684]">
              {t('taxTeamPage.form.lockedNotice')}
            </p>
          )}

          <form onSubmit={handleSubmit} className="mt-4 space-y-4">
            <div>
              <div className="flex items-center justify-between">
                <label
                  htmlFor="client-inquiry-subject"
                  className="block text-xs font-medium text-[#1E2421] dark:text-[#D5DDD5]"
                >
                  {t('taxTeamPage.form.subjectLabel')}
                </label>
                <span className="tabular-nums text-[11px] tabular-nums text-[#6B7671] dark:text-[#A5B9A5]">
                  {subject.length} / {MAX_SUBJECT_LENGTH}
                </span>
              </div>
              <input
                id="client-inquiry-subject"
                type="text"
                required
                maxLength={MAX_SUBJECT_LENGTH}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                disabled={submitting || !isAssigned}
                placeholder={t('taxTeamPage.form.subjectPlaceholder')}
                className="mt-1.5 w-full rounded-xl border border-[#D8D3C6] bg-[#FAF8F4] px-3.5 py-2.5 text-sm text-[#1E2421] outline-none placeholder:text-[#8E9792] focus:border-[#173D35] focus:bg-white disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#2B473F] dark:bg-[#0D1916] dark:text-[#F4F2EC] dark:focus:border-[#D9B66F]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between">
                <label
                  htmlFor="client-inquiry-message"
                  className="block text-xs font-medium text-[#1E2421] dark:text-[#D5DDD5]"
                >
                  {t('taxTeamPage.form.messageLabel')}
                </label>
                <span className="tabular-nums text-[11px] tabular-nums text-[#6B7671] dark:text-[#A5B9A5]">
                  {message.length} / {MAX_MESSAGE_LENGTH}
                </span>
              </div>
              <textarea
                id="client-inquiry-message"
                required
                rows={7}
                maxLength={MAX_MESSAGE_LENGTH}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                disabled={submitting || !isAssigned}
                placeholder={t('taxTeamPage.form.messagePlaceholder')}
                className="mt-1.5 w-full resize-y rounded-xl border border-[#D8D3C6] bg-[#FAF8F4] px-3.5 py-2.5 text-sm leading-relaxed text-[#1E2421] outline-none placeholder:text-[#8E9792] focus:border-[#173D35] focus:bg-white disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#2B473F] dark:bg-[#0D1916] dark:text-[#F4F2EC] dark:focus:border-[#D9B66F]"
              />
            </div>

            <div className="flex items-start gap-2 rounded-xl border border-[#E5E1D8] bg-[#FAF8F4] p-3 text-xs leading-relaxed text-[#56615C] dark:border-[#223A34] dark:bg-[#0D1916] dark:text-[#A5B9A5]">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#173D35] dark:text-[#D9B66F]" />
              <span>{t('taxTeamPage.form.sinNotice')}</span>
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

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={!isAssigned || submitting || !subject.trim() || !message.trim()}
                className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-b from-[#1D4B41] to-[#173D35] px-4 py-2.5 text-sm font-medium text-white shadow-[0_8px_20px_-8px_rgba(23,61,53,0.45)] transition-all duration-150 hover:-translate-y-0.5 hover:from-[#235A4E] hover:to-[#1C4A40] hover:shadow-[0_12px_24px_-8px_rgba(23,61,53,0.52)] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 dark:from-[#2E7564] dark:to-[#266254] dark:hover:from-[#368875] dark:hover:to-[#2D7362]"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                {submitting
                  ? t('taxTeamPage.form.submittingButton')
                  : t('taxTeamPage.form.submitButton')}
              </button>
            </div>
          </form>
        </section>

        {/* My Inquiries List */}
        <section className="overflow-hidden rounded-[24px] border border-[#E6E2D8]/85 bg-gradient-to-b from-white via-[#FDFCF9] to-[#F8F5ED]/75 shadow-[0_12px_32px_-12px_rgba(23,61,53,0.10),0_2px_10px_-2px_rgba(23,61,53,0.04)] xl:col-span-7 dark:border-[#223A34] dark:from-[#162924] dark:via-[#132420] dark:to-[#0F1E1A] dark:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.42),0_4px_12px_-4px_rgba(0,0,0,0.24)]">
          <div className="flex items-center justify-between border-b border-[#EFECE3] px-6 py-4 dark:border-[#1E352F]">
            <div className="flex items-center gap-2">
              <MessageSquareText className="h-4 w-4 text-[#173D35] dark:text-[#D9B66F]" />
              <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                {t('taxTeamPage.inquiries.title', { count: sortedInquiries.length })}
              </h2>
            </div>
          </div>

          {sortedInquiries.length === 0 ? (
            <div className="p-6">
              <EmptyState
                pennyMood="helpful"
                title={t('taxTeamPage.inquiries.emptyTitle')}
                description={t('taxTeamPage.inquiries.emptyDescription')}
              />
            </div>
          ) : (
            <ul className="divide-y divide-[#EFECE4] dark:divide-[#1E332D]">
              {sortedInquiries.map((inq) => (
                <li key={inq.id} className="space-y-3 p-6">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-display text-sm font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
                        {inq.subject}
                      </h3>
                      <p className="mt-0.5 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                        {t('taxTeamPage.inquiries.sentOn', { date: formatDate(inq.created_at) })}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <StatusLabel
                        status={inq.status}
                        label={t(`taxTeamPage.status.${inq.status}`)}
                      />
                      {inq.email_delivery_status !== 'not_configured' && (
                        <StatusLabel
                          status={inq.email_delivery_status}
                          label={t(`taxTeamPage.emailStatus.${inq.email_delivery_status}`)}
                        />
                      )}
                    </div>
                  </div>

                  <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#323C37] dark:text-[#D5DDD5]">
                    {inq.message}
                  </p>

                  {inq.admin_reply && (
                    <div className="rounded-2xl border border-[#B9D8C8] bg-gradient-to-br from-[#EAF6F0] via-[#F2FAF6] to-[#F9FDFA] p-4 dark:border-[#2A5446] dark:from-[#16342B] dark:via-[#142C25] dark:to-[#11241E]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-[#173D35] dark:text-[#D9B66F]">
                          {t('taxTeamPage.inquiries.adminReply')}
                        </p>
                        {inq.responded_at && (
                          <span className="text-[11px] text-[#56615C] dark:text-[#A5B9A5]">
                            {formatDate(inq.responded_at)}
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-[#1E2421] dark:text-[#E5ECE6]">
                        {inq.admin_reply}
                      </p>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
