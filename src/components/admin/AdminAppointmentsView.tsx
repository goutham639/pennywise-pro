import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Calendar, CheckCircle2, Clock, RefreshCw, X, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { APPOINTMENT_TIME_SLOTS } from '../../data/craReferences';
import type { Appointment, AppointmentStatus, UserProfile } from '../../types';
import { formatDate, getTodayIsoDate, isAppointmentPast } from '../../utils/finance';
import { PageHeader } from '../shared/PageHeader';
import { PageActionsSlot } from '../layout/TopBarContext';
import { ConfirmDialog, EmptyState, StatusLabel } from '../shared/UiPrimitives';

interface AdminAppointmentsViewProps {
  assignedClients: UserProfile[];
  appointments: Appointment[];
  initialStatusFilter?: 'all' | AppointmentStatus;
  filterResetKey?: number;
  onConfirmAppointment: (apt: Appointment) => Promise<void>;
  onRescheduleAppointment: (apt: Appointment, newDate: string, newTime: string, note: string) => Promise<void>;
  onCancelAppointment: (apt: Appointment) => Promise<void>;
}

type AdminAppointmentFilter = 'all' | AppointmentStatus | 'Past';

export function AdminAppointmentsView({
  assignedClients,
  appointments,
  initialStatusFilter,
  filterResetKey,
  onConfirmAppointment,
  onRescheduleAppointment,
  onCancelAppointment,
}: AdminAppointmentsViewProps) {
  const { t } = useTranslation();
  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const [statusFilter, setStatusFilter] = useState<AdminAppointmentFilter>(
    initialStatusFilter ?? 'all',
  );
  const [rescheduleTarget, setRescheduleTarget] = useState<Appointment | null>(null);
  const [newDate, setNewDate] = useState('');
  const [newTime, setNewTime] = useState('');
  const [adminNote, setAdminNote] = useState('');
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Appointment | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    setStatusFilter(initialStatusFilter ?? 'all');
  }, [initialStatusFilter, filterResetKey]);

  const clientMap = useMemo(
    () => new Map(assignedClients.map((c) => [c.id, c])),
    [assignedClients],
  );

  const { upcomingAll, pastAll } = useMemo(() => {
    const now = new Date();
    const upcoming: Appointment[] = [];
    const past: Appointment[] = [];
    for (const apt of appointments) {
      if (isAppointmentPast(apt, now)) {
        past.push(apt);
      } else {
        upcoming.push(apt);
      }
    }
    upcoming.sort((a, b) =>
      `${a.appointment_date} ${a.start_time}`.localeCompare(`${b.appointment_date} ${b.start_time}`),
    );
    past.sort((a, b) =>
      `${b.appointment_date} ${b.start_time}`.localeCompare(`${a.appointment_date} ${a.start_time}`),
    );
    return { upcomingAll: upcoming, pastAll: past };
  }, [appointments]);

  const pendingCount = useMemo(
    () => upcomingAll.filter((a) => a.status === 'Pending').length,
    [upcomingAll],
  );
  const confirmedCount = useMemo(
    () => upcomingAll.filter((a) => a.status === 'Confirmed').length,
    [upcomingAll],
  );

  const visibleUpcoming = useMemo(() => {
    if (statusFilter === 'Past') return [];
    if (statusFilter === 'all') return upcomingAll;
    return upcomingAll.filter((a) => a.status === statusFilter);
  }, [upcomingAll, statusFilter]);

  const visiblePast = useMemo(() => {
    if (statusFilter === 'all' || statusFilter === 'Past') return pastAll;
    if (statusFilter === 'Cancelled') return pastAll.filter((a) => a.status === 'Cancelled');
    return [];
  }, [pastAll, statusFilter]);

  const hasConflict = (date: string, time: string, excludeId?: string) => {
    return appointments.some(
      (a) =>
        a.id !== excludeId &&
        a.status !== 'Cancelled' &&
        a.appointment_date === date &&
        a.start_time.slice(0, 5) === time.slice(0, 5),
    );
  };

  const firstAvailableRescheduleSlot = useMemo(() => {
    if (!rescheduleTarget || !newDate) return '';
    const now = new Date();
    return (
      APPOINTMENT_TIME_SLOTS.find(
        (slot) =>
          !hasConflict(newDate, slot, rescheduleTarget.id) &&
          !isAppointmentPast({ appointment_date: newDate, start_time: slot }, now),
      ) ?? ''
    );
  }, [rescheduleTarget, newDate, appointments]);

  useEffect(() => {
    if (!rescheduleTarget || !newDate) return;
    const now = new Date();
    const currentValid =
      Boolean(newTime) &&
      !hasConflict(newDate, newTime, rescheduleTarget.id) &&
      !isAppointmentPast({ appointment_date: newDate, start_time: newTime }, now);
    if (!currentValid) {
      setNewTime(firstAvailableRescheduleSlot);
    }
  }, [rescheduleTarget, newDate, newTime, firstAvailableRescheduleSlot, appointments]);

  const openReschedule = (apt: Appointment) => {
    const initialDate = isAppointmentPast(apt) ? todayIso : apt.appointment_date;
    setRescheduleTarget(apt);
    setNewDate(initialDate);
    const now = new Date();
    const preferred = apt.start_time.slice(0, 5);
    const canKeepPreferred =
      !hasConflict(initialDate, preferred, apt.id) &&
      !isAppointmentPast({ appointment_date: initialDate, start_time: preferred }, now);
    const firstOpen =
      APPOINTMENT_TIME_SLOTS.find(
        (slot) =>
          !hasConflict(initialDate, slot, apt.id) &&
          !isAppointmentPast({ appointment_date: initialDate, start_time: slot }, now),
      ) ?? '';
    setNewTime(canKeepPreferred ? preferred : firstOpen);
    setAdminNote(apt.admin_notes ?? '');
    setRescheduleError(null);
  };

  const handleRescheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget) return;
    setRescheduleError(null);

    if (!newTime) {
      setRescheduleError(t('admin.appointments.rescheduleModal.noSlotsError'));
      return;
    }

    if (hasConflict(newDate, newTime, rescheduleTarget.id)) {
      setRescheduleError(t('admin.appointments.rescheduleModal.conflictError'));
      return;
    }

    setBusyId(rescheduleTarget.id);
    try {
      await onRescheduleAppointment(rescheduleTarget, newDate, newTime, adminNote.trim());
      setRescheduleTarget(null);
    } catch (err) {
      setRescheduleError(
        err instanceof Error ? err.message : t('admin.appointments.rescheduleModal.generalError'),
      );
    } finally {
      setBusyId(null);
    }
  };

  const renderAppointmentRow = (apt: Appointment, isPast: boolean) => {
    const client = clientMap.get(apt.client_id);
    const conflictIfConfirmed =
      !isPast && apt.status !== 'Confirmed' && hasConflict(apt.appointment_date, apt.start_time, apt.id);

    return (
      <li key={apt.id} className={`p-5 ${isPast ? 'opacity-85' : ''}`}>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
                {client?.full_name ?? t('admin.appointments.fallbackClient')}
              </span>
              <span className="inline-flex items-center gap-1.5 tabular-nums text-xs text-[#56615C] tabular-nums dark:text-[#D5DDD5]">
                <Calendar className="h-3.5 w-3.5 text-[#173D35] dark:text-[#D9B66F]" />
                {formatDate(apt.appointment_date)}
              </span>
              <span className="inline-flex items-center gap-1 tabular-nums text-xs text-[#56615C] tabular-nums dark:text-[#D5DDD5]">
                <Clock className="h-3.5 w-3.5 text-[#85918B]" />
                {apt.start_time} {t('admin.appointments.durationMin', { duration: apt.duration_minutes })}
              </span>
              <StatusLabel status={isPast ? (apt.status === 'Cancelled' ? 'Cancelled' : 'Past') : apt.status} />
            </div>
            <p className="mt-1.5 text-sm text-[#1E2421] dark:text-[#E5ECE6]">{apt.reason}</p>
            {apt.admin_notes && (
              <p className="mt-1 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                {t('admin.appointments.notePrefix', { note: apt.admin_notes })}
              </p>
            )}
            {conflictIfConfirmed && (
              <p className="mt-1.5 inline-flex items-center gap-1 text-xs text-[#9C6F1E] dark:text-[#D9B66F]">
                <AlertCircle className="h-3.5 w-3.5" />
                {t('admin.appointments.conflictWarning')}
              </p>
            )}
          </div>

          {!isPast && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {apt.status !== 'Confirmed' && apt.status !== 'Cancelled' && (
                <button
                  type="button"
                  disabled={conflictIfConfirmed || busyId === apt.id}
                  onClick={async () => {
                    setBusyId(apt.id);
                    try {
                      await onConfirmAppointment(apt);
                    } finally {
                      setBusyId(null);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#173D35] px-3.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#1F5146] disabled:opacity-40 dark:bg-[#D9B66F] dark:text-[#122621] dark:hover:bg-[#E4C687] whitespace-nowrap"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {t('admin.appointments.confirmBtn')}
                </button>
              )}
              {apt.status !== 'Cancelled' && (
                <>
                  <button
                    type="button"
                    disabled={busyId === apt.id}
                    onClick={() => openReschedule(apt)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#D8D3C6] px-3 py-1.5 text-xs font-medium text-[#1E2421] transition-colors hover:bg-[#F7F5EF] dark:border-[#2B473F] dark:text-[#F4F2EC] dark:hover:bg-[#192F2A] whitespace-nowrap"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {t('admin.appointments.rescheduleBtn')}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === apt.id}
                    onClick={() => setCancelTarget(apt)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#F0C8BE] px-3 py-1.5 text-xs font-medium text-[#B84C35] transition-colors hover:bg-[#FDF3F0] dark:border-[#6B3327] dark:text-[#F4A28C] dark:hover:bg-[#2F1814] whitespace-nowrap"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    {t('admin.appointments.cancelBtn')}
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </li>
    );
  };

  const totalVisible = visibleUpcoming.length + visiblePast.length;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-end">
        <PageActionsSlot />
      </div>
      <PageHeader
        title={t('admin.appointments.title')}
        actions={
          <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[#E5E1D8] bg-white p-1 dark:border-[#223A34] dark:bg-[#132420]">
            {(
              [
                { id: 'all', label: t('admin.appointments.filterAll', { count: appointments.length }) },
                { id: 'Pending', label: t('admin.appointments.filterPending', { count: pendingCount }) },
                { id: 'Confirmed', label: t('admin.appointments.filterConfirmed', { count: confirmedCount }) },
                { id: 'Rescheduled', label: t('admin.appointments.filterRescheduled') },
                { id: 'Cancelled', label: t('admin.appointments.filterCancelled') },
                { id: 'Past', label: t('admin.appointments.filterPast', { count: pastAll.length }) },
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

      {totalVisible === 0 ? (
        <div className="rounded-2xl border border-[#E5E1D8] bg-white p-6 shadow-[0_1px_2px_rgba(23,61,53,0.04)] dark:border-[#223A34] dark:bg-[#132420]">
          <EmptyState
            pennyMood="happy"
            title={
              appointments.length === 0
                ? t('admin.appointments.emptyAllTitle')
                : t('admin.appointments.emptyFilterTitle', { status: statusFilter.toLowerCase() })
            }
            description={
              appointments.length === 0
                ? t('admin.appointments.emptyAllDesc')
                : t('admin.appointments.emptyFilterDesc')
            }
            actionLabel={appointments.length > 0 && statusFilter !== 'all' ? t('admin.appointments.showAllAction') : undefined}
            onAction={appointments.length > 0 && statusFilter !== 'all' ? () => setStatusFilter('all') : undefined}
          />
        </div>
      ) : (
        <div className="space-y-6">
          {visibleUpcoming.length > 0 && (
            <div className="rounded-2xl border border-[#E5E1D8] bg-white shadow-[0_1px_2px_rgba(23,61,53,0.04)] dark:border-[#223A34] dark:bg-[#132420]">
              <div className="border-b border-[#EFECE4] px-5 py-3.5 dark:border-[#1E332D]">
                <h2 className="font-display text-sm font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                  {t('admin.appointments.upcomingTitle', { count: visibleUpcoming.length })}
                </h2>
              </div>
              <ul className="divide-y divide-[#EFECE4] dark:divide-[#1E332D]">
                {visibleUpcoming.map((apt) => renderAppointmentRow(apt, false))}
              </ul>
            </div>
          )}

          {visiblePast.length > 0 && (
            <div className="rounded-2xl border border-[#E5E1D8] bg-white shadow-[0_1px_2px_rgba(23,61,53,0.04)] dark:border-[#223A34] dark:bg-[#132420]">
              <div className="border-b border-[#EFECE4] px-5 py-3.5 dark:border-[#1E332D]">
                <h2 className="font-display text-sm font-semibold text-[#56615C] dark:text-[#A5B9A5]">
                  {t('admin.appointments.pastTitle', { count: visiblePast.length })}
                </h2>
              </div>
              <ul className="divide-y divide-[#EFECE4] dark:divide-[#1E332D]">
                {visiblePast.map((apt) => renderAppointmentRow(apt, true))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Reschedule Modal */}
      {rescheduleTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0A1613]/60 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E5E1D8] bg-white p-6 shadow-2xl dark:border-[#223A34] dark:bg-[#132420]">
            <div className="flex items-center justify-between border-b border-[#E5E1D8] pb-4 dark:border-[#223A34]">
              <h3 className="font-display text-base font-semibold text-[#1E2421] dark:text-[#F4F2EC]">
                {t('admin.appointments.rescheduleModal.title')}
              </h3>
              <button
                type="button"
                onClick={() => setRescheduleTarget(null)}
                aria-label={t('admin.appointments.rescheduleModal.closeAria')}
                className="rounded-lg p-1 text-[#56615C] hover:bg-[#F7F5EF] dark:text-[#A5B9A5] dark:hover:bg-[#192F2A]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {rescheduleError && (
              <div className="mt-4 rounded-xl border border-[#F0C8BE] bg-[#FDF3F0] p-3 text-xs text-[#9C3B26] dark:border-[#6B3327] dark:bg-[#2F1814] dark:text-[#F4A28C]">
                {rescheduleError}
              </div>
            )}

            <form onSubmit={handleRescheduleSubmit} className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#1E2421] dark:text-[#D5DDD5]">
                  {t('admin.appointments.rescheduleModal.newDate')}
                </label>
                <input
                  type="date"
                  required
                  min={todayIso}
                  value={newDate}
                  onChange={(e) => {
                    const nextDate = e.target.value;
                    setNewDate(nextDate);
                    const now = new Date();
                    const firstOpen =
                      APPOINTMENT_TIME_SLOTS.find(
                        (slot) =>
                          !hasConflict(nextDate, slot, rescheduleTarget.id) &&
                          !isAppointmentPast({ appointment_date: nextDate, start_time: slot }, now),
                      ) ?? '';
                    setNewTime(firstOpen);
                  }}
                  className="mt-1 w-full rounded-xl border border-[#D8D3C6] bg-[#FAF8F4] px-3 py-2 tabular-nums text-sm text-[#1E2421] outline-none focus:border-[#173D35] focus:bg-white dark:border-[#2B473F] dark:bg-[#0D1916] dark:text-[#F4F2EC]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#1E2421] dark:text-[#D5DDD5]">
                  {t('admin.appointments.rescheduleModal.newTime')}
                </label>
                <select
                  value={newTime}
                  onChange={(e) => setNewTime(e.target.value)}
                  disabled={!firstAvailableRescheduleSlot}
                  className="mt-1 w-full rounded-xl border border-[#D8D3C6] bg-[#FAF8F4] px-3 py-2 tabular-nums text-sm text-[#1E2421] outline-none focus:border-[#173D35] focus:bg-white disabled:opacity-60 dark:border-[#2B473F] dark:bg-[#0D1916] dark:text-[#F4F2EC]"
                >
                  {!firstAvailableRescheduleSlot && (
                    <option value="" disabled>
                      {t('admin.appointments.rescheduleModal.noSlotsOption')}
                    </option>
                  )}
                  {APPOINTMENT_TIME_SLOTS.map((slot) => {
                    const taken = hasConflict(newDate, slot, rescheduleTarget.id);
                    const passed =
                      !taken && isAppointmentPast({ appointment_date: newDate, start_time: slot });
                    return (
                      <option key={slot} value={slot} disabled={taken || passed}>
                        {slot}
                        {taken ? t('admin.appointments.rescheduleModal.bookedSuffix') : passed ? t('admin.appointments.rescheduleModal.passedSuffix') : ''}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#1E2421] dark:text-[#D5DDD5]">
                  {t('admin.appointments.rescheduleModal.noteLabel')}
                </label>
                <input
                  type="text"
                  value={adminNote}
                  onChange={(e) => setAdminNote(e.target.value)}
                  placeholder={t('admin.appointments.rescheduleModal.notePlaceholder')}
                  className="mt-1 w-full rounded-xl border border-[#D8D3C6] bg-[#FAF8F4] px-3 py-2 text-sm text-[#1E2421] outline-none focus:border-[#173D35] focus:bg-white dark:border-[#2B473F] dark:bg-[#0D1916] dark:text-[#F4F2EC]"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setRescheduleTarget(null)}
                  className="rounded-xl border border-[#D8D3C6] px-4 py-2 text-xs font-medium text-[#1E2421] hover:bg-[#F7F5EF] dark:border-[#2B473F] dark:text-[#F4F2EC] dark:hover:bg-[#192F2A]"
                >
                  {t('admin.appointments.rescheduleModal.cancelBtn')}
                </button>
                <button
                  type="submit"
                  disabled={!firstAvailableRescheduleSlot}
                  className="rounded-xl bg-[#173D35] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1F5146] disabled:opacity-50 dark:bg-[#D9B66F] dark:text-[#122621] dark:hover:bg-[#E4C687]"
                >
                  {t('admin.appointments.rescheduleModal.saveBtn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title={t('admin.appointments.cancelDialog.title')}
        description={
          cancelTarget
            ? t('admin.appointments.cancelDialog.description', {
                date: formatDate(cancelTarget.appointment_date),
                time: cancelTarget.start_time,
              })
            : ''
        }
        confirmLabel={t('admin.appointments.cancelDialog.confirmLabel')}
        destructive
        onCancel={() => setCancelTarget(null)}
        onConfirm={async () => {
          if (!cancelTarget) return;
          const target = cancelTarget;
          setCancelTarget(null);
          await onCancelAppointment(target);
        }}
      />
    </div>
  );
}
