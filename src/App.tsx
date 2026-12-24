/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import { onAuthStateChanged } from 'firebase/auth';
import { useCallback, useEffect, useState } from 'react';
import { apiRequest, setUnauthorizedListener } from './api';
import { AdminPage } from './components/AdminPage';
import { AuthPage } from './components/AuthPage';
import { CheckoutPage } from './components/CheckoutPage';
import { DashboardPage } from './components/DashboardPage';
import { HomePage } from './components/HomePage';
import { Navbar } from './components/Navbar';
import { PackagesPage } from './components/PackagesPage';
import { copy } from './i18n';
import { auth, logOut } from './lib/firebase';
import type { Language, PackageItem, PageId, UserProfile } from './types';

const SESSION_DURATION_MS = 30 * 60 * 1000;

function readInitialUrlState(): { page: PageId; refCode: string } {
  const params = new URLSearchParams(window.location.search);
  const refCode = (params.get('ref') || '').trim().toUpperCase();
  const path = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();

  if (refCode) {
    return { page: 'auth', refCode };
  }
  if (path === 'packages' || path === 'checkout' || path === 'dashboard' || path === 'admin' || path === 'auth') {
    return { page: path, refCode: '' };
  }
  return { page: 'home', refCode: '' };
}

export default function App() {
  const initial = readInitialUrlState();
  const [lang, setLang] = useState<Language>('en');
  const [page, setPage] = useState<PageId>(initial.page);
  const [referralFromUrl] = useState(initial.refCode);

  const [packages, setPackages] = useState<PackageItem[]>([]);
  const [selectedPackageId, setSelectedPackageId] = useState<number | null>(null);

  const [user, setUser] = useState<UserProfile | null>(null);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [userSessionNotice, setUserSessionNotice] = useState<string | null>(null);
  const [adminSessionNotice, setAdminSessionNotice] = useState<string | null>(null);

  const loadPackages = useCallback(async () => {
    try {
      const res = await apiRequest<{ packages: PackageItem[] }>('/api/packages');
      setPackages(res.packages);
      setSelectedPackageId((prev) => prev ?? (res.packages[0]?.id || null));
    } catch {
      // Transient load failure handled cleanly
    }
  }, []);

  useEffect(() => {
    loadPackages();
  }, [loadPackages]);

  // Synchronize Firebase Auth user session cleanly with Cloud SQL profile
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setUser(null);
        return;
      }
      try {
        const res = await apiRequest<{ user: UserProfile }>('/api/auth/me', {
          requireFirebaseAuth: true,
        });
        setUser(res.user);
      } catch {
        // Explicit sync from AuthPage handles new referrals or profile details
      }
    });
    return () => unsubscribe();
  }, []);

  const navigate = useCallback((nextPage: PageId) => {
    setPage(nextPage);
    const nextPath = nextPage === 'home' ? '/' : `/${nextPage}`;
    window.history.pushState(null, '', nextPath);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      const state = readInitialUrlState();
      setPage(state.page);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const expireUserSession = useCallback(() => {
    void logOut().catch(() => {});
    setUser(null);
    setUserSessionNotice(
      lang === 'am'
        ? 'የ30 ደቂቃ ክፍለ ጊዜዎ አብቅቷል። እባክዎን እንደገና ይግቡ።'
        : 'Your 30-minute session has expired. Please sign in again.'
    );
    navigate('auth');
  }, [lang, navigate]);

  const expireAdminSession = useCallback(() => {
    setAdminToken(null);
    setAdminSessionNotice(
      lang === 'am'
        ? 'የ30 ደቂቃ የአስተዳዳሪ ክፍለ ጊዜ አብቅቷል። እባክዎን እንደገና ይግቡ።'
        : 'Your 30-minute admin session has expired. Please unlock again.'
    );
  }, [lang]);

  useEffect(() => {
    setUnauthorizedListener((url) => {
      if (url.startsWith('/api/admin/')) {
        expireAdminSession();
      } else {
        expireUserSession();
      }
    });
    return () => setUnauthorizedListener(null);
  }, [expireAdminSession, expireUserSession]);

  // Client-side 30-minute session expiry timer
  useEffect(() => {
    if (!user) return;
    const timer = window.setTimeout(() => {
      expireUserSession();
    }, SESSION_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [user?.uid, expireUserSession]);

  useEffect(() => {
    if (!adminToken) return;
    const timer = window.setTimeout(() => {
      expireAdminSession();
    }, SESSION_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [adminToken, expireAdminSession]);

  const handleSelectPackageForCheckout = (pkgId: number) => {
    setSelectedPackageId(pkgId);
    navigate('checkout');
  };

  const handleAuthSuccess = (newUser: UserProfile) => {
    setUserSessionNotice(null);
    setUser(newUser);
    navigate('checkout');
  };

  const handleAdminAuthenticated = (newAdminToken: string) => {
    setAdminSessionNotice(null);
    setAdminToken(newAdminToken);
  };

  const handleSignOut = async () => {
    setUserSessionNotice(null);
    await logOut().catch(() => {});
    setUser(null);
    navigate('home');
  };

  const t = copy[lang];

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFBF9] text-[#161A17]">
      <Navbar lang={lang} setLang={setLang} page={page} navigate={navigate} user={user} />

      <main className="flex-1">
        {page === 'home' && (
          <HomePage
            lang={lang}
            packages={packages}
            user={user}
            onSelectPackage={handleSelectPackageForCheckout}
            navigate={navigate}
          />
        )}

        {page === 'packages' && (
          <PackagesPage
            lang={lang}
            packages={packages}
            onSelectPackage={handleSelectPackageForCheckout}
          />
        )}

        {page === 'auth' && (
          <AuthPage
            lang={lang}
            initialReferralCode={referralFromUrl}
            sessionNotice={userSessionNotice}
            onAuthSuccess={handleAuthSuccess}
          />
        )}

        {page === 'checkout' && (
          <CheckoutPage
            lang={lang}
            packages={packages}
            selectedPackageId={selectedPackageId}
            onSelectPackageId={setSelectedPackageId}
            user={user}
            onUserUpdated={setUser}
            navigate={navigate}
          />
        )}

        {page === 'dashboard' && (
          <DashboardPage
            lang={lang}
            user={user}
            onUserUpdated={setUser}
            onSignOut={handleSignOut}
            navigate={navigate}
          />
        )}

        {page === 'admin' && (
          <AdminPage
            lang={lang}
            adminToken={adminToken}
            sessionNotice={adminSessionNotice}
            onAdminAuthenticated={handleAdminAuthenticated}
            onPackagesChanged={loadPackages}
          />
        )}
      </main>

      <footer className="border-t border-stone-200 bg-white mt-12">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="font-display text-lg font-semibold text-[#161A17]">{t.brand}</p>
            <p className="text-xs text-stone-500">{t.footer.tagline}</p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs text-stone-500">
            <button type="button" onClick={() => navigate('packages')} className="hover:text-[#161A17] cursor-pointer">
              {t.nav.packages}
            </button>
            <button type="button" onClick={() => navigate('checkout')} className="hover:text-[#161A17] cursor-pointer">
              {t.nav.checkout}
            </button>
            <button type="button" onClick={() => navigate('dashboard')} className="hover:text-[#161A17] cursor-pointer">
              {t.nav.dashboard}
            </button>
            <span>{t.footer.rights}</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
