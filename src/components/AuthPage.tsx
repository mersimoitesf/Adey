import { CheckCircle2, KeyRound, Phone, ShieldCheck } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../api';
import { copy } from '../i18n';
import type { Language, UserProfile } from '../types';

interface AuthPageProps {
  lang: Language;
  initialReferralCode?: string;
  sessionNotice?: string | null;
  onAuthSuccess: (token: string, user: UserProfile) => void;
}

type AuthTab = 'signup' | 'signin' | 'reset';

export function AuthPage({
  lang,
  initialReferralCode = '',
  sessionNotice = null,
  onAuthSuccess,
}: AuthPageProps) {
  const t = copy[lang];
  const [tab, setTab] = useState<AuthTab>(sessionNotice ? 'signin' : 'signup');

  useEffect(() => {
    if (sessionNotice) {
      setTab('signin');
    }
  }, [sessionNotice]);

  // Shared OTP state
  const [phone, setPhone] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [demoOtp, setDemoOtp] = useState<string | null>(null);
  const [verificationToken, setVerificationToken] = useState<string | null>(null);
  const [verifiedPhone, setVerifiedPhone] = useState<string | null>(null);

  // Signup fields
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [referralCode, setReferralCode] = useState(initialReferralCode);

  // Feedback
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const resetOtpFlow = () => {
    setOtpSent(false);
    setOtpCode('');
    setDemoOtp(null);
    setVerificationToken(null);
    setVerifiedPhone(null);
    setError(null);
    setInfoMsg(null);
  };

  const switchTab = (next: AuthTab) => {
    setTab(next);
    resetOtpFlow();
  };

  const handleSendOtp = async (purpose: 'signup' | 'reset') => {
    setError(null);
    setInfoMsg(null);
    setLoading(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        phone: string;
        demoOtpCode?: string;
      }>('/api/auth/send-otp', {
        method: 'POST',
        body: { phone, purpose },
      });
      setOtpSent(true);
      setPhone(res.phone);
      setDemoOtp(res.demoOtpCode || null);
      setInfoMsg(
        lang === 'am'
          ? `የማረጋገጫ ኮድ ወደ ${res.phone} ተልኳል።`
          : `6-digit OTP sent to ${res.phone}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (purpose: 'signup' | 'reset') => {
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        phone: string;
        verificationToken: string;
      }>('/api/auth/verify-otp', {
        method: 'POST',
        body: { phone, code: otpCode, purpose },
      });
      setVerificationToken(res.verificationToken);
      setVerifiedPhone(res.phone);
      setDemoOtp(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignup = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/signup', {
        method: 'POST',
        body: {
          phone: verifiedPhone || phone,
          fullName,
          password,
          verificationToken,
          referralCode: referralCode.trim(),
        },
      });
      onAuthSuccess(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign up failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSignIn = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: UserProfile }>('/api/auth/login', {
        method: 'POST',
        body: { phone, password },
      });
      onAuthSuccess(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await apiRequest('/api/auth/reset-password', {
        method: 'POST',
        body: {
          phone: verifiedPhone || phone,
          verificationToken,
          newPassword: password,
        },
      });
      setTab('signin');
      resetOtpFlow();
      setInfoMsg(
        lang === 'am'
          ? 'የይለፍ ቃልዎ ተቀይሯል። አሁን መግባት ይችላሉ።'
          : 'Password updated. You can now sign in.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="max-w-lg mx-auto px-4 sm:px-6 py-10 sm:py-14">
      <div className="bg-white border border-stone-200 rounded-xl p-6 sm:p-8 space-y-6">
        {/* Segmented Auth Tabs */}
        <div className="grid grid-cols-3 gap-1 p-1 bg-stone-100 rounded-lg">
          {(
            [
              ['signup', t.auth.signUpTab],
              ['signin', t.auth.signInTab],
              ['reset', t.auth.resetTab],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => switchTab(id)}
              className={`py-2 px-2 text-xs sm:text-sm font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap min-h-[40px] ${
                tab === id ? 'bg-white text-[#161A17] shadow-sm' : 'text-stone-600 hover:text-[#161A17]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {sessionNotice && (
          <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed">
            {sessionNotice}
          </div>
        )}

        {tab === 'signup' && (
          <div className="bg-stone-50 border border-stone-200 rounded-lg p-3.5 text-xs text-stone-700 leading-relaxed">
            {t.auth.welcomeBonusNote}
          </div>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-800 rounded-lg p-3.5 text-sm">
            {error}
          </div>
        )}

        {infoMsg && (
          <div className="bg-amber-50 border border-amber-200 text-amber-950 rounded-lg p-3.5 text-sm">
            {infoMsg}
          </div>
        )}

        {demoOtp && (
          <div className="bg-amber-50 border border-amber-200 text-amber-950 rounded-lg p-3.5 text-xs space-y-1">
            <p className="font-medium">{t.auth.demoOtpNotice}</p>
            <p className="font-mono text-base font-semibold tracking-widest">{demoOtp}</p>
          </div>
        )}

        {/* SIGN UP */}
        {tab === 'signup' && (
          <form onSubmit={handleSignup} className="space-y-5">
            <div className="space-y-2">
              <label className="block text-sm font-medium text-[#161A17]">{t.auth.phoneLabel}</label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Phone className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="tel"
                    required
                    disabled={Boolean(verificationToken)}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder={t.auth.phonePlaceholder}
                    className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#9A6914] disabled:bg-stone-100"
                  />
                </div>
                {!verificationToken && (
                  <button
                    type="button"
                    disabled={loading || !phone.trim()}
                    onClick={() => handleSendOtp('signup')}
                    className="px-4 py-2.5 rounded-lg bg-[#9A6914] text-white text-xs sm:text-sm font-medium hover:bg-[#7C530E] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer min-h-[44px]"
                  >
                    {t.auth.sendOtp}
                  </button>
                )}
              </div>
            </div>

            {otpSent && !verificationToken && (
              <div className="space-y-2 p-4 bg-stone-50 border border-stone-200 rounded-lg">
                <label className="block text-sm font-medium text-[#161A17]">{t.auth.otpLabel}</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                    placeholder="123456"
                    className="flex-1 px-3 py-2.5 rounded-lg border border-stone-300 font-mono tracking-widest text-sm focus:outline-none focus:ring-2 focus:ring-[#9A6914]"
                  />
                  <button
                    type="button"
                    disabled={loading || otpCode.length !== 6}
                    onClick={() => handleVerifyOtp('signup')}
                    className="px-4 py-2.5 rounded-lg bg-[#9A6914] text-white text-sm font-medium hover:bg-[#7C530E] disabled:opacity-50 cursor-pointer min-h-[44px] whitespace-nowrap"
                  >
                    {t.auth.verifyOtp}
                  </button>
                </div>
              </div>
            )}

            {verificationToken && (
              <>
                <div className="flex items-center gap-2 text-sm text-[#9A6914] font-medium">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {t.auth.verifiedBadge}: {verifiedPhone}
                  </span>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-[#161A17]">{t.auth.fullNameLabel}</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#9A6914]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-[#161A17]">{t.auth.passwordLabel}</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#9A6914]"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-[#161A17]">{t.auth.referralLabel}</label>
                  <input
                    type="text"
                    value={referralCode}
                    onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
                    placeholder={t.auth.referralPlaceholder}
                    className="w-full px-3 py-2.5 rounded-lg border border-stone-300 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#9A6914]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 px-4 rounded-lg bg-[#9A6914] text-white text-sm font-medium hover:bg-[#7C530E] disabled:opacity-50 transition-colors cursor-pointer min-h-[44px]"
                >
                  {t.auth.createAccount}
                </button>
              </>
            )}
          </form>
        )}

        {/* SIGN IN */}
        {tab === 'signin' && (
          <form onSubmit={handleSignIn} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-[#161A17]">{t.auth.phoneLabel}</label>
              <div className="relative">
                <Phone className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder={t.auth.phonePlaceholder}
                  className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#9A6914]"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-[#161A17]">{t.auth.passwordLabel}</label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#9A6914]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-4 rounded-lg bg-[#9A6914] text-white text-sm font-medium hover:bg-[#7C530E] disabled:opacity-50 transition-colors cursor-pointer min-h-[44px]"
            >
              {t.auth.signInBtn}
            </button>
          </form>
        )}

        {/* RESET PASSWORD */}
        {tab === 'reset' && (
          <form onSubmit={handleResetPassword} className="space-y-4">
            <div className="space-y-2">
              <label className="block text-sm font-medium text-[#161A17]">{t.auth.phoneLabel}</label>
              <div className="flex gap-2">
                <input
                  type="tel"
                  required
                  disabled={Boolean(verificationToken)}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder={t.auth.phonePlaceholder}
                  className="flex-1 px-3 py-2.5 rounded-lg border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#9A6914] disabled:bg-stone-100"
                />
                {!verificationToken && (
                  <button
                    type="button"
                    disabled={loading || !phone.trim()}
                    onClick={() => handleSendOtp('reset')}
                    className="px-4 py-2.5 rounded-lg bg-[#9A6914] text-white text-xs sm:text-sm font-medium hover:bg-[#7C530E] disabled:opacity-50 cursor-pointer min-h-[44px] whitespace-nowrap"
                  >
                    {t.auth.sendOtp}
                  </button>
                )}
              </div>
            </div>

            {otpSent && !verificationToken && (
              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="123456"
                  className="flex-1 px-3 py-2.5 rounded-lg border border-stone-300 font-mono tracking-widest text-sm focus:outline-none focus:ring-2 focus:ring-[#9A6914]"
                />
                <button
                  type="button"
                  disabled={loading || otpCode.length !== 6}
                  onClick={() => handleVerifyOtp('reset')}
                  className="px-4 py-2.5 rounded-lg bg-[#9A6914] text-white text-sm font-medium hover:bg-[#7C530E] disabled:opacity-50 cursor-pointer min-h-[44px] whitespace-nowrap"
                >
                  {t.auth.verifyOtp}
                </button>
              </div>
            )}

            {verificationToken && (
              <>
                <div className="flex items-center gap-2 text-sm text-[#9A6914] font-medium">
                  <ShieldCheck className="w-4 h-4" />
                  <span>
                    {t.auth.verifiedBadge}: {verifiedPhone}
                  </span>
                </div>
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-[#161A17]">{t.auth.newPasswordLabel}</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#9A6914]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 px-4 rounded-lg bg-[#9A6914] text-white text-sm font-medium hover:bg-[#7C530E] disabled:opacity-50 cursor-pointer min-h-[44px]"
                >
                  {t.auth.resetBtn}
                </button>
              </>
            )}
          </form>
        )}
      </div>
    </section>
  );
}
