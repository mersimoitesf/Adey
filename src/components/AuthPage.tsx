import { Phone, ShieldCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { apiRequest } from '../api';
import { copy } from '../i18n';
import { signInWithGoogle } from '../lib/firebase';
import type { Language, UserProfile } from '../types';

interface AuthPageProps {
  lang: Language;
  initialReferralCode?: string;
  sessionNotice?: string | null;
  onAuthSuccess: (user: UserProfile) => void;
}

export function AuthPage({
  lang,
  initialReferralCode = '',
  sessionNotice = null,
  onAuthSuccess,
}: AuthPageProps) {
  const t = copy[lang];
  const [phone, setPhone] = useState('');
  const [fullName, setFullName] = useState('');
  const [referralCode, setReferralCode] = useState(initialReferralCode);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleAuth = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const credential = await signInWithGoogle();
      const idToken = await credential.user.getIdToken();
      const res = await apiRequest<{ user: UserProfile }>('/api/auth/sync', {
        method: 'POST',
        token: idToken,
        body: {
          fullName: fullName.trim() || credential.user.displayName || undefined,
          phone: phone.trim() || undefined,
          referralCode: referralCode.trim() || undefined,
        },
      });
      onAuthSuccess(res.user);
    } catch (err) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === 'auth/unauthorized-domain') {
        setError(
          `Domain "${window.location.hostname}" is not yet authorized in Firebase Authentication. Add it under Firebase Console -> Authentication -> Settings -> Authorized domains.`
        );
      } else {
        setError(err instanceof Error ? err.message : 'Google sign-in failed.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="max-w-lg mx-auto px-4 sm:px-6 py-10 sm:py-14">
      <div className="bg-white border border-stone-200 rounded-xl p-6 sm:p-8 space-y-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-[#9A6914]">
            <ShieldCheck className="w-5 h-5" />
            <h1 className="font-display text-2xl font-semibold text-[#161A17]">{t.auth.title}</h1>
          </div>
          <p className="text-xs text-stone-600 leading-relaxed">{t.auth.welcomeBonusNote}</p>
        </div>

        {sessionNotice && (
          <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 leading-relaxed">
            {sessionNotice}
          </div>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-800 rounded-lg p-3.5 text-sm">
            {error}
          </div>
        )}

        <form onSubmit={handleGoogleAuth} className="space-y-4">
          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-[#161A17]">{t.auth.fullNameLabel}</label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder={lang === 'am' ? 'ለምሳሌ ሳራ መኮንን' : 'e.g. Sara Mekonnen'}
              className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#9A6914]"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-[#161A17]">{t.auth.phoneLabel}</label>
            <div className="relative">
              <Phone className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder={t.auth.phonePlaceholder}
                className="w-full pl-9 pr-3 py-2.5 rounded-lg border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#9A6914]"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-[#161A17]">{t.auth.referralLabel}</label>
            <input
              type="text"
              value={referralCode}
              onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
              placeholder={t.auth.referralPlaceholder}
              className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#9A6914]"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 px-4 rounded-lg bg-[#9A6914] text-white text-sm font-medium hover:bg-[#7C530E] disabled:opacity-50 transition-colors cursor-pointer min-h-[44px]"
          >
            {loading ? t.auth.signingIn : t.auth.googleBtn}
          </button>
        </form>
      </div>
    </section>
  );
}
