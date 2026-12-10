import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  X,
  XCircle,
} from 'lucide-react';
import type { ToastItem } from '../../types';
import { PennyMascot, type PennyMood } from './PennyMascot';

export function BrandMark({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Forest green rounded badge */}
      <rect width="40" height="40" rx="11" className="fill-[#173D35] dark:fill-[#22584C]" />
      {/* Subtle muted gold coin rim */}
      <circle
        cx="20"
        cy="20.5"
        r="13.5"
        stroke="#D9B66F"
        strokeWidth="1.6"
        strokeOpacity="0.9"
      />
      {/* Clean geometric 'P' coin monogram in warm ivory */}
      <path
        d="M15.2 28.5V13.2H21.2C24.5 13.2 26.8 15.1 26.8 18.1C26.8 21.1 24.5 23 21.2 23H18.4V28.5H15.2ZM18.4 20.1H21C22.6 20.1 23.6 19.3 23.6 18.1C23.6 16.9 22.6 16.1 21 16.1H18.4V20.1Z"
        fill="#F7F5EF"
      />
      {/* Penny's signature soft-coral maple leaf sprout accent crowning the coin */}
      <path
        d="M27.6 7.5L28.7 10.1L31.4 9.5L30 11.9L31.9 13.4L29.1 13.8L29.1 16L27.2 14.3L25.2 15.6L25.7 13.4L23.5 12.1L25.9 11.2L25.4 8.7L27.1 10.1L27.6 7.5Z"
        fill="#F4A28C"
      />
    </svg>
  );
}

/**
 * Unboxed semantic status label adhering to Zero-Pill and No-Hue-Only-Signaling rules.
 * Always pairs an explicit text label with an icon.
 */
