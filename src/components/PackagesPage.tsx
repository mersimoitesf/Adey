import { ArrowRight, Check } from 'lucide-react';
import { copy } from '../i18n';
import type { Language, PackageItem } from '../types';
import { ResilientImage } from './ResilientImage';

interface PackagesPageProps {
  lang: Language;
  packages: PackageItem[];
  onSelectPackage: (pkgId: number) => void;
}

export function PackagesPage({ lang, packages, onSelectPackage }: PackagesPageProps) {
  const t = copy[lang];

  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-10">
      <div className="border-b border-stone-200 pb-6 space-y-2">
        <h1 className="font-display text-4xl font-semibold text-[#161A17]">{t.packages.title}</h1>
        <p className="text-base text-stone-600 max-w-2xl">{t.packages.subtitle}</p>
      </div>

      <div className="space-y-8">
        {packages.map((pkg, index) => {
          const name = lang === 'am' ? pkg.nameAm : pkg.nameEn;
          const subtitle = lang === 'am' ? pkg.subtitleAm : pkg.subtitleEn;
          const items = lang === 'am' ? pkg.itemsAm : pkg.itemsEn;

          return (
            <div
              key={pkg.id}
              className="bg-white border border-stone-200 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch"
            >
              <div className="lg:col-span-5 aspect-[4/3] lg:aspect-auto bg-stone-100">
                <ResilientImage
                  src={pkg.imageUrl}
                  alt={name}
                  fallbackTitle={name}
                  className="w-full h-full object-cover"
                />
              </div>

              <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between space-y-6">
                <div className="space-y-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-4 border-b border-stone-100 pb-4">
                    <div>
                      <span className="text-xs text-stone-500">
                        0{index + 1} · {pkg.slug}
                      </span>
                      <h2 className="font-display text-3xl font-semibold text-[#161A17] mt-0.5">{name}</h2>
                      <p className="text-sm text-stone-600 mt-1">{subtitle}</p>
                    </div>
                    <div className="text-right space-y-0.5">
                      <span className="block font-mono tabular-nums text-2xl font-semibold text-[#9A6914]">
                        {pkg.priceEtb.toLocaleString()} {t.packages.etb}
                      </span>
                      <span className="block font-mono tabular-nums text-xs font-medium text-stone-600">
                        {t.packages.dailyAwardLabel}: +{pkg.dailyRewardEtb.toLocaleString()} {t.packages.etb}{' '}
                        {t.packages.perDay}
                      </span>
                    </div>
                  </div>

                  <div>
                    <h3 className="text-xs font-semibold text-stone-500 mb-3">{t.packages.includedLabel}</h3>
                    <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {items.map((item) => (
                        <li key={item} className="flex items-start gap-2 text-sm text-stone-700">
                          <Check className="w-4 h-4 text-[#9A6914] shrink-0 mt-0.5" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="pt-2 flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => onSelectPackage(pkg.id)}
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-lg bg-[#9A6914] text-[#FFFDF7] text-sm font-medium hover:bg-[#7C530E] transition-colors cursor-pointer min-h-[44px]"
                  >
                    <span>{t.packages.selectCta}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
