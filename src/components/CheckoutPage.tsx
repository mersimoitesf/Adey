import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../api';
import { copy } from '../i18n';
import type {
  CompanyAccounts,
  Language,
  OrderRecord,
  PackageItem,
  PageId,
  UserProfile,
} from '../types';
import { ResilientImage } from './ResilientImage';

interface CheckoutPageProps {
  lang: Language;
  packages: PackageItem[];
  selectedPackageId: number | null;
  onSelectPackageId: (id: number) => void;
  user: UserProfile | null;
  onUserUpdated: (user: UserProfile) => void;
  navigate: (page: PageId) => void;
}

export function CheckoutPage({
  lang,
  packages,
  selectedPackageId,
  onSelectPackageId,
  user,
  onUserUpdated,
  navigate,
}: CheckoutPageProps) {
  const t = copy[lang];
  const [accounts, setAccounts] = useState<CompanyAccounts>({
    accountName: 'Warku Duki',
    telebirr: '0935327403',
    cbe: '',
  });
  const [verifierMode, setVerifierMode] = useState<'mock' | 'live'>('mock');
  const [transactionLink, setTransactionLink] = useState('');
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submittedOrder, setSubmittedOrder] = useState<OrderRecord | null>(null);

  useEffect(() => {
    apiRequest<{ accounts: CompanyAccounts; verifierMode: 'mock' | 'live' }>('/api/config/payment')
      .then((res) => {
        setAccounts(res.accounts);
        setVerifierMode(res.verifierMode);
      })
      .catch(() => {
        // Keep defaults on transient load error
      });
  }, []);

  const refreshSubmittedOrderStatus = useCallback(
    async (recheck = false) => {
      if (!submittedOrder || !user) return;
      setCheckingStatus(true);
      try {
        const suffix = recheck ? '?recheck=1' : '';
        const res = await apiRequest<{ order: OrderRecord }>(
          `/api/orders/${encodeURIComponent(submittedOrder.orderCode)}/status${suffix}`,
          { requireFirebaseAuth: true }
        );
        setSubmittedOrder(res.order);
        if (res.order.status === 'verified') {
          const me = await apiRequest<{ user: UserProfile }>('/api/auth/me', {
            requireFirebaseAuth: true,
          });
          onUserUpdated(me.user);
        }
      } catch {
        // Transient status poll failures are non-fatal
      } finally {
        setCheckingStatus(false);
      }
    },
    [submittedOrder, user, onUserUpdated]
  );

  // Poll Tikur Pay settlement status while an order is waiting on review / webhook
  useEffect(() => {
    if (!submittedOrder || submittedOrder.status !== 'pending_review' || !user) return;
    let pollCount = 0;
    const interval = setInterval(() => {
      pollCount += 1;
      if (pollCount > 15) {
        clearInterval(interval);
        return;
      }
      refreshSubmittedOrderStatus(false);
    }, 6000);
    return () => clearInterval(interval);
  }, [submittedOrder, user, refreshSubmittedOrderStatus]);

  const activePackage =
    packages.find((p) => p.id === selectedPackageId) || packages[0] || null;

  const copyValue = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(key);
      setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // Fallback ignored
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activePackage || !user) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{
        order: OrderRecord;
        user: UserProfile;
      }>('/api/orders/checkout', {
        method: 'POST',
        requireFirebaseAuth: true,
        body: {
          packageId: activePackage.id,
          paymentMethod: 'telebirr',
          transactionLink,
        },
      });
      setSubmittedOrder(res.order);
      onUserUpdated(res.user);
      setTransactionLink('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Checkout verification failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const fillMockSample = (kind: 'telebirr' | 'wrong-amount' | 'wrong-account') => {
    const uniqueSuffix = Math.floor(100000 + Math.random() * 900000);
    if (kind === 'telebirr') {
      setTransactionLink(`https://transactioninfo.ethiotelecom.et/receipt/TXN${uniqueSuffix}`);
    } else if (kind === 'wrong-amount') {
      setTransactionLink(`https://transactioninfo.ethiotelecom.et/receipt/TXN-WRONG-AMOUNT-${uniqueSuffix}`);
    } else {
      setTransactionLink(`https://transactioninfo.ethiotelecom.et/receipt/TXN-WRONG-ACCOUNT-${uniqueSuffix}`);
    }
  };

  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-8">
      <div className="border-b border-stone-200 pb-6 space-y-1.5">
        <h1 className="font-display text-4xl font-semibold text-[#161A17]">{t.checkout.title}</h1>
        <p className="text-base text-stone-600">{t.checkout.subtitle}</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Package Choice & Cosmetics Summary */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-4">
            <h2 className="text-sm font-semibold text-[#161A17]">{t.checkout.selectPackage}</h2>
            <div className="space-y-2.5">
              {packages.map((pkg) => {
                const name = lang === 'am' ? pkg.nameAm : pkg.nameEn;
                const isSelected = activePackage?.id === pkg.id;
                return (
                  <button
                    key={pkg.id}
                    type="button"
                    onClick={() => onSelectPackageId(pkg.id)}
                    className={`w-full text-left p-3.5 rounded-lg border transition-colors cursor-pointer flex items-center justify-between gap-4 min-h-[44px] ${
                      isSelected
                        ? 'border-[#9A6914] bg-[#9A6914]/5'
                        : 'border-stone-200 hover:border-stone-300 bg-white'
                    }`}
                  >
                    <div>
                      <p className="font-medium text-sm text-[#161A17]">{name}</p>
                      <p className="text-xs text-stone-500">
                        {(lang === 'am' ? pkg.itemsAm : pkg.itemsEn).length}{' '}
                        {lang === 'am' ? 'ምርቶች' : 'cosmetic items'} ·{' '}
                        <span className="text-[#9A6914] font-medium font-mono">
                          +{pkg.dailyRewardEtb.toLocaleString()} {t.packages.etb} {t.packages.perDay}
                        </span>
                      </p>
                    </div>
                    <span className="font-mono tabular-nums text-sm font-semibold text-[#9A6914] shrink-0">
                      {pkg.priceEtb.toLocaleString()} {t.packages.etb}
                    </span>
                  </button>
                );
              })}
            </div>

            {activePackage && (
              <div className="pt-4 border-t border-stone-100 space-y-4">
                <div className="aspect-[4/3] rounded-lg overflow-hidden bg-stone-100">
                  <ResilientImage
                    src={activePackage.imageUrl}
                    alt={lang === 'am' ? activePackage.nameAm : activePackage.nameEn}
                    className="w-full h-full object-cover"
                  />
                </div>
                <ul className="space-y-1.5">
                  {(lang === 'am' ? activePackage.itemsAm : activePackage.itemsEn).map((item) => (
                    <li key={item} className="flex items-start gap-2 text-xs text-stone-700">
                      <Check className="w-3.5 h-3.5 text-[#9A6914] shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Telebirr Company Account & Receipt Link Verification */}
        <div className="lg:col-span-7 space-y-6">
          {/* Step 1: Telebirr Account */}
          <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[#161A17]">{t.checkout.companyAccountTitle}</h2>
              {activePackage && (
                <span className="font-mono tabular-nums text-lg font-semibold text-[#9A6914]">
                  {activePackage.priceEtb.toLocaleString()} {t.packages.etb}
                </span>
              )}
            </div>

            <div className="p-4 rounded-lg bg-stone-50 border border-stone-200 space-y-1.5">
              <p className="text-xs text-stone-500">{t.checkout.telebirrLabel}</p>
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono tabular-nums text-base font-semibold text-[#161A17]">
                  {accounts.telebirr}
                </span>
                <button
                  type="button"
                  onClick={() => copyValue('telebirr', accounts.telebirr)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#9A6914] hover:underline cursor-pointer min-h-[32px]"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedField === 'telebirr' ? t.checkout.copied : t.checkout.copy}</span>
                </button>
              </div>
              <p className="text-xs text-stone-500">
                {t.checkout.accountHolder}: <span className="font-medium text-[#161A17]">{accounts.accountName}</span>
              </p>
            </div>
          </div>

          {/* Step 2: Paste Link or Sign In Prompt */}
          {!user ? (
            <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-4">
              <h2 className="text-base font-semibold text-[#161A17]">{t.checkout.authRequiredTitle}</h2>
              <p className="text-sm text-stone-600">{t.checkout.authRequiredBody}</p>
              <button
                type="button"
                onClick={() => navigate('auth')}
                className="px-5 py-2.5 rounded-lg bg-[#9A6914] text-white text-sm font-medium hover:bg-[#7C530E] transition-colors cursor-pointer min-h-[44px]"
              >
                {t.checkout.goToAuth}
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="bg-white border border-stone-200 rounded-xl p-6 space-y-5">
              <h2 className="text-base font-semibold text-[#161A17]">{t.checkout.pasteLinkTitle}</h2>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-[#161A17]">{t.checkout.linkLabel}</label>
                <input
                  type="text"
                  required
                  value={transactionLink}
                  onChange={(e) => setTransactionLink(e.target.value)}
                  placeholder={t.checkout.linkPlaceholder}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#9A6914]"
                />
              </div>

              {verifierMode === 'mock' && (
                <div className="p-3.5 rounded-lg bg-stone-50 border border-stone-200 space-y-2">
                  <p className="text-xs font-medium text-stone-600">{t.checkout.mockHelperTitle}</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => fillMockSample('telebirr')}
                      className="px-3 py-1.5 rounded-md border border-stone-300 bg-white text-xs font-medium text-[#161A17] hover:bg-stone-100 cursor-pointer"
                    >
                      {t.checkout.mockValidBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => fillMockSample('wrong-amount')}
                      className="px-3 py-1.5 rounded-md border border-stone-300 bg-white text-xs font-medium text-stone-700 hover:bg-stone-100 cursor-pointer"
                    >
                      {t.checkout.mockAmountFailBtn}
                    </button>
                    <button
                      type="button"
                      onClick={() => fillMockSample('wrong-account')}
                      className="px-3 py-1.5 rounded-md border border-stone-300 bg-white text-xs font-medium text-stone-700 hover:bg-stone-100 cursor-pointer"
                    >
                      {t.checkout.mockAccountFailBtn}
                    </button>
                  </div>
                </div>
              )}

              {error && (
                <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || !activePackage}
                className="w-full py-3 px-5 rounded-lg bg-[#9A6914] text-white text-sm font-medium hover:bg-[#7C530E] disabled:opacity-50 transition-colors cursor-pointer min-h-[44px]"
              >
                {submitting ? t.checkout.verifying : t.checkout.submitOrder}
              </button>
            </form>
          )}

          {/* Post-Submission Tikur PAY Verification Receipt Card */}
          {submittedOrder && (
            <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 pb-4">
                <div>
                  <p className="text-xs text-stone-500">{t.checkout.resultTitle}</p>
                  <h3 className="font-mono text-lg font-semibold text-[#161A17]">
                    {submittedOrder.orderCode} · {submittedOrder.packageName}
                  </h3>
                </div>
                <div className="flex items-center gap-3">
                  <div
                    className={`inline-flex items-center gap-1.5 text-sm font-medium ${
                      submittedOrder.status === 'verified'
                        ? 'text-[#9A6914]'
                        : submittedOrder.status === 'pending_review'
                          ? 'text-amber-800'
                          : 'text-red-800'
                    }`}
                  >
                    {submittedOrder.status === 'verified' ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : submittedOrder.status === 'pending_review' ? (
                      <Clock className="w-4 h-4" />
                    ) : (
                      <XCircle className="w-4 h-4" />
                    )}
                    <span>
                      {submittedOrder.status === 'verified'
                        ? t.checkout.statusVerified
                        : submittedOrder.status === 'pending_review'
                          ? t.checkout.statusPendingReview
                          : t.checkout.statusRejected}
                    </span>
                  </div>

                  {submittedOrder.status === 'pending_review' && (
                    <button
                      type="button"
                      onClick={() => refreshSubmittedOrderStatus(true)}
                      disabled={checkingStatus}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-stone-300 text-xs font-medium text-[#161A17] hover:bg-stone-50 cursor-pointer whitespace-nowrap min-h-[34px]"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
                      <span>{checkingStatus ? t.checkout.checkingStatus : t.checkout.refreshStatus}</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs border-b border-stone-100 pb-4">
                <div className="space-y-0.5">
                  <p className="text-stone-500">{t.checkout.metaBank}</p>
                  <p className="font-medium text-[#161A17]">
                    {submittedOrder.verificationDetails?.observedBankName || 'Ethio Telecom Telebirr'}
                  </p>
                </div>
                <div className="space-y-0.5">
                  <p className="text-stone-500">{t.checkout.metaReference}</p>
                  <p className="font-mono font-medium text-[#161A17]">
                    {submittedOrder.verificationDetails?.observedReference || submittedOrder.orderCode}
                  </p>
                </div>
                {submittedOrder.verificationDetails?.observedPayerName && (
                  <div className="space-y-0.5">
                    <p className="text-stone-500">{t.checkout.metaPayer}</p>
                    <p className="font-medium text-[#161A17]">
                      {submittedOrder.verificationDetails.observedPayerName}
                    </p>
                  </div>
                )}
                {submittedOrder.verificationDetails?.observedReceiver && (
                  <div className="space-y-0.5">
                    <p className="text-stone-500">{t.checkout.metaReceiver}</p>
                    <p className="font-mono text-[#161A17]">
                      {submittedOrder.verificationDetails.observedReceiver}
                    </p>
                  </div>
                )}
                <div className="space-y-0.5">
                  <p className="text-stone-500">{t.checkout.metaAmount}</p>
                  <p className="font-mono tabular-nums font-semibold text-[#161A17]">
                    {submittedOrder.verificationDetails?.observedAmountEtb != null
                      ? `${submittedOrder.verificationDetails.observedAmountEtb.toLocaleString()} ${t.packages.etb}`
                      : `${submittedOrder.amountEtb.toLocaleString()} ${t.packages.etb}`}
                  </p>
                </div>
                {submittedOrder.verificationDetails?.observedDateIso && (
                  <div className="space-y-0.5">
                    <p className="text-stone-500">{t.checkout.metaTimestamp}</p>
                    <p className="font-mono text-[#161A17]">
                      {new Date(submittedOrder.verificationDetails.observedDateIso).toLocaleString()}
                    </p>
                  </div>
                )}
              </div>

              <div className="space-y-2.5">
                <p className="text-xs font-semibold text-stone-500">{t.checkout.checksTitle}</p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {(
                    [
                      [t.checkout.checkStatus, submittedOrder.verificationDetails?.checks?.statusOk],
                      [t.checkout.checkAmount, submittedOrder.verificationDetails?.checks?.amountOk],
                      [t.checkout.checkReceiver, submittedOrder.verificationDetails?.checks?.receiverOk],
                      [t.checkout.checkDate, submittedOrder.verificationDetails?.checks?.dateOk],
                    ] as const
                  ).map(([label, ok]) => (
                    <div key={label} className="p-3 rounded-lg border border-stone-200 bg-stone-50 space-y-1">
                      <p className="text-xs text-stone-500">{label}</p>
                      <p className={`text-xs font-semibold ${ok ? 'text-[#9A6914]' : 'text-amber-800'}`}>
                        {ok ? 'Matched' : 'Review'}
                      </p>
                    </div>
                  ))}
                </div>
                {submittedOrder.verificationDetails?.reason && (
                  <p className="text-xs text-stone-600 pt-1">{submittedOrder.verificationDetails.reason}</p>
                )}
                {submittedOrder.status === 'pending_review' && (
                  <p className="text-xs text-stone-500">{t.checkout.pollingNote}</p>
                )}
              </div>

              <div className="flex items-center justify-between pt-2 border-t border-stone-100">
                <span className="text-xs text-stone-500 truncate max-w-xs font-mono">
                  {submittedOrder.transactionLink}
                </span>
                <button
                  type="button"
                  onClick={() => navigate('dashboard')}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-[#9A6914] hover:underline cursor-pointer shrink-0"
                >
                  <span>{t.nav.dashboard}</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
