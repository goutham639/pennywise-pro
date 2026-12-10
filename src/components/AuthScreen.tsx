import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Eye,
  EyeOff,
  Info,
  Loader2,
  Moon,
  Sun,
  User,
  UserCog,
} from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { normalizeFullName } from '../utils/finance';
import { PennyMascot } from './shared/PennyMascot';
import { BrandMark } from './shared/UiPrimitives';

import i18n from '../i18n';

interface AuthScreenProps {
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onEnterDemo: (role: 'client' | 'admin') => void;
}

type AuthView = 'login' | 'register' | 'reset';
type RegistrationAccountType = 'client' | 'admin';

interface PasswordRequirement {
  id: string;
  label: string;
  shortLabel: string;
  met: boolean;
}

export function mapAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('already registered')) {
    return i18n.t('account.auth.errors.alreadyRegistered');
  }
  if (lower.includes('rate limit') || lower.includes('too many')) {
    return i18n.t('account.auth.errors.rateLimited');
  }
  if (lower.includes('password should be at least') || lower.includes('weak password')) {
    return i18n.t('account.auth.errors.weakPassword');
  }
  if (lower.includes('should be different')) {
    return i18n.t('account.auth.errors.samePassword');
  }
  if ((lower.includes('expired') || lower.includes('invalid')) && (lower.includes('token') || lower.includes('link'))) {
    return i18n.t('account.auth.errors.linkExpired');
  }
  if (lower.includes('invalid login credentials')) {
    return i18n.t('account.auth.errors.invalidCredentials');
  }
  if (lower.includes('email not confirmed')) {
    return i18n.t('account.auth.errors.emailNotConfirmed');
  }
  return i18n.t('account.auth.errors.genericFailed');
}

function evaluatePasswordRequirements(value: string, t: TFunction): PasswordRequirement[] {
  return [
    {
      id: 'length',
      label: t('account.auth.reqLength'),
      shortLabel: t('account.auth.reqLengthShort'),
      met: value.length >= 12,
    },
    {
      id: 'uppercase',
      label: t('account.auth.reqUppercase'),
      shortLabel: t('account.auth.reqUppercaseShort'),
      met: /[A-Z]/.test(value),
    },
    {
      id: 'lowercase',
      label: t('account.auth.reqLowercase'),
      shortLabel: t('account.auth.reqLowercaseShort'),
      met: /[a-z]/.test(value),
    },
    {
      id: 'number',
      label: t('account.auth.reqNumber'),
      shortLabel: t('account.auth.reqNumberShort'),
      met: /[0-9]/.test(value),
    },
    {
      id: 'special',
      label: t('account.auth.reqSpecial'),
      shortLabel: t('account.auth.reqSpecialShort'),
      met: /[^A-Za-z0-9\s]/.test(value),
    },
  ];
}

