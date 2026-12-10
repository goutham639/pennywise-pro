import React, { useEffect, useState } from 'react';
import { Calendar, Mail, UserCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { AppointmentsView } from '../components/client/AppointmentsView';
import { ContactTaxTeamView } from '../components/client/ContactTaxTeamView';
import { PageHeader } from '../components/shared/PageHeader';
import { PageActionsSlot } from '../components/layout/TopBarContext';
import { DEMO_ADMIN_ID } from '../data/demoData';
import { supabase } from '../lib/supabase';
import {
  invokeInquiryNotificationEmail,
  invokeNotificationEmail,
  setLiveClientInquiryEmailStatus,
  submitLiveClientInquiry,
} from '../services/dataService';
import type {
  AppMode,
  Appointment,
  ClientInquiry,
  ToastItem,
  UserProfile,
} from '../types';
import { markInquiryRepliesRead } from '../utils/inquiryReadState';

export type TaxTeamTab = 'messages' | 'appointments';

export interface TaxTeamPageProps {
  mode: AppMode;
  currentUser: UserProfile;
  assignedAdmin: UserProfile | null;
  inquiries: ClientInquiry[];
  appointments: Appointment[];
  allConfirmedAdminSlots: Appointment[];
  initialTab?: TaxTeamTab;
  tabResetKey?: number;
  setClientInquiries: React.Dispatch<React.SetStateAction<ClientInquiry[]>>;
  setAppointments: React.Dispatch<React.SetStateAction<Appointment[]>>;
  pushToast: (type: ToastItem['type'], title: string, description?: string) => void;
}

export function TaxTeam({
  mode,
  currentUser,
  assignedAdmin,
  inquiries,
  appointments,
  allConfirmedAdminSlots,
  initialTab = 'messages',
  tabResetKey,
  setClientInquiries,
  setAppointments,
  pushToast,
}: TaxTeamPageProps) {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState<TaxTeamTab>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab, tabResetKey]);

  useEffect(() => {
    if (activeTab === 'messages') {
      markInquiryRepliesRead(currentUser.id, inquiries);
    }
  }, [activeTab, currentUser.id, inquiries]);

  const assignedAdminId =
    currentUser.assigned_admin_id !== undefined
      ? currentUser.assigned_admin_id
      : (assignedAdmin?.id ?? null);
  const hasAssignedAdmin = Boolean(assignedAdminId);

  const handleSubmitClientInquiry = async (params: { subject: string; message: string }) => {
    if (!hasAssignedAdmin) {
      throw new Error(t('taxTeamPage.assigningAdvisor'));
    }
    if (mode === 'live' && supabase) {
      const created = await submitLiveClientInquiry({
        subject: params.subject,
        message: params.message,
      });

      const emailRes = await invokeInquiryNotificationEmail({
        mode: 'live',
        eventType: 'client_inquiry',
        inquiryId: created.id,
      });

      await setLiveClientInquiryEmailStatus({
        inquiryId: created.id,
        status: emailRes.emailStatus,
      });

      const updatedInquiry: ClientInquiry = {
        ...created,
        email_delivery_status: emailRes.emailStatus,
      };
      setClientInquiries((prev) => [updatedInquiry, ...prev.filter((i) => i.id !== created.id)]);

      if (emailRes.delivered) {
        pushToast(
          'success',
          t('taxTeamPage.toasts.inquirySentTitle'),
          t('taxTeamPage.toasts.inquirySentEmailDesc'),
        );
      } else if (emailRes.emailStatus === 'not_configured') {
        pushToast(
          'success',
          t('taxTeamPage.toasts.inquirySentTitle'),
          t('taxTeamPage.toasts.inquirySentPortalDesc'),
        );
      } else {
        pushToast('warning', t('taxTeamPage.toasts.inquirySavedEmailWarning'), emailRes.message);
      }
      return;
    }

    const now = new Date().toISOString();
    const demoInquiry: ClientInquiry = {
      id: `inq-${Date.now()}`,
      client_id: currentUser.id,
      admin_id: assignedAdmin?.id ?? DEMO_ADMIN_ID,
      subject: params.subject,
      message: params.message,
      status: 'open',
      admin_reply: null,
      email_delivery_status: 'not_configured',
      created_at: now,
      updated_at: now,
      responded_at: null,
    };
    setClientInquiries((prev) => [demoInquiry, ...prev]);
    pushToast(
      'success',
      t('taxTeamPage.toasts.demoInquiryTitle'),
      t('taxTeamPage.toasts.demoInquiryDesc'),
    );
  };

  const handleRequestAppointment = async (payload: {
    admin_id: string;
    appointment_date: string;
    start_time: string;
    duration_minutes: number;
    reason: string;
  }) => {
    if (!hasAssignedAdmin) {
      throw new Error(t('taxTeamPage.assigningAdvisor'));
    }
    if (mode === 'live' && supabase) {
      const { data, error } = await supabase
        .from('appointments')
        .insert({
          client_id: currentUser.id,
          admin_id: payload.admin_id,
          appointment_date: payload.appointment_date,
          start_time: payload.start_time,
          duration_minutes: payload.duration_minutes,
          reason: payload.reason,
          status: 'Pending',
        })
        .select('id')
        .single();
      if (error || !data) {
        throw new Error(error?.message || t('taxTeamPage.toasts.appointmentRequestFailed'));
      }
      const newAptId = data.id as string;

      const { data: fullApt } = await supabase
        .from('appointments')
        .select('*')
        .eq('id', newAptId)
        .single();

      if (fullApt) {
        setAppointments((prev) => [
          ...prev,
          { ...(fullApt as Appointment), start_time: String(fullApt.start_time).slice(0, 5) },
        ]);
      }

      void invokeNotificationEmail({
        mode: 'live',
        clientId: currentUser.id,
        eventType: 'appointment_updated',
        appointmentId: newAptId,
      }).catch(() => {});

      pushToast('success', t('taxTeamPage.toasts.appointmentRequestedTitle'));
      return;
    }

    const newApt: Appointment = {
      id: `apt-${Date.now()}`,
      client_id: currentUser.id,
      admin_id: payload.admin_id,
      appointment_date: payload.appointment_date,
      start_time: payload.start_time,
      duration_minutes: payload.duration_minutes,
      reason: payload.reason,
      status: 'Pending',
      created_at: new Date().toISOString(),
    };
    setAppointments((prev) => [...prev, newApt]);
    pushToast('success', t('taxTeamPage.toasts.demoAppointmentRequestedTitle'));
  };

  const handleClientCancelAppointment = async (appointmentId: string) => {
    if (mode === 'live' && supabase) {
      const { error } = await supabase
        .from('appointments')
        .update({ status: 'Cancelled' })
        .eq('id', appointmentId);
      if (error) {
        pushToast('error', t('taxTeamPage.toasts.appointmentCancelFailedTitle'), error.message);
        return;
      }

      void invokeNotificationEmail({
        mode: 'live',
        clientId: currentUser.id,
        eventType: 'appointment_updated',
        appointmentId,
      }).catch(() => {});
    }
    setAppointments((prev) =>
      prev.map((a) => (a.id === appointmentId ? { ...a, status: 'Cancelled' } : a)),
    );
    pushToast('success', t('taxTeamPage.toasts.appointmentCancelledTitle'));
  };

  const advisorDisplayName =
    assignedAdmin?.full_name && assignedAdmin.full_name.trim().toLowerCase() !== 'admin'
      ? assignedAdmin.full_name
      : t('taxTeamPage.advisor.role');

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('taxTeamPage.title')}
        actions={
          hasAssignedAdmin ? (
            <div className="inline-flex items-center gap-2 rounded-2xl border border-[#9FCAB4]/85 bg-gradient-to-br from-[#E4F4EC] via-[#EFF9F4] to-white px-3.5 py-2 text-xs shadow-[0_6px_18px_-8px_rgba(23,61,53,0.16)] dark:border-[#2E5E4E] dark:from-[#16382E] dark:via-[#142D26] dark:to-[#11241F]">
              <UserCheck className="h-3.5 w-3.5 shrink-0 text-[#173D35] dark:text-[#96E6C6]" />
              {assignedAdmin ? (
                <>
                  <span className="font-semibold text-[#11332B] dark:text-[#F4F2EC]">
                    {advisorDisplayName}
                  </span>
                  <span className="text-[#1D4A3E]/80 dark:text-[#B9D9CB]">
                    · {t('taxTeamPage.advisor.online')}
                  </span>
                </>
              ) : (
                <>
                  <span className="font-semibold text-[#11332B] dark:text-[#F4F2EC]">
                    {t('taxTeamPage.advisor.role')}
                  </span>
                  <span className="text-[#1D4A3E]/80 dark:text-[#B9D9CB]">
                    · {t('taxTeamPage.advisor.offline')}
                  </span>
                </>
              )}
            </div>
          ) : (
            <div className="inline-flex items-center gap-2 rounded-2xl border border-[#DFC484] bg-gradient-to-br from-[#FBF2DA] via-[#FCF7E8] to-[#FEFBF3] px-3.5 py-2 text-xs text-[#6B5018] shadow-[0_6px_18px_-8px_rgba(154,113,36,0.16)] dark:border-[#5D4E29] dark:from-[#302815] dark:to-[#1D1A12] dark:text-[#E7C684]">
              <UserCheck className="h-3.5 w-3.5 shrink-0" />
              <span>{t('taxTeamPage.assigningAdvisor')}</span>
            </div>
          )
        }
      />

      {/* Two-Tab Switcher: Messages & Appointments */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label={t('taxTeamPage.sectionsLabel')}
          className="inline-flex items-center gap-1 rounded-2xl border border-[#E6E2D8]/90 bg-gradient-to-b from-white to-[#FAF8F3] p-1 shadow-[0_6px_20px_-8px_rgba(23,61,53,0.10)] dark:border-[#243E37] dark:from-[#162924] dark:to-[#12221E] dark:shadow-[0_6px_20px_-8px_rgba(0,0,0,0.4)]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'messages'}
            onClick={() => setActiveTab('messages')}
            className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-medium transition-all duration-150 whitespace-nowrap shrink-0 ${
              activeTab === 'messages'
                ? 'bg-gradient-to-b from-[#1D4B41] to-[#173D35] text-white shadow-[0_4px_12px_-4px_rgba(23,61,53,0.45)] dark:from-[#2F7867] dark:to-[#266254]'
                : 'text-[#56615C] hover:bg-[#F3EFE6]/70 hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:bg-[#1B332D] dark:hover:text-white'
            }`}
          >
            <Mail className="h-3.5 w-3.5" />
            {t('taxTeamPage.messages')}
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'appointments'}
            onClick={() => setActiveTab('appointments')}
            className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-medium transition-all duration-150 whitespace-nowrap shrink-0 ${
              activeTab === 'appointments'
                ? 'bg-gradient-to-b from-[#1D4B41] to-[#173D35] text-white shadow-[0_4px_12px_-4px_rgba(23,61,53,0.45)] dark:from-[#2F7867] dark:to-[#266254]'
                : 'text-[#56615C] hover:bg-[#F3EFE6]/70 hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:bg-[#1B332D] dark:hover:text-white'
            }`}
          >
            <Calendar className="h-3.5 w-3.5" />
            {t('taxTeamPage.appointments')}
          </button>
        </div>

        <PageActionsSlot />
      </div>

      {activeTab === 'messages' ? (
        <ContactTaxTeamView
          assignedAdmin={assignedAdmin}
          hasAssignedAdmin={hasAssignedAdmin}
          inquiries={inquiries}
          onSubmitInquiry={handleSubmitClientInquiry}
        />
      ) : (
        <AppointmentsView
          appointments={appointments}
          allConfirmedAdminSlots={allConfirmedAdminSlots}
          assignedAdmin={assignedAdmin}
          assignedAdminId={assignedAdminId}
          hasAssignedAdmin={hasAssignedAdmin}
          onRequestAppointment={handleRequestAppointment}
          onCancelAppointment={handleClientCancelAppointment}
        />
      )}
    </div>
  );
}

export default TaxTeam;
