import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Calendar, Clock, Plus, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { APPOINTMENT_TIME_SLOTS } from '../../data/craReferences';
import type { Appointment, UserProfile } from '../../types';
import { formatDate, getTodayIsoDate, isAppointmentPast } from '../../utils/finance';
import { PennyNote } from '../shared/PennyMascot';
import { ConfirmDialog, EmptyState, StatusLabel } from '../shared/UiPrimitives';

interface AppointmentsViewProps {
  appointments: Appointment[];
  allConfirmedAdminSlots: Array<{ admin_id: string; appointment_date: string; start_time: string }>;
  assignedAdmin: UserProfile | null;
  assignedAdminId?: string | null;
  hasAssignedAdmin?: boolean;
  onRequestAppointment: (payload: {
    admin_id: string;
    appointment_date: string;
    start_time: string;
    duration_minutes: number;
    reason: string;
  }) => Promise<void>;
  onCancelAppointment: (appointmentId: string) => Promise<void>;
}

export function AppointmentsView({
  appointments,
  allConfirmedAdminSlots,
  assignedAdmin,
  assignedAdminId,
  hasAssignedAdmin,
  onRequestAppointment,
  onCancelAppointment,
}: AppointmentsViewProps) {
  const { t } = useTranslation();
  const resolvedAdminId = assignedAdmin?.id ?? assignedAdminId ?? null;
  const isAssigned = hasAssignedAdmin ?? Boolean(resolvedAdminId);
  const todayIso = useMemo(() => getTodayIsoDate(), []);
  const [date, setDate] = useState(todayIso);
  const [duration, setDuration] = useState<number>(30);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Appointment | null>(null);

  const bookedTimesForDate = useMemo(() => {
    const taken = new Set<string>();
    if (!resolvedAdminId || !date) return taken;

    for (const s of allConfirmedAdminSlots) {
      if (s.admin_id === resolvedAdminId && s.appointment_date === date) {
        taken.add(s.start_time.slice(0, 5));
      }
    }
    for (const apt of appointments) {
      if (
        apt.status !== 'Cancelled' &&
        apt.admin_id === resolvedAdminId &&
        apt.appointment_date === date
      ) {
        taken.add(apt.start_time.slice(0, 5));
      }
    }
    return taken;
  }, [allConfirmedAdminSlots, appointments, resolvedAdminId, date]);

  const pastTimesForDate = useMemo(() => {
    const past = new Set<string>();
    if (!date) return past;
    const now = new Date();
    for (const slot of APPOINTMENT_TIME_SLOTS) {
      if (isAppointmentPast({ appointment_date: date, start_time: slot }, now)) {
        past.add(slot);
      }
    }
    return past;
  }, [date]);

  const firstAvailableSlot = useMemo(
    () =>
      APPOINTMENT_TIME_SLOTS.find(
        (slot) => !bookedTimesForDate.has(slot) && !pastTimesForDate.has(slot),
      ) ?? '',
    [bookedTimesForDate, pastTimesForDate],
  );

  const [startTime, setStartTime] = useState<string>(() => firstAvailableSlot);
  const lastDateRef = React.useRef(date);

  useEffect(() => {
    const dateChanged = lastDateRef.current !== date;
    lastDateRef.current = date;
    if (
      dateChanged ||
      !startTime ||
      bookedTimesForDate.has(startTime) ||
      pastTimesForDate.has(startTime)
    ) {
      setStartTime(firstAvailableSlot);
    }
  }, [date, startTime, bookedTimesForDate, pastTimesForDate, firstAvailableSlot]);

  const { upcomingAppointments, pastAppointments } = useMemo(() => {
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

    return { upcomingAppointments: upcoming, pastAppointments: past };
  }, [appointments]);

  const nextConfirmed = useMemo(
    () => upcomingAppointments.find((a) => a.status === 'Confirmed'),
    [upcomingAppointments],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!isAssigned || !resolvedAdminId) {
      setErrorMsg(t('taxTeamPage.assigningAdvisor'));
      return;
    }
    if (!date) {
      setErrorMsg(t('taxTeamPage.appointmentsView.errors.dateRequired'));
      return;
    }
    if (!startTime) {
      setErrorMsg(t('taxTeamPage.appointmentsView.errors.noSlotsAvailable'));
      return;
    }
    if (bookedTimesForDate.has(startTime)) {
      setErrorMsg(t('taxTeamPage.appointmentsView.errors.slotBooked'));
      return;
    }
    if (pastTimesForDate.has(startTime)) {
      setErrorMsg(t('taxTeamPage.appointmentsView.errors.slotPassed'));
      return;
    }
    if (reason.trim().length < 5) {
      setErrorMsg(t('taxTeamPage.appointmentsView.errors.reasonTooShort'));
      return;
    }

    setSubmitting(true);
    try {
      await onRequestAppointment({
        admin_id: resolvedAdminId,
        appointment_date: date,
        start_time: startTime,
        duration_minutes: duration,
        reason: reason.trim(),
      });
      setReason('');
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : t('taxTeamPage.appointmentsView.errors.submitFailed'),
      );
    } finally {
      setSubmitting(false);
    }
  };

  const hasCustomAdminName =
    Boolean(assignedAdmin?.full_name) &&
    assignedAdmin!.full_name.trim().toLowerCase() !== 'admin';
  const advisorBannerName = hasCustomAdminName
    ? assignedAdmin!.full_name
    : t('taxTeamPage.advisor.fallbackName');
  const advisorDisplayName = hasCustomAdminName
    ? assignedAdmin!.full_name
    : t('taxTeamPage.advisor.role');

  return (
    <div className="space-y-6">
      {nextConfirmed && (
        <PennyNote
          mood="celebrating"
          tone="sage"
          title={t('taxTeamPage.appointmentsView.confirmedBannerTitle')}
          message={t('taxTeamPage.appointmentsView.confirmedBannerMessage', {
            advisor: advisorBannerName,
            date: formatDate(nextConfirmed.appointment_date),
            time: nextConfirmed.start_time,
          })}
        />
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <form
          onSubmit={handleSubmit}
          className="h-fit rounded-[24px] border border-[#E6E2D8]/85 bg-gradient-to-br from-white via-[#FDFCF9] to-[#F7F4EC]/75 p-6 shadow-[0_12px_32px_-12px_rgba(23,61,53,0.10),0_2px_10px_-2px_rgba(23,61,53,0.04)] xl:col-span-5 dark:border-[#223A34] dark:from-[#162924] dark:via-[#132420] dark:to-[#0F1E1A] dark:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.42),0_4px_12px_-4px_rgba(0,0,0,0.24)]"
        >
          <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
            {t('taxTeamPage.appointmentsView.formTitle')}
          </h2>
          {isAssigned ? (
            assignedAdmin && (
              <p className="mt-1 text-xs text-[#56615C] dark:text-[#A5B9A5]">
                {t('taxTeamPage.appointmentsView.assignedAdminLabel')}{' '}
                <span className="font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                  {advisorDisplayName}
                </span>
              </p>
            )
          ) : (
            <p className="mt-3 rounded-xl border border-[#E6D4B4] bg-[#FCF7EC] px-3.5 py-2.5 text-xs text-[#7D5A1A] dark:border-[#4E3E1F] dark:bg-[#231D11] dark:text-[#E7C684]">
              {t('taxTeamPage.appointmentsView.lockedNotice')}
            </p>
          )}

          {errorMsg && (
            <div className="mt-4 flex items-start gap-2 rounded-xl border border-[#F0C7BF] bg-[#FDF3F0] p-3 text-xs text-[#98362B] dark:border-[#5C2D26] dark:bg-[#2A1714] dark:text-[#F4A28C]">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="mt-4 space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                {t('taxTeamPage.appointmentsView.dateLabel')}
              </label>
              <input
                type="date"
                required
                min={todayIso}
                value={date}
                disabled={submitting || !isAssigned}
                onChange={(e) => setDate(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] focus:border-[#173D35] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                  {t('taxTeamPage.appointmentsView.timeSlotLabel')}
                </label>
                <select
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  disabled={submitting || !isAssigned || !firstAvailableSlot}
                  className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] focus:border-[#173D35] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                >
                  {!firstAvailableSlot && (
                    <option value="" disabled>
                      {t('taxTeamPage.appointmentsView.noSlotsOption')}
                    </option>
                  )}
                  {APPOINTMENT_TIME_SLOTS.map((slot) => {
                    const taken = bookedTimesForDate.has(slot);
                    const passed = !taken && pastTimesForDate.has(slot);
                    return (
                      <option key={slot} value={slot} disabled={taken || passed}>
                        {slot}
                        {taken
                          ? t('taxTeamPage.appointmentsView.slotBookedSuffix')
                          : passed
                            ? t('taxTeamPage.appointmentsView.slotPassedSuffix')
                            : ''}
                      </option>
                    );
                  })}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                  {t('taxTeamPage.appointmentsView.durationLabel')}
                </label>
                <select
                  value={duration}
                  disabled={submitting || !isAssigned}
                  onChange={(e) => setDuration(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] focus:border-[#173D35] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                >
                  <option value={15}>
                    {t('taxTeamPage.appointmentsView.durationOption', { minutes: 15 })}
                  </option>
                  <option value={30}>
                    {t('taxTeamPage.appointmentsView.durationOption', { minutes: 30 })}
                  </option>
                  <option value={45}>
                    {t('taxTeamPage.appointmentsView.durationOption', { minutes: 45 })}
                  </option>
                  <option value={60}>
                    {t('taxTeamPage.appointmentsView.durationOption', { minutes: 60 })}
                  </option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                {t('taxTeamPage.appointmentsView.reasonLabel')}
              </label>
              <textarea
                rows={3}
                required
                value={reason}
                disabled={submitting || !isAssigned}
                onChange={(e) => setReason(e.target.value)}
                placeholder={t('taxTeamPage.appointmentsView.reasonPlaceholder')}
                className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] placeholder:text-[#8E9792] focus:border-[#173D35] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || !isAssigned || !firstAvailableSlot}
              className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-b from-[#1D4B41] to-[#173D35] px-4 py-2.5 text-sm font-medium text-white shadow-[0_8px_20px_-8px_rgba(23,61,53,0.45)] transition-all duration-150 hover:-translate-y-0.5 hover:from-[#235A4E] hover:to-[#1C4A40] hover:shadow-[0_12px_24px_-8px_rgba(23,61,53,0.52)] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 dark:from-[#2E7564] dark:to-[#266254] dark:hover:from-[#368875] dark:hover:to-[#2D7362]"
            >
              <Plus className="h-4 w-4" />
              {submitting
                ? t('taxTeamPage.appointmentsView.submittingButton')
                : t('taxTeamPage.appointmentsView.submitButton')}
            </button>
          </div>
        </form>

        <div className="space-y-6 xl:col-span-7">
          {/* Upcoming Appointments */}
          <div className="overflow-hidden rounded-[24px] border border-[#E6E2D8]/85 bg-gradient-to-b from-white via-[#FDFCF9] to-[#F8F5ED]/75 shadow-[0_12px_32px_-12px_rgba(23,61,53,0.10),0_2px_10px_-2px_rgba(23,61,53,0.04)] dark:border-[#223A34] dark:from-[#162924] dark:via-[#132420] dark:to-[#0F1E1A] dark:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.42),0_4px_12px_-4px_rgba(0,0,0,0.24)]">
            <div className="border-b border-[#EFECE3] px-6 py-4 dark:border-[#1E352F]">
              <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                {t('taxTeamPage.appointmentsView.upcomingTitle', {
                  count: upcomingAppointments.length,
                })}
              </h2>
            </div>

            {upcomingAppointments.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  pennyMood="helpful"
                  title={t('taxTeamPage.appointmentsView.emptyUpcomingTitle')}
                  description={t('taxTeamPage.appointmentsView.emptyUpcomingDescription')}
                />
              </div>
            ) : (
              <ul className="divide-y divide-[#F2EFE8] dark:divide-[#1B312B]">
                {upcomingAppointments.map((apt) => (
                  <li key={apt.id} className="p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-3 text-sm font-medium text-[#1E2421] dark:text-[#F4F2EC]">
                          <span className="inline-flex items-center gap-1.5 tabular-nums tabular-nums">
                            <Calendar className="h-4 w-4 text-[#173D35] dark:text-[#D9B66F]" />
                            {formatDate(apt.appointment_date)}
                          </span>
                          <span className="inline-flex items-center gap-1.5 tabular-nums tabular-nums text-[#56615C] dark:text-[#A5B9A5]">
                            <Clock className="h-4 w-4 text-[#7FA18A]" />
                            {t('taxTeamPage.appointmentsView.durationShort', {
                              time: apt.start_time,
                              minutes: apt.duration_minutes,
                            })}
                          </span>
                        </div>
                        <p className="mt-2 text-sm text-[#3C4641] dark:text-[#C5D2CB]">{apt.reason}</p>
                        {apt.admin_notes && (
                          <p className="mt-2 text-xs text-[#6B7671] dark:text-[#9AA9A2]">
                            <strong className="font-medium text-[#3C4641] dark:text-[#E5ECE8]">
                              {t('taxTeamPage.appointmentsView.adminNoteLabel')}
                            </strong>{' '}
                            {apt.admin_notes}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-col items-end gap-2">
                        <StatusLabel
                          status={apt.status}
                          label={t(`taxTeamPage.appointmentStatus.${apt.status}`)}
                        />
                        {apt.status !== 'Cancelled' && (
                          <button
                            type="button"
                            onClick={() => setCancelTarget(apt)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#B5413B] hover:underline dark:text-[#F4A28C]"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            {t('taxTeamPage.appointmentsView.cancelAction')}
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Past Appointments */}
          {pastAppointments.length > 0 && (
            <div className="overflow-hidden rounded-[24px] border border-[#E6E2D8]/85 bg-gradient-to-b from-white via-[#FDFCF9] to-[#F8F5ED]/75 shadow-[0_12px_32px_-12px_rgba(23,61,53,0.10),0_2px_10px_-2px_rgba(23,61,53,0.04)] dark:border-[#223A34] dark:from-[#162924] dark:via-[#132420] dark:to-[#0F1E1A] dark:shadow-[0_14px_34px_-12px_rgba(0,0,0,0.42),0_4px_12px_-4px_rgba(0,0,0,0.24)]">
              <div className="border-b border-[#EFECE3] px-6 py-4 dark:border-[#1E352F]">
                <h2 className="font-display text-base font-semibold text-[#56615C] dark:text-[#A5B9A5]">
                  {t('taxTeamPage.appointmentsView.pastTitle', {
                    count: pastAppointments.length,
                  })}
                </h2>
              </div>

              <ul className="divide-y divide-[#F2EFE8] dark:divide-[#1B312B]">
                {pastAppointments.map((apt) => {
                  const pastStatus = apt.status === 'Cancelled' ? 'Cancelled' : 'Past';
                  return (
                    <li key={apt.id} className="p-5 opacity-85">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-3 text-sm font-medium text-[#56615C] dark:text-[#B9C7C0]">
                            <span className="inline-flex items-center gap-1.5 tabular-nums tabular-nums">
                              <Calendar className="h-4 w-4 text-[#7D8983] dark:text-[#84948E]" />
                              {formatDate(apt.appointment_date)}
                            </span>
                            <span className="inline-flex items-center gap-1.5 tabular-nums tabular-nums text-[#6B7671] dark:text-[#9AA9A2]">
                              <Clock className="h-4 w-4 text-[#8E9B95]" />
                              {t('taxTeamPage.appointmentsView.durationShort', {
                                time: apt.start_time,
                                minutes: apt.duration_minutes,
                              })}
                            </span>
                          </div>
                          <p className="mt-2 text-sm text-[#56615C] dark:text-[#A5B9A5]">{apt.reason}</p>
                          {apt.admin_notes && (
                            <p className="mt-2 text-xs text-[#6B7671] dark:text-[#9AA9A2]">
                              <strong className="font-medium text-[#56615C] dark:text-[#C5D2CB]">
                                {t('taxTeamPage.appointmentsView.adminNoteLabel')}
                              </strong>{' '}
                              {apt.admin_notes}
                            </p>
                          )}
                        </div>

                        <div className="flex flex-col items-end gap-2">
                          <StatusLabel
                            status={pastStatus}
                            label={t(`taxTeamPage.appointmentStatus.${pastStatus}`)}
                          />
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title={t('taxTeamPage.appointmentsView.cancelDialog.title')}
        description={
          cancelTarget
            ? t('taxTeamPage.appointmentsView.cancelDialog.description', {
                date: formatDate(cancelTarget.appointment_date),
                time: cancelTarget.start_time,
              })
            : ''
        }
        confirmLabel={t('taxTeamPage.appointmentsView.cancelDialog.confirmLabel')}
        cancelLabel={t('taxTeamPage.appointmentsView.cancelDialog.cancelLabel')}
        destructive
        onCancel={() => setCancelTarget(null)}
        onConfirm={async () => {
          if (!cancelTarget) return;
          const id = cancelTarget.id;
          setCancelTarget(null);
          await onCancelAppointment(id);
        }}
      />
    </div>
  );
}