export function StatusLabel({
  status,
  label,
}: {
  status:
    | 'Uploaded'
    | 'Processing'
    | 'Review Required'
    | 'Client Confirmed'
    | 'Confirmed'
    | 'Failed'
    | 'Pending'
    | 'Rescheduled'
    | 'Cancelled'
    | 'Past'
    | 'recorded'
    | 'verified'
    | 'sent'
    | 'not_configured'
    | 'failed'
    | 'skipped'
    | 'open'
    | 'answered'
    | 'closed';
  label?: string;
}) {
  const { t } = useTranslation();

  const map: Record<
    string,
    { label: string; colorClass: string; Icon: React.ComponentType<{ className?: string }> }
  > = {
    Uploaded: {
      label: t('shell.status.uploaded'),
      colorClass: 'text-[#56615C] dark:text-[#A5B9A5]',
      Icon: Clock,
    },
    Processing: {
      label: t('shell.status.processing'),
      colorClass: 'text-[#173D35] dark:text-[#A5B9A5]',
      Icon: Loader2,
    },
    'Review Required': {
      label: t('shell.status.reviewRequired'),
      colorClass: 'text-[#A06218] dark:text-[#D9B66F]',
      Icon: AlertTriangle,
    },
    'Client Confirmed': {
      label: t('shell.status.clientConfirmed'),
      colorClass: 'text-[#1E6B52] dark:text-[#7CD4B2]',
      Icon: CheckCircle2,
    },
    Confirmed: {
      label: t('shell.status.confirmed'),
      colorClass: 'text-[#1E6B52] dark:text-[#7CD4B2]',
      Icon: CheckCircle2,
    },
    Failed: {
      label: t('shell.status.failed'),
      colorClass: 'text-[#B5413B] dark:text-[#F4A28C]',
      Icon: XCircle,
    },
    Pending: {
      label: t('shell.status.pending'),
      colorClass: 'text-[#A06218] dark:text-[#D9B66F]',
      Icon: Clock,
    },
    Rescheduled: {
      label: t('shell.status.rescheduled'),
      colorClass: 'text-[#285E6B] dark:text-[#89CBD9]',
      Icon: Clock,
    },
    Cancelled: {
      label: t('shell.status.cancelled'),
      colorClass: 'text-[#6D7772] dark:text-[#84948E]',
      Icon: XCircle,
    },
    Past: {
      label: t('shell.status.past'),
      colorClass: 'text-[#6D7772] dark:text-[#84948E]',
      Icon: Clock,
    },
    recorded: {
      label: t('shell.status.recorded'),
      colorClass: 'text-[#56615C] dark:text-[#A5B9A5]',
      Icon: Clock,
    },
    verified: {
      label: t('shell.status.verified'),
      colorClass: 'text-[#1E6B52] dark:text-[#7CD4B2]',
      Icon: CheckCircle2,
    },
    sent: {
      label: t('shell.status.sent'),
      colorClass: 'text-[#1E6B52] dark:text-[#7CD4B2]',
      Icon: CheckCircle2,
    },
    not_configured: {
      label: t('shell.status.not_configured'),
      colorClass: 'text-[#A06218] dark:text-[#D9B66F]',
      Icon: AlertCircle,
    },
    failed: {
      label: t('shell.status.emailFailed'),
      colorClass: 'text-[#B5413B] dark:text-[#F4A28C]',
      Icon: XCircle,
    },
    skipped: {
      label: t('shell.status.skipped'),
      colorClass: 'text-[#56615C] dark:text-[#A5B9A5]',
      Icon: Info,
    },
    open: {
      label: t('shell.status.open'),
      colorClass: 'text-[#A06218] dark:text-[#D9B66F]',
      Icon: Clock,
    },
    answered: {
      label: t('shell.status.answered'),
      colorClass: 'text-[#1E6B52] dark:text-[#7CD4B2]',
      Icon: CheckCircle2,
    },
    closed: {
      label: t('shell.status.closed'),
      colorClass: 'text-[#56615C] dark:text-[#A5B9A5]',
      Icon: XCircle,
    },
  };

  const entry = map[status] ?? {
    label: status,
    colorClass: 'text-[#56615C] dark:text-[#A5B9A5]',
    Icon: Info,
  };
  const Icon = entry.Icon;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${entry.colorClass}`}>
      <Icon className={`h-3.5 w-3.5 shrink-0 ${status === 'Processing' ? 'animate-spin' : ''}`} />
      <span>{label ?? entry.label}</span>
    </span>
  );
}

/**
 * Unboxed semantic invoice payment status label (Zero-Pill + Icon + Text).
 */
export function PaymentStatusLabel({
  status,
  label,
}: {
  status: 'unpaid' | 'partially_paid' | 'paid' | 'unknown';
  label?: string;
}) {
  const { t } = useTranslation();

  const map: Record<
    'unpaid' | 'partially_paid' | 'paid' | 'unknown',
    { label: string; colorClass: string; Icon: React.ComponentType<{ className?: string }> }
  > = {
    unpaid: {
      label: t('shell.paymentStatus.unpaid'),
      colorClass: 'text-[#B5413B] dark:text-[#F4A28C]',
      Icon: AlertCircle,
    },
    partially_paid: {
      label: t('shell.paymentStatus.partially_paid'),
      colorClass: 'text-[#A06218] dark:text-[#D9B66F]',
      Icon: Clock,
    },
    paid: {
      label: t('shell.paymentStatus.paid'),
      colorClass: 'text-[#1E6B52] dark:text-[#7CD4B2]',
      Icon: CheckCircle2,
    },
    unknown: {
      label: t('shell.paymentStatus.unknown'),
      colorClass: 'text-[#56615C] dark:text-[#A5B9A5]',
      Icon: Info,
    },
  };

  const entry = map[status] ?? map.unknown;
  const Icon = entry.Icon;

  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap ${entry.colorClass}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span>{label ?? entry.label}</span>
    </span>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  destructive = false,
  loading = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const effectiveConfirm = confirmLabel ?? t('shell.common.confirm');
  const effectiveCancel = cancelLabel ?? t('shell.common.cancel');

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-[#0D1916]/50 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[#E5E1D8] bg-white p-6 shadow-xl dark:border-[#223A34] dark:bg-[#132420]"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="confirm-dialog-title" className="font-display text-base font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
          {title}
        </h3>
        <p className="mt-2 text-sm leading-relaxed text-[#56615C] dark:text-[#B3C1BA]">{description}</p>
        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="rounded-xl border border-[#DDD8CE] px-4 py-2 text-sm font-medium text-[#323C37] transition-colors hover:bg-[#F7F5EF] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#173D35] disabled:opacity-50 dark:border-[#2A443D] dark:text-[#E5ECE8] dark:hover:bg-[#1A312B] whitespace-nowrap"
          >
            {effectiveCancel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-medium text-white transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60 whitespace-nowrap ${
              destructive
                ? 'bg-[#B8463F] hover:bg-[#9D3A34] focus-visible:outline-[#B8463F]'
                : 'bg-[#173D35] hover:bg-[#1F5146] focus-visible:outline-[#173D35] dark:bg-[#2A6B5C] dark:hover:bg-[#34806E]'
            }`}
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            {effectiveConfirm}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ToastContainer({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}) {
  const { t } = useTranslation();

  if (toasts.length === 0) return null;

  return (
    <div
      className="no-print fixed bottom-5 right-5 z-50 flex w-full max-w-sm flex-col gap-2.5 px-4 sm:px-0"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const Icon =
          toast.type === 'success'
            ? CheckCircle2
            : toast.type === 'error'
              ? XCircle
              : toast.type === 'warning'
                ? AlertTriangle
                : Info;
        const iconColor =
          toast.type === 'success'
            ? 'text-[#1E6B52] dark:text-[#7CD4B2]'
            : toast.type === 'error'
              ? 'text-[#B5413B] dark:text-[#F4A28C]'
              : toast.type === 'warning'
                ? 'text-[#A06218] dark:text-[#D9B66F]'
                : 'text-[#173D35] dark:text-[#A5B9A5]';

        return (
          <div
            key={toast.id}
            className="flex items-start gap-3 rounded-2xl border border-[#E5E1D8] bg-white p-4 shadow-lg dark:border-[#26413A] dark:bg-[#132420]"
          >
            <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-[#1E2421] dark:text-[#F4F2EC]">{toast.title}</p>
              {toast.description && (
                <p className="mt-1 text-xs leading-relaxed text-[#56615C] dark:text-[#B3C1BA]">
                  {toast.description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label={t('shell.common.dismiss')}
              className="rounded-lg p-1 text-[#7B8681] hover:bg-[#F7F5EF] hover:text-[#1E2421] dark:hover:bg-[#1C332D] dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  actionLabel,
  onAction,
  pennyMood,
}: {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  pennyMood?: PennyMood;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#D8D3C8] bg-[#FAF8F4] px-6 py-10 text-center dark:border-[#264039] dark:bg-[#11201C]">
      {pennyMood && <PennyMascot mood={pennyMood} size="md" className="mb-3.5" />}
      <h4 className="font-display text-sm font-semibold text-[#1E2421] dark:text-[#F4F2EC]">{title}</h4>
      <p className="mt-1.5 max-w-md text-sm text-[#56615C] dark:text-[#A9B8B1]">{description}</p>
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-5 rounded-xl bg-[#173D35] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[#1F5146] dark:bg-[#2A6B5C] dark:hover:bg-[#34806E] whitespace-nowrap"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}
