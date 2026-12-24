import { ArrowRight, Check } from 'lucide-react';
import { copy } from '../i18n';
import type { Language, PackageItem, PageId, UserProfile } from '../types';
import { ResilientImage } from './ResilientImage';

interface HomePageProps {
  lang: Language;
  packages: PackageItem[];
  user: UserProfile | null;
  onSelectPackage: (pkgId: number) => void;
  navigate: (page: PageId) => void;
}

export function HomePage({ lang, packages, user, onSelectPackage, navigate }: HomePageProps) {
  const t = copy[lang];

  return (
    <div className="space-y-20 pb-20">
      {/* 1. Storefront Hero */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 sm:pt-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          <div className="lg:col-span-5 flex flex-col justify-center space-y-6 py-2">
            <p className="text-xs font-medium tracking-wide text-stone-500">{t.hero.kicker}</p>
            <h1 className="font-display text-4xl sm:text-5xl font-semibold tracking-tight text-[#161A17] leading-[1.1]">
              {t.hero.title}
            </h1>
            <p className="text-base text-stone-600 leading-relaxed max-w-xl">{t.hero.subtitle}</p>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => navigate('packages')}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#9A6914] text-[#FFFDF7] text-sm font-medium hover:bg-[#7C530E] transition-colors cursor-pointer min-h-[44px] whitespace-nowrap"
              >
                <span>{t.hero.ctaPrimary}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              {!user && (
                <button
                  type="button"
                  onClick={() => navigate('auth')}
                  className="inline-flex items-center px-6 py-3 rounded-lg border border-stone-300 bg-white text-[#161A17] text-sm font-medium hover:bg-stone-50 transition-colors cursor-pointer min-h-[44px] whitespace-nowrap"
                >
                  {t.hero.ctaSecondary}
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="h-full min-h-[260px] sm:min-h-[380px] rounded-xl overflow-hidden border border-stone-200 bg-stone-100">
              <ResilientImage
                src="/src/assets/images/hero_adey_botanicals_1797935265390.jpg"
                alt="Adey PLC botanical skincare collection with Ethiopian yellow daisies"
                fallbackTitle="Adey PLC Botanicals"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 2. Featured Collection Grid (Starter, Glow, Premium) */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-stone-200 pb-6 mb-10">
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-stone-500">{t.home.collectionKicker}</p>
            <h2 className="font-display text-3xl sm:text-4xl font-semibold text-[#161A17]">
              {t.home.collectionTitle}
            </h2>
          </div>
          <p className="text-sm text-stone-600 max-w-md">{t.home.collectionSubtitle}</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8">
          {packages.map((pkg, idx) => {
            const name = lang === 'am' ? pkg.nameAm : pkg.nameEn;
            const subtitle = lang === 'am' ? pkg.subtitleAm : pkg.subtitleEn;
            const items = lang === 'am' ? pkg.itemsAm : pkg.itemsEn;
            return (
              <article
                key={pkg.id}
                className="bg-white border border-stone-200 rounded-xl overflow-hidden flex flex-col transition-transform duration-200 hover:-translate-y-0.5"
              >
                <div className="aspect-[4/3] bg-stone-100 overflow-hidden border-b border-stone-100">
                  <ResilientImage
                    src={pkg.imageUrl}
                    alt={name}
                    fallbackTitle={name}
                    className="w-full h-full object-cover"
                  />
                </div>

                <div className="p-6 flex flex-col flex-1 justify-between space-y-6">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2 text-xs text-stone-500">
                      <span>
                        0{idx + 1} · {items.length} {lang === 'am' ? 'ምርቶች' : 'pieces'}
                      </span>
                      <span className="font-mono tabular-nums font-medium text-[#161A17] text-sm">
                        {pkg.priceEtb.toLocaleString()} {t.packages.etb}
                      </span>
                    </div>

                    <div>
                      <h3 className="font-display text-2xl font-semibold text-[#161A17]">{name}</h3>
                      <p className="text-sm text-stone-600 mt-1">{subtitle}</p>
                      <div className="mt-3 flex items-center justify-between px-3 py-2 rounded-lg bg-[#9A6914]/5 border border-[#9A6914]/20 text-xs">
                        <span className="text-stone-600 font-medium">{t.packages.dailyAwardLabel}</span>
                        <span className="font-mono tabular-nums font-semibold text-[#9A6914]">
                          +{pkg.dailyRewardEtb.toLocaleString()} {t.packages.etb} {t.packages.perDay}
                        </span>
                      </div>
                    </div>

                    <ul className="space-y-2 pt-2 border-t border-stone-100">
                      {items.map((item) => (
                        <li key={item} className="flex items-start gap-2 text-sm text-stone-700">
                          <Check className="w-4 h-4 text-[#9A6914] shrink-0 mt-0.5" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    onClick={() => onSelectPackage(pkg.id)}
                    className="w-full py-3 px-4 rounded-lg bg-[#9A6914] text-[#FFFDF7] text-sm font-medium hover:bg-[#7C530E] transition-colors cursor-pointer min-h-[44px]"
                  >
                    {t.packages.selectCta}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>

      {/* 3. Brand Story & How It Works */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch bg-white border border-stone-200 rounded-xl overflow-hidden">
          <div className="lg:col-span-5 min-h-[260px]">
            <ResilientImage
              src="/src/assets/images/brand_story_atelier_1797935267248.jpg"
              alt="Adey PLC botanical formulation atelier with Ethiopian honey and moringa oil"
              fallbackTitle="Adey Atelier"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-center space-y-6">
            <div className="space-y-2">
              <p className="text-xs font-medium text-stone-500">{t.home.storyKicker}</p>
              <h2 className="font-display text-3xl font-semibold text-[#161A17]">{t.home.storyTitle}</h2>
              <p className="text-sm sm:text-base text-stone-600 leading-relaxed">{t.home.storyBody}</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-4 border-t border-stone-200">
              <div className="space-y-1.5">
                <h3 className="font-sans text-sm font-semibold text-[#161A17]">{t.home.step1Title}</h3>
                <p className="text-xs text-stone-600 leading-relaxed">{t.home.step1Desc}</p>
              </div>
              <div className="space-y-1.5">
                <h3 className="font-sans text-sm font-semibold text-[#161A17]">{t.home.step2Title}</h3>
                <p className="text-xs text-stone-600 leading-relaxed">{t.home.step2Desc}</p>
              </div>
              <div className="space-y-1.5">
                <h3 className="font-sans text-sm font-semibold text-[#161A17]">{t.home.step3Title}</h3>
                <p className="text-xs text-stone-600 leading-relaxed">{t.home.step3Desc}</p>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
