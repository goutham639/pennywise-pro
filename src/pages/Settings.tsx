import React from 'react';
import { ProfileSettingsView } from '../components/client/ProfileSettingsView';
import { PageHeader } from '../components/shared/PageHeader';
import { supabase } from '../lib/supabase';
import { normalizeFullName } from '../utils/finance';
import type {
  AppMode,
  CanadianProvince,
  PortalNotification,
  ToastItem,
  UserProfile,
} from '../types';

export interface SettingsPageProps {
  mode: AppMode;
  profile: UserProfile;
  assignedAdmin: UserProfile | null;
  notifications: PortalNotification[];
  setCurrentUser: React.Dispatch<React.SetStateAction<UserProfile | null>>;
  setProfiles: React.Dispatch<React.SetStateAction<UserProfile[]>>;
  onMarkNotificationRead: (id: string) => Promise<void>;
  pushToast: (type: ToastItem['type'], title: string, description?: string) => void;
}

export function Settings({
  mode,
  profile,
  assignedAdmin,
  notifications,
  setCurrentUser,
  setProfiles,
  onMarkNotificationRead,
  pushToast,
}: SettingsPageProps) {
  const handleUpdateProfile = async (updates: {
    full_name: string;
    phone: string;
    province: CanadianProvince;
    preferred_tax_year: number;
  }) => {
    const normalizedUpdates = {
      ...updates,
      full_name: normalizeFullName(updates.full_name),
      phone: updates.phone.trim(),
    };
    if (mode === 'live' && supabase) {
      const { error } = await supabase.from('profiles').update(normalizedUpdates).eq('id', profile.id);
      if (error) {
        pushToast('error', 'Profile update failed', error.message);
        return;
      }
    }
    const updatedUser: UserProfile = { ...profile, ...normalizedUpdates };
    setCurrentUser(updatedUser);
    setProfiles((prev) => prev.map((p) => (p.id === updatedUser.id ? updatedUser : p)));
    pushToast('success', 'Profile settings saved');
  };

  const handleTriggerPasswordReset = async () => {
    if (mode !== 'live' || !supabase) {
      pushToast('info', 'Demo Mode', 'Password resets are available when connected to Supabase Auth.');
      return;
    }
    const { error } = await supabase.auth.resetPasswordForEmail(profile.email, {
      redirectTo: window.location.origin,
    });
    if (error) pushToast('error', 'Password reset failed', error.message);
    else pushToast('success', 'Password reset email sent', `Check ${profile.email} for the reset link.`);
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Account Settings" />

      <ProfileSettingsView
        mode={mode}
        profile={profile}
        assignedAdmin={assignedAdmin}
        notifications={notifications}
        onUpdateProfile={handleUpdateProfile}
        onMarkNotificationRead={onMarkNotificationRead}
        onTriggerPasswordReset={handleTriggerPasswordReset}
      />
    </div>
  );
}

export default Settings;
