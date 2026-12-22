/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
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

  // Auth tokens kept strictly in React memory (never localStorage/sessionStorage), 30-minute TTL
  const [token, setToken] = useState<string | null>(null);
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
    setToken(null);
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

  // Automatically clear 401 expired tokens if server rejects a timed-out token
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

  // Client-side 30-minute session expiry timer matching server SESSION_TTL_SECONDS
  useEffect(() => {
    if (!token) return;
    const timer = window.setTimeout(() => {
      expireUserSession();
    }, SESSION_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [token, expireUserSession]);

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

  const handleAuthSuccess = (newToken: string, newUser: UserProfile) => {
    setUserSessionNotice(null);
    setToken(newToken);
    setUser(newUser);
    navigate('checkout');
  };

  const handleAdminAuthenticated = (newAdminToken: string) => {
    setAdminSessionNotice(null);
    setAdminToken(newAdminToken);
  };

  const handleSignOut = () => {
    setUserSessionNotice(null);
    setToken(null);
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
            token={token}
            onUserUpdated={setUser}
            navigate={navigate}
          />
        )}

        {page === 'dashboard' && (
          <DashboardPage
            lang={lang}
            user={user}
            token={token}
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
