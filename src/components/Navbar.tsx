import { Menu, X } from 'lucide-react';
import { useState } from 'react';
import { copy } from '../i18n';
import type { Language, PageId, UserProfile } from '../types';

interface NavbarProps {
  lang: Language;
  setLang: (lang: Language) => void;
  page: PageId;
  navigate: (page: PageId) => void;
  user: UserProfile | null;
}

export function Navbar({ lang, setLang, page, navigate, user }: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const t = copy[lang];

  const navItems: Array<{ id: PageId; label: string }> = [
    { id: 'home', label: t.nav.home },
    { id: 'packages', label: t.nav.packages },
    { id: 'checkout', label: t.nav.checkout },
    { id: 'dashboard', label: t.nav.dashboard },
    { id: 'admin', label: t.nav.admin },
  ];

  const handleNav = (id: PageId) => {
    setMobileOpen(false);
    navigate(id);
  };

  return (
    <div className="bg-[#FAFBF9] border-b border-stone-200">
      {/* Slim non-sticky utility strip with announcement and language switcher */}
      <div className="bg-[#9A6914] text-[#FFFDF7] text-xs">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-8 flex items-center justify-between gap-4">
          <p className="truncate text-[#FAF0D7]">{t.announcement}</p>
          <div className="flex items-center gap-1 shrink-0" role="group" aria-label="Language switcher">
            <button
              type="button"
              onClick={() => setLang('en')}
              className={`px-2 py-0.5 text-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                lang === 'en' ? 'text-white font-semibold underline underline-offset-4' : 'text-[#F3E1B8] hover:text-white'
              }`}
            >
              English
            </button>
            <span aria-hidden="true" className="text-[#F3E1B8]/70">
              /
            </span>
            <button
              type="button"
              onClick={() => setLang('am')}
              className={`px-2 py-0.5 text-xs whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                lang === 'am' ? 'text-white font-semibold underline underline-offset-4' : 'text-[#F3E1B8] hover:text-white'
              }`}
            >
              አማርኛ
            </button>
          </div>
        </div>
      </div>

      {/* Main 3-Zone Top Bar Contract */}
      <header className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => handleNav('home')}
          className="font-display text-2xl font-semibold tracking-tight text-[#161A17] whitespace-nowrap shrink-0 cursor-pointer text-left"
        >
          {t.brand}
        </button>

        {/* Zone 2: 5 concise single-line navigation links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-stone-600" aria-label="Main navigation">
          {navItems.map((item) => {
            const active = page === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`whitespace-nowrap shrink-0 py-1 transition-colors cursor-pointer border-b ${
                  active
                    ? 'text-[#161A17] border-[#9A6914] font-semibold'
                    : 'border-transparent hover:text-[#161A17] hover:border-stone-300'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 Primary Action + Mobile Menu Trigger */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => handleNav(user ? 'dashboard' : 'auth')}
            className="px-4 py-2 text-xs sm:text-sm font-medium text-[#FFFDF7] bg-[#9A6914] rounded-lg hover:bg-[#7C530E] transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[40px]"
          >
            {user ? `${t.nav.account} · ${user.walletBalanceEtb} ETB` : t.nav.signIn}
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="md:hidden inline-flex items-center justify-center w-11 h-11 rounded-lg border border-stone-200 text-[#161A17] hover:bg-stone-100 transition-colors cursor-pointer"
          >
            {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <nav className="md:hidden border-t border-stone-200 bg-white px-4 py-3 space-y-1" aria-label="Mobile navigation">
          {navItems.map((item) => {
            const active = page === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`w-full text-left px-3 py-3 rounded-lg text-sm font-medium transition-colors cursor-pointer min-h-[44px] flex items-center justify-between ${
                  active ? 'bg-[#9A6914]/10 text-[#9A6914] font-semibold' : 'text-stone-700 hover:bg-stone-50'
                }`}
              >
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      )}
    </div>
  );
}
