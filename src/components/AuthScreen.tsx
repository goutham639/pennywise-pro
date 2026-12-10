import React, { useMemo, useState } from 'react';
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

function evaluatePasswordRequirements(value: string): PasswordRequirement[] {
  return [
    {
      id: 'length',
      label: 'Minimum 12 characters',
      shortLabel: 'at least 12 characters',
      met: value.length >= 12,
    },
    {
      id: 'uppercase',
      label: 'At least one uppercase letter (A–Z)',
      shortLabel: 'an uppercase letter',
      met: /[A-Z]/.test(value),
    },
    {
      id: 'lowercase',
      label: 'At least one lowercase letter (a–z)',
      shortLabel: 'a lowercase letter',
      met: /[a-z]/.test(value),
    },
    {
      id: 'number',
      label: 'At least one number (0–9)',
      shortLabel: 'a number',
      met: /[0-9]/.test(value),
    },
    {
      id: 'special',
      label: 'At least one special character (!@#$%…)',
      shortLabel: 'a special character',
      met: /[^A-Za-z0-9\s]/.test(value),
    },
  ];
}

export function AuthScreen({
  darkMode,
  onToggleDarkMode,
  onEnterDemo,
}: AuthScreenProps) {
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

  const passwordChecks = useMemo(() => evaluatePasswordRequirements(password), [password]);
  const allPasswordRulesMet = useMemo(
    () => passwordChecks.every((rule) => rule.met),
    [passwordChecks],
  );
  const metPasswordCount = useMemo(
    () => passwordChecks.filter((rule) => rule.met).length,
    [passwordChecks],
  );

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
      const nextChecks = evaluatePasswordRequirements(nextValue);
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
      setErrorMsg('Administrator access is invitation-only.');
      return;
    }

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }

    if (view === 'register' && fullName.trim().length < 2) {
      setErrorMsg('Please enter your full name.');
      return;
    }

    if (view === 'login' && password.length === 0) {
      setErrorMsg('Please enter your password.');
      return;
    }

    if (view === 'register') {
      const missing = passwordChecks.filter((rule) => !rule.met);
      if (missing.length > 0) {
        const missingList = missing.map((rule) => rule.shortLabel).join(', ');
        const validationText = `Password must include: ${missingList}.`;
        setPasswordValidationError(validationText);
        setShowPasswordInfo(true);
        setErrorMsg('Please choose a stronger password that meets all requirements before creating your account.');
        return;
      }
    }

    if (!isSupabaseConfigured || !supabase) {
      setErrorMsg(
        'Live account sign-in is currently unavailable in this preview environment. Please use Try a demo account below.',
      );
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
          if (error.message.toLowerCase().includes('invalid login credentials')) {
            setErrorMsg('Email or password is incorrect. Please check your credentials or reset your password.');
          } else if (error.message.toLowerCase().includes('email not confirmed')) {
            setErrorMsg('Please confirm your email address via the verification link before signing in.');
          } else {
            setErrorMsg(error.message);
          }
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
          setErrorMsg(error.message);
        } else {
          setSuccessMsg(
            'Account created. Check your email if verification is required, then sign in with your credentials.',
          );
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
          setErrorMsg(error.message);
        } else {
          setSuccessMsg('If an account exists for that email, a password reset link has been sent.');
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Authentication request failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen flex flex-col items-center justify-center bg-[#F7F5EF] px-4 py-12 text-[#1E2421] dark:bg-[#0D1916] dark:text-[#F4F2EC]">
      {/* Theme Toggle */}
      <div className="absolute top-6 right-6">
        <button
          type="button"
          onClick={onToggleDarkMode}
          aria-label="Toggle light and dark theme"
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
              {view === 'login' && "Hi! Sign in and I'll pick up where we left off."}
              {view === 'register' && "Let's set up your tax year."}
              {view === 'reset' && "No worries, let's reset your password."}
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
              Back to Sign In
            </button>
          )}

          <h2 className="font-display text-xl font-bold tracking-tight text-[#173D35] dark:text-[#F4F2EC]">
            {view === 'login' && 'Welcome back'}
            {view === 'register' && 'Create account'}
            {view === 'reset' && 'Forgot password'}
          </h2>

          {/* Account Type Selection (Register view only) */}
          {view === 'register' && (
            <div className="mt-5">
              <span
                id="account-type-label"
                className="block text-xs font-semibold uppercase tracking-wider text-[#56615C] dark:text-[#A5B9A5]"
              >
                Account Type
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
                  <span>Client</span>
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
                  <span>Administrator</span>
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
                  Administrator access is invitation-only.
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-[#56615C] dark:text-[#A5B9A5]">
                  Please sign in with your provisioned administrator credentials.
                </p>
              </div>

              <button
                type="button"
                onClick={() => switchView('login')}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#173D35] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#1F5146] dark:bg-[#2A6B5C] dark:hover:bg-[#34806E]"
              >
                <span>Go to Sign In</span>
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
                    Full Name
                  </label>
                  <input
                    id="auth-fullname"
                    type="text"
                    autoComplete="name"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Jordan Patel"
                    className="mt-1 w-full rounded-xl border border-[#DDD8CE] bg-white px-3 py-2 text-xs text-[#1E2421] placeholder:text-[#8E9792] transition-colors focus:border-[#173D35] focus:outline-none focus:ring-2 focus:ring-[#173D35]/15 dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-[#F4F2EC] dark:focus:border-[#A5B9A5]"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-medium text-[#2E3833] dark:text-[#E2EAE6]"
                >
                  Email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.ca"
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
                        Password
                      </label>
                      {view === 'register' && (
                        <button
                          type="button"
                          onClick={() => setShowPasswordInfo((prev) => !prev)}
                          aria-expanded={showPasswordInfo}
                          aria-controls="password-requirements-panel"
                          aria-label="View password requirements"
                          title="Password requirements"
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
                        Forgot password?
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
                      placeholder={view === 'register' ? '12+ characters' : 'Enter password'}
                      className="w-full rounded-xl border border-[#DDD8CE] bg-white py-2 pl-3 pr-9 text-xs text-[#1E2421] placeholder:text-[#8E9792] transition-colors focus:border-[#173D35] focus:outline-none focus:ring-2 focus:ring-[#173D35]/15 dark:border-[#29443C] dark:bg-[#0E1C18] dark:text-[#F4F2EC]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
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
                          Password requirements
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
                {view === 'login' && 'Sign in'}
                {view === 'register' && 'Create account'}
                {view === 'reset' && 'Send reset link'}
              </button>
            </form>
          )}

          {/* Create Account / Sign In Link */}
          <div className="mt-5 text-center text-xs text-[#56615C] dark:text-[#A5B9A5]">
            {view === 'login' ? (
              <>
                New to PennyWise Pro?{' '}
                <button
                  type="button"
                  onClick={() => switchView('register')}
                  className="font-semibold text-[#173D35] hover:underline dark:text-[#D9B66F]"
                >
                  Create account
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => switchView('login')}
                  className="font-semibold text-[#173D35] hover:underline dark:text-[#D9B66F]"
                >
                  Sign in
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
            <span>Try a demo account</span>
            {demoMenuOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>

          {demoMenuOpen && (
            <div className="mt-2.5 rounded-[12px] border border-[#E5E1D8] bg-white p-3.5 text-left shadow-xs dark:border-[#223A34] dark:bg-[#132420]">
              <p className="text-[11px] leading-relaxed text-[#56615C] dark:text-[#A5B9A5]">
                Preview PennyWise Pro with fictional Canadian sample data.
              </p>
              <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => onEnterDemo('client')}
                  className="flex items-center justify-between rounded-xl border border-[#E5E1D8] px-3 py-2 text-xs font-medium text-[#1E2421] transition-colors hover:bg-[#F7F5EF] dark:border-[#29443C] dark:text-[#F4F2EC] dark:hover:bg-[#1B332D]"
                >
                  <span>Client portal</span>
                  <ArrowRight className="h-3 w-3 text-[#173D35] dark:text-[#D9B66F]" />
                </button>
                <button
                  type="button"
                  onClick={() => onEnterDemo('admin')}
                  className="flex items-center justify-between rounded-xl border border-[#E5E1D8] px-3 py-2 text-xs font-medium text-[#1E2421] transition-colors hover:bg-[#F7F5EF] dark:border-[#29443C] dark:text-[#F4F2EC] dark:hover:bg-[#1B332D]"
                >
                  <span>Admin portal</span>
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