export function AuthScreen({
  darkMode,
  onToggleDarkMode,
  onEnterDemo,
}: AuthScreenProps) {
  const { t } = useTranslation();
  const currentLang = i18n.language ? (i18n.language.startsWith('fr') ? 'fr' : 'en') : 'en';

  const handleLanguageChange = (lng: 'en' | 'fr') => {
    i18n.changeLanguage(lng);
    localStorage.setItem('pennywise-pro-lng', lng);
  };

  const [view, setView] = useState<AuthView>('login');
  const [accountType, setAccountType] = useState<RegistrationAccountType>('client');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showPasswordInfo, setShowPasswordInfo] = useState(false);
  const [passwordValidationError, setPasswordValidationError] = useState<string | null>(null);
  const [demoMenuOpen, setDemoMenuOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const passwordChecks = useMemo(() => evaluatePasswordRequirements(password, t), [password, t]);

  const switchView = (next: AuthView) => {
    setView(next);
    setAccountType('client');
    setShowPasswordInfo(false);
    setPasswordValidationError(null);
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const handleSelectAccountType = (nextType: RegistrationAccountType) => {
    setAccountType(nextType);
    setErrorMsg(null);
    setSuccessMsg(null);
    setPasswordValidationError(null);
    if (nextType === 'admin') {
      setShowPasswordInfo(false);
    }
  };

  const handlePasswordChange = (nextValue: string) => {
    setPassword(nextValue);
    if (passwordValidationError) {
      const nextChecks = evaluatePasswordRequirements(nextValue, t);
      if (nextChecks.every((rule) => rule.met)) {
        setPasswordValidationError(null);
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    setPasswordValidationError(null);

    if (view === 'register' && accountType !== 'client') {
      setErrorMsg(t('account.auth.errors.adminInviteOnly'));
      return;
    }

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMsg(t('account.auth.errors.validEmail'));
      return;
    }

    if (view === 'register' && fullName.trim().length < 2) {
      setErrorMsg(t('account.auth.errors.fullNameRequired'));
      return;
    }

    if (view === 'login' && password.length === 0) {
      setErrorMsg(t('account.auth.errors.passwordRequired'));
      return;
    }

    if (view === 'register') {
      const missing = passwordChecks.filter((rule) => !rule.met);
      if (missing.length > 0) {
        const missingList = missing.map((rule) => rule.shortLabel).join(', ');
        const validationText = t('account.auth.passwordMustInclude', { missing: missingList });
        setPasswordValidationError(validationText);
        setShowPasswordInfo(true);
        setErrorMsg(t('account.auth.passwordTooWeak'));
        return;
      }
    }

    if (!isSupabaseConfigured || !supabase) {
      setErrorMsg(t('account.auth.errors.previewUnavailable'));
      return;
    }

    setLoading(true);
    try {
      if (view === 'login') {
        const { error } = await supabase.auth.signInWithPassword({
          email: trimmedEmail,
          password,
        });
        if (error) {
          setErrorMsg(mapAuthError(error.message));
        }
      } else if (view === 'register') {
        const { error } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            data: {
              full_name: normalizeFullName(fullName),
            },
          },
        });
        if (error) {
          setErrorMsg(mapAuthError(error.message));
        } else {
          setSuccessMsg(t('account.auth.success.accountCreated'));
          setView('login');
          setPassword('');
          setShowPasswordInfo(false);
          setPasswordValidationError(null);
        }
      } else if (view === 'reset') {
        const { error } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
          redirectTo: window.location.origin,
        });
        if (error) {
          setErrorMsg(mapAuthError(error.message));
        } else {
          setSuccessMsg(t('account.auth.success.resetSent'));
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? mapAuthError(err.message) : t('account.auth.errors.genericFailed'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen flex flex-col items-center justify-center bg-[#F7F5EF] px-4 py-12 text-[#1E2421] dark:bg-[#0D1916] dark:text-[#F4F2EC]">
      {/* Top Right Toggles: EN | FR + Theme */}
      <div className="absolute top-6 right-6 flex items-center gap-3">
        <div className="inline-flex items-center rounded-xl border border-[#E5E1D8] bg-white p-0.5 text-xs font-semibold shadow-xs dark:border-[#223A34] dark:bg-[#132420]">
          <button
            type="button"
            onClick={() => handleLanguageChange('en')}
            aria-label={t('shell.header.switchToEnglish')}
            aria-pressed={currentLang === 'en'}
            className={`rounded-lg px-2.5 py-1 transition-colors ${
              currentLang === 'en'
                ? 'font-bold text-[#173D35] dark:text-white'
                : 'font-medium text-[#56615C] hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:text-[#F4F2EC]'
            }`}
          >
            EN
          </button>
          <span className="px-0.5 text-[#C2BCB0] dark:text-[#2A463F]">|</span>
          <button
            type="button"
            onClick={() => handleLanguageChange('fr')}
            aria-label={t('shell.header.switchToFrench')}
            aria-pressed={currentLang === 'fr'}
            className={`rounded-lg px-2.5 py-1 transition-colors ${
              currentLang === 'fr'
                ? 'font-bold text-[#173D35] dark:text-white'
                : 'font-medium text-[#56615C] hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:text-[#F4F2EC]'
            }`}
          >
            FR
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleDarkMode}
          aria-label={t('account.auth.toggleTheme')}
          className="rounded-xl border border-[#E5E1D8] bg-white p-2.5 text-[#56615C] transition-colors hover:bg-[#EFECE3] hover:text-[#1E2421] dark:border-[#223A34] dark:bg-[#132420] dark:text-[#A5B9A5] dark:hover:bg-[#1B332D]"
        >
          {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>
      </div>

      <div className="w-full max-w-[400px] mx-auto space-y-6">
        {/* 1. Logo + PennyWise Pro (no tagline) */}
        <div className="flex items-center justify-center gap-2.5">
          <BrandMark className="h-8 w-8" />
          <span className="font-display text-lg font-bold tracking-tight text-[#173D35] dark:text-[#F4F2EC]">
            PennyWise Pro
          </span>
        </div>

        {/* 2. Penny mascot (~72px) with small speech bubble beside it */}
        <div className="flex items-center gap-3.5 rounded-2xl bg-white/60 p-3.5 border border-[#E5E1D8] dark:bg-[#132420]/60 dark:border-[#223A34]">
          <PennyMascot
            mood={view === 'register' ? 'helpful' : 'happy'}
            className="h-[72px] w-[72px] rounded-2xl shrink-0"
          />
          <div className="relative flex-1 rounded-xl bg-white px-3.5 py-2.5 text-xs leading-relaxed text-[#46524D] shadow-xs border border-[#E5E1D8] dark:bg-[#192F29] dark:text-[#C5D2CB] dark:border-[#243C35]">
            <p>
              {view === 'login' && t('account.auth.speechBubble.login')}
              {view === 'register' && t('account.auth.speechBubble.register')}
              {view === 'reset' && t('account.auth.speechBubble.reset')}
            </p>
          </div>
        </div>

        {/* 3. Form directly on the page (white card, no border, 12px radius) */}
        <div className="rounded-[12px] bg-white p-6 sm:p-8 shadow-sm dark:bg-[#132420]">
          {view !== 'login' && (
            <button
              type="button"
              onClick={() => switchView('login')}
              className="mb-5 inline-flex items-center gap-1.5 text-xs font-medium text-[#56615C] transition-colors hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {t('account.auth.backToSignIn')}
            </button>
          )}

          <h2 className="font-display text-xl font-bold tracking-tight text-[#173D35] dark:text-[#F4F2EC]">
            {view === 'login' && t('account.auth.welcomeBack')}
            {view === 'register' && t('account.auth.createAccount')}
            {view === 'reset' && t('account.auth.forgotPassword')}
          </h2>

          {/* Account Type Selection (Register view only) */}
          {view === 'register' && (
            <div className="mt-5">
              <span
                id="account-type-label"
                className="block text-xs font-semibold uppercase tracking-wider text-[#56615C] dark:text-[#A5B9A5]"
              >
                {t('account.auth.accountType')}
              </span>
              <div
                role="radiogroup"
                aria-labelledby="account-type-label"
                className="mt-2 grid grid-cols-2 gap-2 rounded-xl border border-[#E5E1D8] bg-[#F7F5EF] p-1 dark:border-[#223A34] dark:bg-[#0E1C18]"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={accountType === 'client'}
                  onClick={() => handleSelectAccountType('client')}
                  className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                    accountType === 'client'
                      ? 'bg-[#173D35] text-white shadow-xs dark:bg-[#2A6B5C]'
                      : 'text-[#56615C] hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:text-white'
                  }`}
                >
                  <User className="h-3.5 w-3.5" />
                  <span>{t('account.auth.client')}</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={accountType === 'admin'}
                  onClick={() => handleSelectAccountType('admin')}
                  className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                    accountType === 'admin'
                      ? 'bg-[#173D35] text-white shadow-xs dark:bg-[#2A6B5C]'
                      : 'text-[#56615C] hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:text-white'
                  }`}
                >
                  <UserCog className="h-3.5 w-3.5" />
                  <span>{t('account.auth.administrator')}</span>
                </button>
              </div>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-xl border border-[#F0C7BF] bg-[#FDF3F0] px-3.5 py-3 text-xs text-[#98362B] dark:border-[#5C2D26] dark:bg-[#2A1714] dark:text-[#F4A28C]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div
              role="status"
              className="mt-5 flex items-start gap-2.5 rounded-xl border border-[#C5DEC9] bg-[#F1F8F2] px-3.5 py-3 text-xs text-[#1E5C46] dark:border-[#254E3E] dark:bg-[#132922] dark:text-[#8FD9B8]"
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {view === 'register' && accountType === 'admin' ? (
            <div className="mt-5 space-y-4">
              <div
                role="status"
                className="rounded-xl border border-[#E5DEC9] bg-[#FAF7EE] p-4 dark:border-[#394A3E] dark:bg-[#162721]"
              >
                <p className="text-xs font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                  {t('account.auth.adminInviteOnly')}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-[#56615C] dark:text-[#A5B9A5]">
                  {t('account.auth.adminInviteOnlyDesc')}
                </p>
              </div>

              <button
                type="button"
                onClick={() => switchView('login')}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#173D35] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#1F5146] dark:bg-[#2A6B5C] dark:hover:bg-[#34806E]"
              >
                <span>{t('account.auth.goToSignIn')}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
              {view === 'register' && (
                <div>
                  <label
                    htmlFor="auth-fullname"
                    className="block text-xs font-medium text-[#2E3833] dark:text-[#E2EAE6]"
                  >
                    {t('account.auth.fullName')}
                  </label>
                  <input
                    id="auth-fullname"
                    type="text"
                    autoComplete="name"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder={t('account.auth.fullNamePlaceholder')}
                    className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-xs text-[#1E2421] placeholder:text-[#8E9792] transition-colors focus:border-[#173D35] focus:outline-none focus:ring-2 focus:ring-[#173D35]/15 dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-[#F4F2EC] dark:focus:border-[#A5B9A5]"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-medium text-[#2E3833] dark:text-[#E2EAE6]"
                >
                  {t('account.auth.email')}
                </label>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={t('account.auth.emailPlaceholder')}
                  className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-xs text-[#1E2421] placeholder:text-[#8E9792] transition-colors focus:border-[#173D35] focus:outline-none focus:ring-2 focus:ring-[#173D35]/15 dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-[#F4F2EC] dark:focus:border-[#A5B9A5]"
                />
              </div>

              {view !== 'reset' && (
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <label
                        htmlFor="auth-password"
                        className="block text-xs font-medium text-[#2E3833] dark:text-[#E2EAE6]"
                      >
                        {t('account.auth.password')}
                      </label>
                      {view === 'register' && (
                        <button
                          type="button"
                          onClick={() => setShowPasswordInfo((prev) => !prev)}
                          aria-expanded={showPasswordInfo}
                          aria-controls="password-requirements-panel"
                          aria-label={t('account.auth.viewPasswordRequirements')}
                          title={t('account.auth.passwordRequirementsTitle')}
                          className="inline-flex items-center justify-center rounded-full p-0.5 text-[#7B8681] hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:text-white"
                        >
                          <Info className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    {view === 'login' && (
                      <button
                        type="button"
                        onClick={() => switchView('reset')}
                        className="text-xs font-medium text-[#173D35] transition-colors hover:underline dark:text-[#D9B66F]"
                      >
                        {t('account.auth.forgotPasswordLink')}
                      </button>
                    )}
                  </div>

                  <div className="relative mt-1">
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete={view === 'login' ? 'current-password' : 'new-password'}
                      required
                      minLength={view === 'register' ? 12 : undefined}
                      value={password}
                      onChange={(e) => handlePasswordChange(e.target.value)}
                      placeholder={
                        view === 'register'
                          ? t('account.auth.passwordPlaceholderRegister')
                          : t('account.auth.passwordPlaceholderLogin')
                      }
                      className="w-full rounded-xl border border-[#DDD8CE] bg-white py-2 pl-3 pr-9 text-xs text-[#1E2421] placeholder:text-[#8E9792] transition-colors focus:border-[#173D35] focus:outline-none focus:ring-2 focus:ring-[#173D35]/15 dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-[#F4F2EC]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? t('account.auth.hidePassword') : t('account.auth.showPassword')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1 text-[#7B8681] hover:text-[#173D35] dark:hover:text-white"
                    >
                      {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </button>
                  </div>

                  {view === 'register' && passwordValidationError && (
                    <p role="alert" className="mt-1.5 text-[11px] font-medium text-[#98362B] dark:text-[#F4A28C]">
                      {passwordValidationError}
                    </p>
                  )}

                  {view === 'register' &&
                    (showPasswordInfo || password.length > 0 || Boolean(passwordValidationError)) && (
                      <div
                        id="password-requirements-panel"
                        className="mt-2.5 rounded-xl border border-[#E5E1D8] bg-[#F7F5EF] p-3 dark:border-[#223A34] dark:bg-[#0E1C18]"
                      >
                        <p className="text-[11px] font-semibold text-[#173D35] dark:text-[#F4F2EC]">
                          {t('account.auth.passwordRequirementsTitle')}
                        </p>
                        <ul className="mt-1.5 space-y-1">
                          {passwordChecks.map((rule) => (
                            <li
                              key={rule.id}
                              className={`flex items-center gap-1.5 text-[11px] ${
                                rule.met
                                  ? 'font-medium text-[#1E5C46] dark:text-[#8FD9B8]'
                                  : 'text-[#56615C] dark:text-[#A5B9A5]'
                              }`}
                            >
                              {rule.met ? (
                                <Check className="h-3 w-3 shrink-0 text-[#1E5C46] dark:text-[#8FD9B8]" />
                              ) : (
                                <Circle className="h-2.5 w-2.5 shrink-0 opacity-60" />
                              )}
                              <span>{rule.label}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#173D35] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#1F5146] disabled:opacity-60 dark:bg-[#2A6B5C] dark:hover:bg-[#34806E]"
              >
                {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {view === 'login' && t('account.auth.signInBtn')}
                {view === 'register' && t('account.auth.createAccountBtn')}
                {view === 'reset' && t('account.auth.sendResetLinkBtn')}
              </button>
            </form>
          )}

          {/* Create Account / Sign In Link */}
          <div className="mt-5 text-center text-xs text-[#56615C] dark:text-[#A5B9A5]">
            {view === 'login' ? (
              <>
                {t('account.auth.newToPennyWise')}
                <button
                  type="button"
                  onClick={() => switchView('register')}
                  className="font-semibold text-[#173D35] hover:underline dark:text-[#D9B66F]"
                >
                  {t('account.auth.createAccount')}
                </button>
              </>
            ) : (
              <>
                {t('account.auth.alreadyHaveAccount')}
                <button
                  type="button"
                  onClick={() => switchView('login')}
                  className="font-semibold text-[#173D35] hover:underline dark:text-[#D9B66F]"
                >
                  {t('account.auth.signInBtn')}
                </button>
              </>
            )}
          </div>
        </div>

        {/* 4. Try a demo account */}
        <div className="text-center">
          <button
            type="button"
            onClick={() => setDemoMenuOpen((prev) => !prev)}
            aria-expanded={demoMenuOpen}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#56615C] transition-colors hover:text-[#173D35] dark:text-[#A5B9A5] dark:hover:text-white"
          >
            <span>{t('account.auth.tryDemo')}</span>
            {demoMenuOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>

          {demoMenuOpen && (
            <div className="mt-2.5 rounded-[12px] border border-[#E5E1D8] bg-white p-3.5 text-left shadow-xs dark:border-[#223A34] dark:bg-[#132420]">
              <p className="text-[11px] leading-relaxed text-[#56615C] dark:text-[#A5B9A5]">
                {t('account.auth.demoDesc')}
              </p>
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => onEnterDemo('client')}
                  className="flex items-center justify-between rounded-xl border border-[#E5E1D8] px-3 py-2 text-xs font-medium text-[#1E2421] transition-colors hover:bg-[#F7F5EF] dark:border-[#29443C] dark:text-[#F4F2EC] dark:hover:bg-[#1B332D]"
                >
                  <span>{t('account.auth.clientPortal')}</span>
                  <ArrowRight className="h-3 w-3 text-[#173D35] dark:text-[#D9B66F]" />
                </button>
                <button
                  type="button"
                  onClick={() => onEnterDemo('admin')}
                  className="flex items-center justify-between rounded-xl border border-[#E5E1D8] px-3 py-2 text-xs font-medium text-[#1E2421] transition-colors hover:bg-[#F7F5EF] dark:border-[#29443C] dark:text-[#F4F2EC] dark:hover:bg-[#1B332D]"
                >
                  <span>{t('account.auth.adminPortal')}</span>
                  <ArrowRight className="h-3 w-3 text-[#173D35] dark:text-[#D9B66F]" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default AuthScreen;
