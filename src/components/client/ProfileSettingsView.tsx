import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bell, Check, Mail, Save } from 'lucide-react';
import { CANADIAN_PROVINCES } from '../../data/craReferences';
import type {
  AppMode,
  CanadianProvince,
  PortalNotification,
  UserProfile,
} from '../../types';
import { formatShortDate, normalizeFullName } from '../../utils/finance';
import { localizeNotificationMessage, localizeNotificationTitle } from '../../utils/notificationText';
import { PennyNote } from '../shared/PennyMascot';
import { StatusLabel } from '../shared/UiPrimitives';

interface ProfileSettingsViewProps {
  mode: AppMode;
  profile: UserProfile;
  assignedAdmin: UserProfile | null;
  notifications: PortalNotification[];
  onUpdateProfile: (updates: {
    full_name: string;
    phone: string;
    province: CanadianProvince;
    preferred_tax_year: number;
  }) => Promise<void>;
  onMarkNotificationRead: (id: string) => Promise<void>;
  onTriggerPasswordReset: () => Promise<void>;
}

export function ProfileSettingsView({
  mode,
  profile,
  assignedAdmin,
  notifications,
  onUpdateProfile,
  onMarkNotificationRead,
  onTriggerPasswordReset,
}: ProfileSettingsViewProps) {
  const { t } = useTranslation();
  const [fullName, setFullName] = useState(profile.full_name);
  const [phone, setPhone] = useState(profile.phone ?? '');
  const [province, setProvince] = useState<CanadianProvince>(profile.province);
  const [taxYear, setTaxYear] = useState<number>(profile.preferred_tax_year);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setFullName(profile.full_name);
    setPhone(profile.phone ?? '');
    setProvince(profile.province);
    setTaxYear(profile.preferred_tax_year);
  }, [profile.id, profile.full_name, profile.phone, profile.province, profile.preferred_tax_year]);

  const unreadMissingDocs = notifications.filter(
    (n) => n.type === 'missing_document_request' && !n.is_read,
  ).length;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedName = normalizeFullName(fullName);
    setFullName(normalizedName);
    setSaving(true);
    try {
      await onUpdateProfile({
        full_name: normalizedName,
        phone: phone.trim(),
        province,
        preferred_tax_year: taxYear,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {profile.role === 'client' && unreadMissingDocs > 0 && (
        <PennyNote
          mood="concerned"
          tone="warm"
          title={
            unreadMissingDocs === 1
              ? t('account.profile.docRequestsAlert.one')
              : t('account.profile.docRequestsAlert.other', { count: unreadMissingDocs })
          }
          message={t('account.profile.docRequestsAlert.message')}
        />
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <form
          onSubmit={handleSave}
          className="rounded-3xl border border-[#E5E1D8] bg-white p-6 shadow-xs xl:col-span-6 dark:border-[#223A34] dark:bg-[#132420]"
        >
          <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
            {t('account.profile.personalDetails')}
          </h2>

          <div className="mt-5 space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                {t('account.profile.emailAddress')}
              </label>
              <input
                type="email"
                disabled
                value={profile.email}
                className="mt-1 w-full rounded-xl border border-[#EAE6DD] bg-[#FAF8F4] px-3 py-2 text-sm text-[#6B7671] dark:border-[#1E352F] dark:bg-[#0E1C18] dark:text-[#9AA9A2]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                {t('account.profile.fullName')}
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                  {t('account.profile.phone')}
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder={t('account.profile.phonePlaceholder')}
                  className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                  {t('account.profile.provinceTerritory')}
                </label>
                <select
                  value={province}
                  onChange={(e) => setProvince(e.target.value as CanadianProvince)}
                  className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-sm text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                >
                  {CANADIAN_PROVINCES.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.name} ({p.code})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                  {t('account.profile.preferredTaxYear')}
                </label>
                <select
                  value={taxYear}
                  onChange={(e) => setTaxYear(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 tabular-nums text-sm text-[#1E2421] focus:border-[#173D35] focus:outline-none dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-white"
                >
                  {[2026, 2025, 2024].map((yr) => (
                    <option key={yr} value={yr}>
                      {yr}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#3C4641] dark:text-[#C5D2CB]">
                  {t('account.profile.accountRole')}
                </label>
                <input
                  type="text"
                  disabled
                  value={
                    profile.role === 'superadmin'
                      ? t('account.profile.roles.superadmin')
                      : profile.role === 'admin'
                        ? t('account.profile.roles.admin')
                        : t('account.profile.roles.client')
                  }
                  className="mt-1 w-full rounded-xl border border-[#EAE6DD] bg-[#FAF8F4] px-3 py-2 text-sm text-[#6B7671] dark:border-[#1E352F] dark:bg-[#0E1C18] dark:text-[#9AA9A2]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EFECE3] pt-4 dark:border-[#1E352F]">
              <button
                type="button"
                onClick={onTriggerPasswordReset}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#56615C] hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:text-white"
              >
                <Mail className="h-3.5 w-3.5" />
                {mode === 'live'
                  ? t('account.profile.sendPasswordResetEmail')
                  : t('account.profile.passwordResetDemoNote')}
              </button>

              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 rounded-xl bg-[#173D35] px-4 py-2 text-xs font-medium text-white hover:bg-[#1F5146] disabled:opacity-60 dark:bg-[#2A6B5C] dark:hover:bg-[#34806E]"
              >
                <Save className="h-3.5 w-3.5" />
                {saving ? t('account.profile.saving') : t('account.profile.saveChanges')}
              </button>
            </div>
          </div>
        </form>

        <div className="space-y-6 xl:col-span-6">
          {profile.role === 'client' && (
            <div className="rounded-3xl border border-[#E5E1D8] bg-white p-6 shadow-xs dark:border-[#223A34] dark:bg-[#132420]">
              <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                {t('account.profile.assignedAdvisorTitle')}
              </h2>
              {assignedAdmin ? (
                <dl className="mt-4 space-y-2.5 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-[#56615C] dark:text-[#A5B9A5]">{t('account.profile.advisor')}</dt>
                    <dd className="font-medium text-[#1E2421] dark:text-[#F4F2EC]">{assignedAdmin.full_name}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#56615C] dark:text-[#A5B9A5]">{t('account.profile.advisorEmail')}</dt>
                    <dd className="tabular-nums text-xs text-[#3C4641] dark:text-[#C5D2CB]">{assignedAdmin.email}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-[#56615C] dark:text-[#A5B9A5]">{t('account.profile.advisorProvince')}</dt>
                    <dd className="text-[#3C4641] dark:text-[#C5D2CB]">{assignedAdmin.province}</dd>
                  </div>
                </dl>
              ) : (
                <p className="mt-2 text-sm text-[#56615C] dark:text-[#A5B9A5]">
                  {t('account.profile.noAdvisorLinked')}
                </p>
              )}
            </div>
          )}

          <div className="rounded-3xl border border-[#E5E1D8] bg-white shadow-xs dark:border-[#223A34] dark:bg-[#132420]">
            <div className="flex items-center justify-between border-b border-[#EFECE3] px-6 py-4 dark:border-[#1E352F]">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-[#173D35] dark:text-[#D9B66F]" />
                <h2 className="font-display text-base font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                  {t('account.profile.notificationsTitle', { count: notifications.length })}
                </h2>
              </div>
            </div>

            {notifications.length === 0 ? (
              <p className="p-6 text-sm text-[#56615C] dark:text-[#A5B9A5]">
                {t('account.profile.noNotifications')}
              </p>
            ) : (
              <ul className="divide-y divide-[#F2EFE8] dark:divide-[#1B312B]">
                {notifications.map((n) => (
                  <li
                    key={n.id}
                    className={`p-5 ${!n.is_read ? 'bg-[#FAF8F4] dark:bg-[#172C27]' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium text-[#1E2421] dark:text-[#F4F2EC]">{localizeNotificationTitle(n.title, t)}</p>
                        <p className="mt-1 text-xs leading-relaxed text-[#56615C] dark:text-[#B3C1BA]">{localizeNotificationMessage(n.message, t, n.title)}</p>
                        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-[#6B7671] dark:text-[#9AA9A2]">
                          <span>{formatShortDate(n.created_at)}</span>
                          {(profile.role !== 'client' || n.email_delivery_status !== 'not_configured') && (
                            <>
                              <span aria-hidden="true">·</span>
                              <StatusLabel status={n.email_delivery_status} />
                            </>
                          )}
                        </div>
                      </div>

                      {!n.is_read && (
                        <button
                          type="button"
                          onClick={() => onMarkNotificationRead(n.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#DDD8CE] bg-white px-2.5 py-1 text-xs font-medium text-[#173D35] hover:bg-[#EFECE3] dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-[#F4F2EC] dark:hover:bg-[#1B332D] whitespace-nowrap"
                        >
                          <Check className="h-3 w-3" />
                          {t('account.profile.markRead')}
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default ProfileSettingsView;
