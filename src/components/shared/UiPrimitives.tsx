import React, { useEffect, useId } from 'react';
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
  // Same artwork as public/favicon.svg (gold "P" coin with Penny's sprout).
  // Gradient ids are made unique per instance so several marks can share a page.
  const uid = useId().replace(/:/g, '');
  const bg = `pw-bg-${uid}`;
  const gold = `pw-gold-${uid}`;
  const shine = `pw-shine-${uid}`;
  return (
    <svg viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={bg} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#22604F" />
          <stop offset="1" stopColor="#0F2620" />
        </linearGradient>
        <linearGradient id={gold} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#F0D9A0" />
          <stop offset="0.55" stopColor="#D9B66F" />
          <stop offset="1" stopColor="#B98A3E" />
        </linearGradient>
        <radialGradient id={shine} cx="0.35" cy="0.28" r="0.6">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.4" />
          <stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width="512" height="512" rx="114" fill={`url(#${bg})`} />
      <circle cx="256" cy="284" r="160" fill="#0B1E19" opacity="0.35" />
      <circle cx="256" cy="274" r="160" fill={`url(#${gold})`} />
      <circle cx="256" cy="274" r="160" fill={`url(#${shine})`} />
      <circle cx="256" cy="274" r="134" fill="none" stroke="#A77B33" strokeWidth="7" opacity="0.6" />
      <path
        d="M206 370 V182 H276 C318 182 346 206 346 244 C346 282 318 306 276 306 H246 V370 Z M246 272 H272 C292 272 304 262 304 244 C304 226 292 216 272 216 H246 Z"
        fill="#173D35"
      />
      <path d="M330 122 C330 100 340 84 358 74" stroke="#F0D9A0" strokeWidth="14" strokeLinecap="round" fill="none" />
      <path
        d="M358 74 C384 58 410 74 401 94 C393 110 370 106 374 92"
        stroke="#F0D9A0"
        strokeWidth="12"
        strokeLinecap="round"
        fill="none"
      />
      <path d="M328 106 C304 74 272 86 277 106 C282 124 312 122 328 106 Z" fill="#F0D9A0" />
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
