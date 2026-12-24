import {
  CheckCircle2,
  Clock,
  Copy,
  Lock,
  LogOut,
  RefreshCw,
  Unlock,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../api';
import { copy } from '../i18n';
import type { Language, OrderRecord, PageId, UserProfile, WalletOverview } from '../types';

function formatServerDate(value: string, mode: 'date' | 'datetime' = 'date'): string {
  const normalized = value.includes('T') || value.endsWith('Z') ? value : `${value}Z`;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return value;
  return mode === 'datetime' ? parsed.toLocaleString() : parsed.toLocaleDateString();
}

interface DashboardPageProps {
  lang: Language;
  user: UserProfile | null;
  onUserUpdated: (user: UserProfile) => void;
  onSignOut: () => void;
  navigate: (page: PageId) => void;
}

export function DashboardPage({
  lang,
  user,
  onUserUpdated,
  onSignOut,
  navigate,
}: DashboardPageProps) {
  const t = copy[lang];
  const [tab, setTab] = useState<'orders' | 'wallet' | 'referrals'>('orders');
  const [overview, setOverview] = useState<WalletOverview | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshingOrderCode, setRefreshingOrderCode] = useState<string | null>(null);
  const [copiedRef, setCopiedRef] = useState(false);

  // Withdrawal form
  const [amountEtb, setAmountEtb] = useState('100');
  const [accountName, setAccountName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [withdrawError, setWithdrawError] = useState<string | null>(null);
  const [withdrawSuccess, setWithdrawSuccess] = useState<string | null>(null);
  const [submittingWithdraw, setSubmittingWithdraw] = useState(false);

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [walletRes, ordersRes] = await Promise.all([
        apiRequest<WalletOverview>('/api/wallet/overview', { requireFirebaseAuth: true }),
        apiRequest<{ orders: OrderRecord[] }>('/api/orders/my', { requireFirebaseAuth: true }),
      ]);
      setOverview(walletRes);
      setOrders(ordersRes.orders);
      onUserUpdated(walletRes.user);
    } catch {
      // Errors handled gracefully by empty state
    } finally {
      setLoading(false);
    }
  }, [user?.uid, onUserUpdated]);

  const refreshOrderStatus = async (orderCode: string) => {
    if (!user) return;
    setRefreshingOrderCode(orderCode);
    try {
      const res = await apiRequest<{ order: OrderRecord }>(
        `/api/orders/${encodeURIComponent(orderCode)}/status?recheck=1`,
        { requireFirebaseAuth: true }
      );
      setOrders((prev) => prev.map((o) => (o.orderCode === orderCode ? res.order : o)));
      if (res.order.status === 'verified') {
        await loadData();
      }
    } catch {
      // Ignore transient poll errors
    } finally {
      setRefreshingOrderCode(null);
    }
  };

  useEffect(() => {
    if (user?.uid) {
      loadData();
    }
  }, [user?.uid, loadData]);

  if (!user) {
    return (
      <section className="max-w-lg mx-auto px-4 sm:px-6 py-16 text-center space-y-5">
        <div className="bg-white border border-stone-200 rounded-xl p-8 space-y-4">
          <Wallet className="w-8 h-8 mx-auto text-[#9A6914]" />
          <h1 className="font-display text-3xl font-semibold text-[#161A17]">{t.dashboard.title}</h1>
          <p className="text-sm text-stone-600">{t.checkout.authRequiredBody}</p>
          <button
            type="button"
            onClick={() => navigate('auth')}
            className="px-6 py-3 rounded-lg bg-[#9A6914] text-white text-sm font-medium hover:bg-[#7C530E] cursor-pointer min-h-[44px]"
          >
            {t.checkout.goToAuth}
          </button>
        </div>
      </section>
    );
  }

  const activeUser = overview?.user || user;
  const referralUrl = `${window.location.origin}/?ref=${encodeURIComponent(activeUser.referralCode)}`;

  const handleCopyReferral = async () => {
    try {
      await navigator.clipboard.writeText(referralUrl);
      setCopiedRef(true);
      setTimeout(() => setCopiedRef(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleWithdrawalSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setWithdrawError(null);
    setWithdrawSuccess(null);
    setSubmittingWithdraw(true);
    try {
      await apiRequest('/api/withdrawals', {
        method: 'POST',
        requireFirebaseAuth: true,
        body: {
          amountEtb: Number(amountEtb),
          payoutMethod: 'telebirr',
          accountName,
          accountNumber,
          bankName: '',
        },
      });
      setWithdrawSuccess(
        lang === 'am'
          ? 'የገንዘብ ማውጫ ጥያቄዎ ለአስተዳዳሪ ግምገማ ተልኳል። ከተረጋገጠ በኋላ በ1 ሰዓት ውስጥ ገንዘቡ ይላካል።'
          : 'Withdrawal request sent to admin review. Approved funds are sent to your account within 1 hour.'
      );
      setAccountNumber('');
      await loadData();
    } catch (err) {
      setWithdrawError(err instanceof Error ? err.message : 'Withdrawal failed.');
    } finally {
      setSubmittingWithdraw(false);
    }
  };

  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-stone-200 pb-6">
        <div className="space-y-1">
          <p className="text-xs text-stone-500 font-mono">
            {activeUser.fullName} · {activeUser.phone || activeUser.email}
          </p>
          <h1 className="font-display text-4xl font-semibold text-[#161A17]">{t.dashboard.title}</h1>
          <p className="text-sm text-stone-600">{t.dashboard.subtitle}</p>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-stone-300 bg-white text-sm font-medium text-stone-700 hover:bg-stone-50 cursor-pointer self-start sm:self-auto min-h-[44px]"
        >
          <LogOut className="w-4 h-4" />
          <span>{t.dashboard.signOut}</span>
        </button>
      </div>

      {/* Top Summary Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-2">
          <p className="text-xs font-medium text-stone-500">{t.dashboard.walletBalance}</p>
          <p className="font-mono tabular-nums text-3xl font-semibold text-[#9A6914]">
            {activeUser.walletBalanceEtb.toLocaleString()} {t.packages.etb}
          </p>
        </div>

        <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-2">
          <p className="text-xs font-medium text-stone-500">{t.dashboard.purchaseStatusLabel}</p>
          <div className="flex items-center gap-2 pt-1">
            {activeUser.hasPurchasedPackage ? (
              <>
                <Unlock className="w-4 h-4 text-[#9A6914] shrink-0" />
                <span className="text-sm font-medium text-[#9A6914]">{t.dashboard.unlocked}</span>
              </>
            ) : (
              <>
                <Lock className="w-4 h-4 text-amber-700 shrink-0" />
                <span className="text-sm font-medium text-amber-800">{t.dashboard.locked}</span>
              </>
            )}
          </div>
        </div>

        <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-2">
          <p className="text-xs font-medium text-stone-500">{t.dashboard.referralLinkLabel}</p>
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-sm font-semibold text-[#161A17] truncate">
              {activeUser.referralCode}
            </span>
            <button
              type="button"
              onClick={handleCopyReferral}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#9A6914] text-white text-xs font-medium hover:bg-[#7C530E] cursor-pointer shrink-0 min-h-[36px]"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copiedRef ? t.checkout.copied : t.dashboard.copyLink}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Section Tabs */}
      <div className="flex items-center gap-1 p-1 bg-stone-100 rounded-lg w-full sm:w-fit overflow-x-auto">
        {(
          [
            ['orders', t.dashboard.tabs.orders],
            ['wallet', t.dashboard.tabs.wallet],
            ['referrals', t.dashboard.tabs.referrals],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-4 py-2 rounded-md text-xs sm:text-sm font-medium whitespace-nowrap transition-colors cursor-pointer min-h-[40px] ${
              tab === id ? 'bg-white text-[#161A17] shadow-sm' : 'text-stone-600 hover:text-[#161A17]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading && !overview ? (
        <div className="bg-white border border-stone-200 rounded-xl p-8 text-sm text-stone-500">
          Loading account data...
        </div>
      ) : null}

      {/* ORDERS TAB */}
      {tab === 'orders' && (
        <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
          {orders.length === 0 ? (
            <div className="p-8 text-center space-y-3">
              <p className="text-sm text-stone-600">
                {lang === 'am' ? 'እስካሁን ምንም ትዕዛዝ አላስገቡም።' : 'You have not placed any package orders yet.'}
              </p>
              <button
                type="button"
                onClick={() => navigate('packages')}
                className="px-5 py-2.5 rounded-lg bg-[#9A6914] text-white text-sm font-medium cursor-pointer min-h-[44px]"
              >
                {t.hero.ctaPrimary}
              </button>
            </div>
          ) : (
            <div className="divide-y divide-stone-200">
              {orders.map((order) => (
                <div key={order.id} className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
                      <span className="font-mono font-semibold text-[#161A17]">{order.orderCode}</span>
                      <span>·</span>
                      <span>{order.verificationDetails?.observedBankName || order.paymentMethod.toUpperCase()}</span>
                      {order.verificationDetails?.observedReference && (
                        <>
                          <span>·</span>
                          <span className="font-mono">{order.verificationDetails.observedReference}</span>
                        </>
                      )}
                      {order.verificationDetails?.observedPayerName && (
                        <>
                          <span>·</span>
                          <span>{order.verificationDetails.observedPayerName}</span>
                        </>
                      )}
                      <span>·</span>
                      <span>{formatServerDate(order.createdAt, 'date')}</span>
                    </div>
                    <p className="font-medium text-base text-[#161A17]">{order.packageName}</p>
                    <p className="text-xs font-mono text-stone-500 truncate">{order.transactionLink}</p>
                    {order.adminNote && <p className="text-xs text-stone-600">{order.adminNote}</p>}
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                    <span className="font-mono tabular-nums text-base font-semibold text-[#161A17]">
                      {order.amountEtb.toLocaleString()} {t.packages.etb}
                    </span>
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                          order.status === 'verified'
                            ? 'text-[#9A6914]'
                            : order.status === 'pending_review'
                              ? 'text-amber-800'
                              : 'text-red-800'
                        }`}
                      >
                        {order.status === 'verified' ? (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        ) : order.status === 'pending_review' ? (
                          <Clock className="w-3.5 h-3.5" />
                        ) : (
                          <XCircle className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {order.status === 'verified'
                            ? t.checkout.statusVerified
                            : order.status === 'pending_review'
                              ? t.checkout.statusPendingReview
                              : t.checkout.statusRejected}
                        </span>
                      </span>

                      {order.status === 'pending_review' && (
                        <button
                          type="button"
                          onClick={() => refreshOrderStatus(order.orderCode)}
                          disabled={refreshingOrderCode === order.orderCode}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-stone-300 text-xs font-medium text-[#161A17] hover:bg-stone-50 cursor-pointer whitespace-nowrap"
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${
                              refreshingOrderCode === order.orderCode ? 'animate-spin' : ''
                            }`}
                          />
                          <span>{t.checkout.refreshStatus}</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* WALLET & WITHDRAW TAB */}
      {tab === 'wallet' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Withdrawal Request Form */}
          <div className="lg:col-span-5 bg-white border border-stone-200 rounded-xl p-6 space-y-5">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-[#161A17]">{t.dashboard.withdrawTitle}</h2>
              <p className="text-xs text-stone-600 leading-relaxed">{t.dashboard.withdrawSlaNote}</p>
            </div>

            {!activeUser.hasPurchasedPackage && (
              <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
                {t.dashboard.withdrawLockedNotice}
              </div>
            )}

            <form onSubmit={handleWithdrawalSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-[#161A17]">{t.dashboard.amountLabel}</label>
                <input
                  type="number"
                  min={100}
                  step={1}
                  required
                  disabled={!activeUser.hasPurchasedPackage}
                  value={amountEtb}
                  onChange={(e) => setAmountEtb(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 font-mono tabular-nums text-sm focus:outline-none focus:ring-2 focus:ring-[#9A6914] disabled:bg-stone-100"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-[#161A17]">{t.dashboard.accountNumberLabel}</label>
                <input
                  type="text"
                  required
                  disabled={!activeUser.hasPurchasedPackage}
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value)}
                  placeholder="09..."
                  className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#9A6914] disabled:bg-stone-100"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-[#161A17]">{t.dashboard.accountNameLabel}</label>
                <input
                  type="text"
                  required
                  disabled={!activeUser.hasPurchasedPackage}
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#9A6914] disabled:bg-stone-100"
                />
              </div>

              {withdrawError && (
                <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-xs">
                  {withdrawError}
                </div>
              )}
              {withdrawSuccess && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                  {withdrawSuccess}
                </div>
              )}

              <button
                type="submit"
                disabled={!activeUser.hasPurchasedPackage || submittingWithdraw}
                className="w-full py-3 px-4 rounded-lg bg-[#9A6914] text-white text-sm font-medium hover:bg-[#7C530E] disabled:opacity-50 transition-colors cursor-pointer min-h-[44px]"
              >
                {t.dashboard.submitWithdraw}
              </button>
            </form>
          </div>

          {/* Daily Awards, Ledger & Withdrawal History */}
          <div className="lg:col-span-7 space-y-6">
            <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-stone-200">
                <h2 className="text-base font-semibold text-[#161A17]">{t.dashboard.dailyAwardsTitle}</h2>
              </div>
              {(overview?.dailyAwards || []).length === 0 ? (
                <p className="p-6 text-sm text-stone-500">{t.dashboard.dailyAwardsEmpty}</p>
              ) : (
                <div className="divide-y divide-stone-100">
                  {overview!.dailyAwards!.map((award) => (
                    <div key={award.id} className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <p className="text-sm font-medium text-[#161A17]">
                          {lang === 'am' ? award.packageNameAm : award.packageNameEn} ·{' '}
                          <span className="font-mono text-xs text-stone-500">{award.orderCode}</span>
                        </p>
                        <p className="text-xs text-stone-500">
                          {t.dashboard.dailyAwardsDaysLabel}: <span className="font-mono text-[#161A17]">{award.daysCredited}</span> ·{' '}
                          {t.dashboard.dailyAwardsTotalLabel}:{' '}
                          <span className="font-mono text-[#161A17]">
                            {award.totalCreditedEtb.toLocaleString()} {t.packages.etb}
                          </span>
                        </p>
                        {award.nextCreditAt && (
                          <p className="text-xs text-stone-500">
                            {t.dashboard.dailyAwardsNextLabel}: {formatServerDate(award.nextCreditAt, 'datetime')}
                          </p>
                        )}
                      </div>
                      <div className="text-left sm:text-right shrink-0">
                        <p className="font-mono tabular-nums text-sm font-semibold text-[#9A6914]">
                          +{award.dailyAmountEtb.toLocaleString()} {t.packages.etb} {t.packages.perDay}
                        </p>
                        <p className="text-xs capitalize text-stone-500">{award.status}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-stone-200">
                <h2 className="text-base font-semibold text-[#161A17]">{t.dashboard.ledgerTitle}</h2>
              </div>
              <div className="divide-y divide-stone-100">
                {(overview?.ledger || []).map((entry) => (
                  <div key={entry.id} className="px-6 py-3.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm text-[#161A17] truncate">{entry.description}</p>
                      <p className="text-xs text-stone-500">
                        {entry.entryType} · {formatServerDate(entry.createdAt, 'datetime')}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p
                        className={`font-mono tabular-nums text-sm font-semibold ${
                          entry.changeEtb >= 0 ? 'text-[#9A6914]' : 'text-stone-800'
                        }`}
                      >
                        {entry.changeEtb >= 0 ? `+${entry.changeEtb}` : entry.changeEtb} ETB
                      </p>
                      <p className="font-mono tabular-nums text-xs text-stone-500">
                        Bal: {entry.balanceAfterEtb} ETB
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-stone-200">
                <h2 className="text-base font-semibold text-[#161A17]">{t.dashboard.withdrawHistoryTitle}</h2>
              </div>
              {(overview?.withdrawals || []).length === 0 ? (
                <p className="p-6 text-sm text-stone-500">
                  {lang === 'am' ? 'እስካሁን የገንዘብ ማውጫ ጥያቄ የለም።' : 'No withdrawal requests yet.'}
                </p>
              ) : (
                <div className="divide-y divide-stone-100">
                  {overview!.withdrawals.map((w) => (
                    <div key={w.id} className="px-6 py-4 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-medium text-[#161A17]">
                          Telebirr · {w.accountNumber}
                        </p>
                        <p className="text-xs text-stone-500">
                          {w.accountName} · {formatServerDate(w.createdAt, 'date')}
                        </p>
                        {w.status === 'pending' && (
                          <p className="text-xs text-stone-600 mt-0.5">
                            {lang === 'am'
                              ? 'ለአስተዳዳሪ ግምገማ ተልኳል · ከተረጋገጠ በ1 ሰዓት ውስጥ ይላካል'
                              : 'Under admin review · Money sent within 1 hour of approval'}
                          </p>
                        )}
                        {w.adminNote && <p className="text-xs text-stone-600 mt-0.5">{w.adminNote}</p>}
                      </div>
                      <div className="text-right">
                        <p className="font-mono tabular-nums text-sm font-semibold text-[#161A17]">
                          {w.amountEtb} ETB
                        </p>
                        <p
                          className={`text-xs font-semibold capitalize ${
                            w.status === 'approved'
                              ? 'text-[#9A6914]'
                              : w.status === 'pending'
                                ? 'text-amber-800'
                                : 'text-red-800'
                          }`}
                        >
                          {w.status === 'pending' ? 'Admin Review' : w.status}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* REFERRALS TAB */}
      {tab === 'referrals' && (
        <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
          <div className="px-6 py-5 border-b border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#9A6914]" />
              <h2 className="text-base font-semibold text-[#161A17]">{t.dashboard.invitedTitle}</h2>
            </div>
            <button
              type="button"
              onClick={handleCopyReferral}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9A6914] hover:underline cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span className="font-mono">{referralUrl}</span>
            </button>
          </div>

          {(overview?.invitedUsers || []).length === 0 ? (
            <div className="p-8 text-center text-sm text-stone-600">
              {lang === 'am'
                ? 'እስካሁን ማንም በሪፈራል ሊንክዎ አልተመዘገበም። ሊንክዎን ያጋሩ።'
                : 'No invited friends yet. Share your referral link to earn 40 ETB 24 hours after both you and your friend buy a package.'}
            </div>
          ) : (
            <div className="divide-y divide-stone-100">
              {overview!.invitedUsers.map((inv) => (
                <div key={inv.id} className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-[#161A17]">{inv.fullName}</p>
                    <p className="text-xs text-stone-500">
                      Joined {formatServerDate(inv.createdAt, 'date')}
                    </p>
                  </div>
                  <span
                    className={`text-xs font-semibold ${
                      inv.rewardStatus === 'credited'
                        ? 'text-[#9A6914]'
                        : inv.rewardStatus === 'pending_24h'
                          ? 'text-amber-800'
                          : 'text-stone-500'
                    }`}
                  >
                    {inv.rewardStatus === 'credited'
                      ? `+${inv.rewardAmountEtb} ETB Credited`
                      : inv.rewardStatus === 'pending_24h' && inv.eligibleAt
                        ? `+${inv.rewardAmountEtb} ETB unlocks ${formatServerDate(inv.eligibleAt, 'datetime')}`
                        : inv.rewardStatus === 'awaiting_inviter_purchase'
                          ? 'Buy a package to start 24h +40 ETB release'
                          : 'Awaiting friend’s package purchase'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
