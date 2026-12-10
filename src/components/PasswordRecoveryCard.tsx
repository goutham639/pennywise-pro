import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, ArrowLeft, Eye, EyeOff, Loader2 } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { BrandMark } from './shared/UiPrimitives';

interface PasswordRecoveryCardProps {
  variant: 'reset' | 'expired';
  onPasswordUpdated?: (userId?: string) => Promise<void> | void;
  onBackToLogin?: () => Promise<void> | void;
}

export function PasswordRecoveryCard({
  variant,
  onPasswordUpdated,
  onBackToLogin,
}: PasswordRecoveryCardProps) {
  const { i18n } = useTranslation();
  const isFr = (i18n.resolvedLanguage || i18n.language || 'en').toLowerCase().startsWith('fr');

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const copy = isFr
    ? {
        title: 'Définir un nouveau mot de passe',
        newPasswordLabel: 'Nouveau mot de passe',
        confirmPasswordLabel: 'Confirmer le mot de passe',
        saveButton: 'Enregistrer le mot de passe',
        minLengthError: 'Le mot de passe doit contenir au moins 8 caractères.',
        mismatchError: 'Les mots de passe ne correspondent pas.',
        expiredMessage: 'Ce lien a expiré. Demandez-en un nouveau.',
        backToLogin: 'Retour à la connexion',
        showPassword: 'Afficher le mot de passe',
        hidePassword: 'Masquer le mot de passe',
        unavailableError: 'Le service de réinitialisation du mot de passe est indisponible.',
        genericError: 'Impossible de mettre à jour le mot de passe. Veuillez réessayer.',
      }
    : {
        title: 'Set a new password',
        newPasswordLabel: 'New password',
        confirmPasswordLabel: 'Confirm password',
        saveButton: 'Save password',
        minLengthError: 'Password must be at least 8 characters.',
        mismatchError: 'Passwords do not match.',
        expiredMessage: 'This reset link has expired. Request a new one.',
        backToLogin: 'Back to login',
        showPassword: 'Show password',
        hidePassword: 'Hide password',
        unavailableError: 'Password reset service is currently unavailable.',
        genericError: 'Could not update your password. Please try again.',
      };

  const handleNewPasswordChange = (value: string) => {
    setNewPassword(value);
    setSubmitError(null);
    if (passwordError && value.length >= 8) {
      setPasswordError(null);
    }
    if (confirmError && confirmPassword === value) {
      setConfirmError(null);
    }
  };

  const handleConfirmPasswordChange = (value: string) => {
    setConfirmPassword(value);
    setSubmitError(null);
    if (confirmError && value === newPassword) {
      setConfirmError(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    let hasValidationError = false;

    if (newPassword.length < 8) {
      setPasswordError(copy.minLengthError);
      hasValidationError = true;
    } else {
      setPasswordError(null);
    }

    if (confirmPassword !== newPassword) {
      setConfirmError(copy.mismatchError);
      hasValidationError = true;
    } else {
      setConfirmError(null);
    }

    if (hasValidationError) {
      return;
    }

    if (!isSupabaseConfigured || !supabase) {
      setSubmitError(copy.unavailableError);
      return;
    }

    setSaving(true);
    try {
      const { data, error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) {
        setSubmitError(error.message || copy.genericError);
        return;
      }

      setNewPassword('');
      setConfirmPassword('');
      await onPasswordUpdated?.(data.user?.id);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : copy.genericError);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-[#F7F5EF] px-4 py-12 text-[#1E2421] dark:bg-[#0D1916] dark:text-[#F4F2EC]">
      <div className="w-full max-w-[400px] mx-auto space-y-6">
        <div className="flex items-center justify-center gap-2.5">
          <BrandMark className="h-8 w-8" />
          <span className="font-display text-lg font-bold tracking-tight text-[#173D35] dark:text-[#F4F2EC]">
            PennyWise Pro
          </span>
        </div>

        <div className="rounded-[12px] bg-white p-6 sm:p-8 shadow-sm dark:bg-[#132420]">
          {variant === 'expired' ? (
            <div className="space-y-5">
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-[#F0C7BF] bg-[#FDF3F0] px-3.5 py-3 text-xs leading-relaxed text-[#98362B] dark:border-[#5C2D26] dark:bg-[#2A1714] dark:text-[#F4A28C]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{copy.expiredMessage}</span>
              </div>

              <button
                type="button"
                onClick={() => {
                  void onBackToLogin?.();
                }}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#173D35] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#1F5146] dark:bg-[#2A6B5C] dark:hover:bg-[#34806E]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{copy.backToLogin}</span>
              </button>
            </div>
          ) : (
            <>
              <h1 className="font-display text-xl font-bold tracking-tight text-[#173D35] dark:text-[#F4F2EC]">
                {copy.title}
              </h1>

              {submitError && (
                <div
                  role="alert"
                  className="mt-5 flex items-start gap-2.5 rounded-xl border border-[#F0C7BF] bg-[#FDF3F0] px-3.5 py-3 text-xs text-[#98362B] dark:border-[#5C2D26] dark:bg-[#2A1714] dark:text-[#F4A28C]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{submitError}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
                <div>
                  <label
                    htmlFor="recovery-new-password"
                    className="block text-xs font-medium text-[#2E3833] dark:text-[#E2EAE6]"
                  >
                    {copy.newPasswordLabel}
                  </label>
                  <div className="relative mt-1">
                    <input
                      id="recovery-new-password"
                      type={showNewPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => handleNewPasswordChange(e.target.value)}
                      aria-invalid={Boolean(passwordError)}
                      aria-describedby={passwordError ? 'recovery-new-password-error' : undefined}
                      className="w-full rounded-xl border border-[#DDD8CE] bg-white py-2 pl-3 pr-9 text-xs text-[#1E2421] placeholder:text-[#8E9792] transition-colors focus:border-[#173D35] focus:outline-none focus:ring-2 focus:ring-[#173D35]/15 dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-[#F4F2EC] dark:focus:border-[#A5B9A5]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword((prev) => !prev)}
                      aria-label={showNewPassword ? copy.hidePassword : copy.showPassword}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-[#7B8681] hover:text-[#173D35] dark:hover:text-white"
                    >
                      {showNewPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                  {passwordError && (
                    <p
                      id="recovery-new-password-error"
                      role="alert"
                      className="mt-1.5 text-[11px] font-medium text-[#98362B] dark:text-[#F4A28C]"
                    >
                      {passwordError}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="recovery-confirm-password"
                    className="block text-xs font-medium text-[#2E3833] dark:text-[#E2EAE6]"
                  >
                    {copy.confirmPasswordLabel}
                  </label>
                  <div className="relative mt-1">
                    <input
                      id="recovery-confirm-password"
                      type={showConfirmPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => handleConfirmPasswordChange(e.target.value)}
                      aria-invalid={Boolean(confirmError)}
                      aria-describedby={confirmError ? 'recovery-confirm-password-error' : undefined}
                      className="w-full rounded-xl border border-[#DDD8CE] bg-white py-2 pl-3 pr-9 text-xs text-[#1E2421] placeholder:text-[#8E9792] transition-colors focus:border-[#173D35] focus:outline-none focus:ring-2 focus:ring-[#173D35]/15 dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-[#F4F2EC] dark:focus:border-[#A5B9A5]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword((prev) => !prev)}
                      aria-label={showConfirmPassword ? copy.hidePassword : copy.showPassword}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-[#7B8681] hover:text-[#173D35] dark:hover:text-white"
                    >
                      {showConfirmPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>
                  {confirmError && (
                    <p
                      id="recovery-confirm-password-error"
                      role="alert"
                      className="mt-1.5 text-[11px] font-medium text-[#98362B] dark:text-[#F4A28C]"
                    >
                      {confirmError}
                    </p>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#173D35] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#1F5146] disabled:opacity-60 dark:bg-[#2A6B5C] dark:hover:bg-[#34806E]"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  <span>{copy.saveButton}</span>
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
