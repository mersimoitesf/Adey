import { Check, Lock, Save, Shield, X } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../api';
import { copy } from '../i18n';
import type { AdminOverview, CompanyAccounts, Language, PackageItem } from '../types';

interface AdminPageProps {
  lang: Language;
  adminToken: string | null;
  sessionNotice?: string | null;
  onAdminAuthenticated: (token: string) => void;
  onPackagesChanged: () => void;
}

export function AdminPage({
  lang,
  adminToken,
  sessionNotice = null,
  onAdminAuthenticated,
  onPackagesChanged,
}: AdminPageProps) {
  const t = copy[lang];
  const [needsSetup, setNeedsSetup] = useState<boolean | null>(null);
  const [passcode, setPasscode] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  const [tab, setTab] = useState<'orders' | 'withdrawals' | 'packages' | 'accounts'>('orders');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  // Package edit state
  const [editingPkgs, setEditingPkgs] = useState<
    Record<
      number,
      {
        nameEn: string;
        nameAm: string;
        subtitleEn: string;
        subtitleAm: string;
        priceEtb: string;
        dailyRewardEtb: string;
        itemsEnText: string;
        itemsAmText: string;
        isActive: boolean;
      }
    >
  >({});

  // Company account edit state
  const [accountsForm, setAccountsForm] = useState<CompanyAccounts>({
    accountName: '',
    telebirr: '',
    cbe: '',
  });
  const [newAdminPasscode, setNewAdminPasscode] = useState('');

  const loadBootstrapStatus = useCallback(async () => {
    try {
      const res = await apiRequest<{ needsSetup: boolean; isAdminSession: boolean }>(
        '/api/admin/bootstrap-status',
        { token: adminToken }
      );
      setNeedsSetup(res.needsSetup);
    } catch {
      setNeedsSetup(false);
    }
  }, [adminToken]);

  const loadOverview = useCallback(async () => {
    if (!adminToken) return;
    setLoading(true);
    try {
      const data = await apiRequest<AdminOverview>('/api/admin/overview', { token: adminToken });
      setOverview(data);
      setAccountsForm(data.accounts);

      const pkgDrafts: typeof editingPkgs = {};
      data.packages.forEach((p: PackageItem) => {
        pkgDrafts[p.id] = {
          nameEn: p.nameEn,
          nameAm: p.nameAm,
          subtitleEn: p.subtitleEn,
          subtitleAm: p.subtitleAm,
          priceEtb: String(p.priceEtb),
          dailyRewardEtb: String(p.dailyRewardEtb ?? 0),
          itemsEnText: p.itemsEn.join('\n'),
          itemsAmText: p.itemsAm.join('\n'),
          isActive: p.isActive,
        };
      });
      setEditingPkgs(pkgDrafts);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to load admin console.');
    } finally {
      setLoading(false);
    }
  }, [adminToken]);

  useEffect(() => {
    loadBootstrapStatus();
  }, [loadBootstrapStatus]);

  useEffect(() => {
    if (adminToken) {
      loadOverview();
    }
  }, [adminToken, loadOverview]);

  const handleBootstrap = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    try {
      const res = await apiRequest<{ adminToken: string }>('/api/admin/bootstrap', {
        method: 'POST',
        body: { passcode },
      });
      setPasscode('');
      setNeedsSetup(false);
      onAdminAuthenticated(res.adminToken);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Setup failed.');
    }
  };

  const handleAdminLogin = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    try {
      const res = await apiRequest<{ adminToken: string }>('/api/admin/login', {
        method: 'POST',
        body: { passcode },
      });
      setPasscode('');
      onAdminAuthenticated(res.adminToken);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Login failed.');
    }
  };

  const handleOrderDecision = async (orderId: number, decision: 'approve' | 'reject') => {
    if (!adminToken) return;
    setActionMessage(null);
    try {
      await apiRequest(`/api/admin/orders/${orderId}/decision`, {
        method: 'POST',
        token: adminToken,
        body: { decision },
      });
      setActionMessage(`Order #${orderId} ${decision === 'approve' ? 'approved' : 'rejected'}.`);
      await loadOverview();
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleWithdrawalDecision = async (withdrawalId: number, decision: 'approve' | 'reject') => {
    if (!adminToken) return;
    setActionMessage(null);
    try {
      await apiRequest(`/api/admin/withdrawals/${withdrawalId}/decision`, {
        method: 'POST',
        token: adminToken,
        body: { decision },
      });
      setActionMessage(
        `Withdrawal #${withdrawalId} ${decision === 'approve' ? 'approved' : 'rejected and refunded'}.`
      );
      await loadOverview();
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleSavePackage = async (pkgId: number) => {
    if (!adminToken) return;
    const draft = editingPkgs[pkgId];
    if (!draft) return;
    setActionMessage(null);
    try {
      await apiRequest(`/api/admin/packages/${pkgId}`, {
        method: 'PUT',
        token: adminToken,
        body: {
          nameEn: draft.nameEn,
          nameAm: draft.nameAm,
          subtitleEn: draft.subtitleEn,
          subtitleAm: draft.subtitleAm,
          priceEtb: Number(draft.priceEtb),
          dailyRewardEtb: Number(draft.dailyRewardEtb),
          itemsEn: draft.itemsEnText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          itemsAm: draft.itemsAmText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          isActive: draft.isActive,
        },
      });
      setActionMessage(`Saved package changes.`);
      onPackagesChanged();
      await loadOverview();
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : 'Failed to save package.');
    }
  };

  const handleSaveAccounts = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setActionMessage(null);
    try {
      await apiRequest('/api/admin/settings/accounts', {
        method: 'PUT',
        token: adminToken,
        body: {
          accountName: accountsForm.accountName,
          telebirr: accountsForm.telebirr,
        },
      });
      setActionMessage('Updated company Telebirr account.');
      await loadOverview();
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : 'Failed to update accounts.');
    }
  };

  const handleUpdatePasscode = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setActionMessage(null);
    try {
      await apiRequest('/api/admin/settings/passcode', {
        method: 'PUT',
        token: adminToken,
        body: { newPasscode: newAdminPasscode },
      });
      setNewAdminPasscode('');
      setActionMessage('Updated admin passcode.');
    } catch (err) {
      setActionMessage(err instanceof Error ? err.message : 'Failed to update admin passcode.');
    }
  };

  if (!adminToken) {
    return (
      <section className="max-w-md mx-auto px-4 sm:px-6 py-14">
        <div className="bg-white border border-stone-200 rounded-xl p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-2.5 text-[#9A6914]">
            {needsSetup ? <Shield className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
            <h1 className="font-display text-2xl font-semibold text-[#161A17]">
              {needsSetup ? t.admin.setupTitle : t.admin.loginTitle}
            </h1>
          </div>

          {needsSetup && <p className="text-sm text-stone-600">{t.admin.setupBody}</p>}

          {sessionNotice && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-xs leading-relaxed">
              {sessionNotice}
            </div>
          )}

          {authError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm">
              {authError}
            </div>
          )}

          <form onSubmit={needsSetup ? handleBootstrap : handleAdminLogin} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-sm font-medium text-[#161A17]">{t.admin.passcodeLabel}</label>
              <input
                type="password"
                required
                minLength={6}
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#9A6914]"
              />
            </div>
            <button
              type="submit"
              className="w-full py-3 px-4 rounded-lg bg-[#9A6914] text-white text-sm font-medium hover:bg-[#7C530E] cursor-pointer min-h-[44px]"
            >
              {needsSetup ? t.admin.claimBtn : t.admin.unlockBtn}
            </button>
          </form>
        </div>
      </section>
    );
  }

  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-8">
      <div className="border-b border-stone-200 pb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-4xl font-semibold text-[#161A17]">{t.admin.title}</h1>
          <p className="text-sm text-stone-600">{t.admin.subtitle}</p>
        </div>
        {overview && (
          <p className="text-xs font-mono text-stone-500">
            Tikur Pay Mode: {overview.verifierMode === 'live' ? 'Live API' : 'Mock Verifier'} · Session: 30 min
          </p>
        )}
      </div>

      {/* KPI Summary */}
      {overview && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[
            ['Users', overview.stats.totalUsers],
            ['Verified Orders', overview.stats.verifiedOrders],
            ['Pending Review', overview.stats.pendingReviewOrders],
            ['Pending Withdrawals', overview.stats.pendingWithdrawals],
            ['Revenue (ETB)', overview.stats.totalRevenueEtb.toLocaleString()],
          ].map(([label, val]) => (
            <div key={String(label)} className="bg-white border border-stone-200 rounded-xl p-4 space-y-1">
              <p className="text-xs text-stone-500">{label}</p>
              <p className="font-mono tabular-nums text-2xl font-semibold text-[#161A17]">{val}</p>
            </div>
          ))}
        </div>
      )}

      {actionMessage && (
        <div className="p-3.5 rounded-lg bg-stone-100 border border-stone-200 text-sm text-[#161A17]">
          {actionMessage}
        </div>
      )}

      {/* Admin Tabs */}
      <div className="flex items-center gap-1 p-1 bg-stone-100 rounded-lg w-full sm:w-fit overflow-x-auto">
        {(
          [
            ['orders', t.admin.tabs.orders],
            ['withdrawals', t.admin.tabs.withdrawals],
            ['packages', t.admin.tabs.packages],
            ['accounts', t.admin.tabs.accounts],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`px-4 py-2 rounded-md text-xs sm:text-sm font-medium whitespace-nowrap cursor-pointer min-h-[40px] ${
              tab === id ? 'bg-white text-[#161A17] shadow-sm' : 'text-stone-600 hover:text-[#161A17]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {loading && !overview ? <p className="text-sm text-stone-500">Loading...</p> : null}

      {/* ORDER REVIEWS */}
      {tab === 'orders' && overview && (
        <div className="bg-white border border-stone-200 rounded-xl divide-y divide-stone-200">
          {overview.orders.length === 0 ? (
            <p className="p-8 text-sm text-stone-500">No orders submitted yet.</p>
          ) : (
            overview.orders.map((order) => (
              <div key={order.id} className="p-5 sm:p-6 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500">
                      <span className="font-mono font-semibold text-[#161A17]">{order.orderCode}</span>
                      <span>·</span>
                      <span>{order.buyerName}</span>
                      <span>·</span>
                      <span className="font-mono">{order.buyerPhone}</span>
                    </div>
                    <p className="font-medium text-base text-[#161A17]">
                      {order.packageName} — <span className="font-mono">{order.amountEtb} ETB</span>
                    </p>
                    <p className="text-xs text-stone-600">
                      {order.verificationDetails?.observedBankName || order.paymentMethod.toUpperCase()}
                      {order.verificationDetails?.observedReference
                        ? ` · Ref: ${order.verificationDetails.observedReference}`
                        : ''}
                      {order.verificationDetails?.observedPayerName
                        ? ` · Payer: ${order.verificationDetails.observedPayerName}`
                        : ''}
                    </p>
                    <p className="text-xs font-mono text-stone-500 break-all">{order.transactionLink}</p>
                    {order.verificationDetails?.reason && (
                      <p className="text-xs text-stone-600">{order.verificationDetails.reason}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {order.status === 'pending_review' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleOrderDecision(order.id, 'approve')}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#9A6914] text-white text-xs font-medium hover:bg-[#7C530E] cursor-pointer min-h-[40px]"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{t.admin.approve}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOrderDecision(order.id, 'reject')}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-red-300 text-red-700 text-xs font-medium hover:bg-red-50 cursor-pointer min-h-[40px]"
                        >
                          <X className="w-3.5 h-3.5" />
                          <span>{t.admin.reject}</span>
                        </button>
                      </>
                    ) : (
                      <span
                        className={`text-xs font-semibold uppercase ${
                          order.status === 'verified' ? 'text-[#9A6914]' : 'text-red-800'
                        }`}
                      >
                        {order.status}
                      </span>
                    )}
                  </div>
                </div>

                {/* Tikur Pay Check Breakdown */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  {[
                    ['Status', order.verificationDetails?.checks?.statusOk],
                    ['Amount', order.verificationDetails?.checks?.amountOk],
                    ['Receiver', order.verificationDetails?.checks?.receiverOk],
                    ['Date', order.verificationDetails?.checks?.dateOk],
                  ].map(([k, ok]) => (
                    <div key={String(k)} className="px-3 py-2 rounded-lg bg-stone-50 border border-stone-200 flex justify-between">
                      <span className="text-stone-500">{k}</span>
                      <span className={ok ? 'text-[#9A6914] font-medium' : 'text-amber-800 font-medium'}>
                        {ok ? 'OK' : 'Flagged'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* WITHDRAWALS */}
      {tab === 'withdrawals' && overview && (
        <div className="bg-white border border-stone-200 rounded-xl divide-y divide-stone-200">
          {overview.withdrawals.length === 0 ? (
            <p className="p-8 text-sm text-stone-500">No withdrawal requests yet.</p>
          ) : (
            overview.withdrawals.map((w) => (
              <div key={w.id} className="p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs text-stone-500 font-mono">
                    {w.userName} · {w.userPhone}
                  </p>
                  <p className="font-medium text-base text-[#161A17]">
                    <span className="font-mono tabular-nums">{w.amountEtb} ETB</span> · Telebirr ({w.accountNumber})
                  </p>
                  <p className="text-xs text-stone-600">
                    Account Holder: {w.accountName}
                    {w.status === 'pending' ? ' · Payout within 1 hour of approval' : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {w.status === 'pending' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleWithdrawalDecision(w.id, 'approve')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#9A6914] text-white text-xs font-medium hover:bg-[#7C530E] cursor-pointer min-h-[40px]"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{t.admin.approve}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleWithdrawalDecision(w.id, 'reject')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-red-300 text-red-700 text-xs font-medium hover:bg-red-50 cursor-pointer min-h-[40px]"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>{t.admin.reject}</span>
                      </button>
                    </>
                  ) : (
                    <span
                      className={`text-xs font-semibold uppercase ${
                        w.status === 'approved' ? 'text-[#9A6914]' : 'text-red-800'
                      }`}
                    >
                      {w.status}
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* PACKAGES EDITOR */}
      {tab === 'packages' && overview && (
        <div className="space-y-6">
          {overview.packages.map((pkg) => {
            const draft = editingPkgs[pkg.id];
            if (!draft) return null;
            return (
              <div key={pkg.id} className="bg-white border border-stone-200 rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between border-b border-stone-100 pb-3">
                  <h2 className="font-display text-2xl font-semibold text-[#161A17]">
                    {draft.nameEn} ({pkg.slug})
                  </h2>
                  <button
                    type="button"
                    onClick={() => handleSavePackage(pkg.id)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#9A6914] text-white text-xs font-medium hover:bg-[#7C530E] cursor-pointer min-h-[40px]"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{t.admin.savePackage}</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-stone-600">Name (English)</label>
                    <input
                      type="text"
                      value={draft.nameEn}
                      onChange={(e) =>
                        setEditingPkgs((prev) => ({
                          ...prev,
                          [pkg.id]: { ...draft, nameEn: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-stone-600">Name (Amharic)</label>
                    <input
                      type="text"
                      value={draft.nameAm}
                      onChange={(e) =>
                        setEditingPkgs((prev) => ({
                          ...prev,
                          [pkg.id]: { ...draft, nameAm: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-stone-600">Price (ETB)</label>
                    <input
                      type="number"
                      min={1}
                      value={draft.priceEtb}
                      onChange={(e) =>
                        setEditingPkgs((prev) => ({
                          ...prev,
                          [pkg.id]: { ...draft, priceEtb: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 font-mono text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-stone-600">Daily Award (ETB / day)</label>
                    <input
                      type="number"
                      min={0}
                      value={draft.dailyRewardEtb}
                      onChange={(e) =>
                        setEditingPkgs((prev) => ({
                          ...prev,
                          [pkg.id]: { ...draft, dailyRewardEtb: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 font-mono text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-stone-600">Subtitle (English)</label>
                    <input
                      type="text"
                      value={draft.subtitleEn}
                      onChange={(e) =>
                        setEditingPkgs((prev) => ({
                          ...prev,
                          [pkg.id]: { ...draft, subtitleEn: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-stone-600">Subtitle (Amharic)</label>
                    <input
                      type="text"
                      value={draft.subtitleAm}
                      onChange={(e) =>
                        setEditingPkgs((prev) => ({
                          ...prev,
                          [pkg.id]: { ...draft, subtitleAm: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-stone-600">
                      Included Cosmetics — English (one per line)
                    </label>
                    <textarea
                      rows={5}
                      value={draft.itemsEnText}
                      onChange={(e) =>
                        setEditingPkgs((prev) => ({
                          ...prev,
                          [pkg.id]: { ...draft, itemsEnText: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-stone-600">
                      Included Cosmetics — Amharic (one per line)
                    </label>
                    <textarea
                      rows={5}
                      value={draft.itemsAmText}
                      onChange={(e) =>
                        setEditingPkgs((prev) => ({
                          ...prev,
                          [pkg.id]: { ...draft, itemsAmText: e.target.value },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-stone-300 text-sm"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* COMPANY ACCOUNTS, ADMIN PASSCODE & TIKUR PAY SECRETS STATUS */}
      {tab === 'accounts' && overview && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <div className="space-y-6">
            <form onSubmit={handleSaveAccounts} className="bg-white border border-stone-200 rounded-xl p-6 space-y-4">
              <h2 className="text-base font-semibold text-[#161A17]">Telebirr Receiving Account</h2>
              <div className="space-y-1">
                <label className="text-xs font-medium text-stone-600">Account Holder Name</label>
                <input
                  type="text"
                  required
                  value={accountsForm.accountName}
                  onChange={(e) => setAccountsForm((prev) => ({ ...prev, accountName: e.target.value }))}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium text-stone-600">Telebirr Number</label>
                <input
                  type="text"
                  required
                  value={accountsForm.telebirr}
                  onChange={(e) => setAccountsForm((prev) => ({ ...prev, telebirr: e.target.value }))}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 font-mono text-sm"
                />
              </div>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-lg bg-[#9A6914] text-white text-sm font-medium hover:bg-[#7C530E] cursor-pointer min-h-[44px]"
              >
                {t.admin.saveAccounts}
              </button>
            </form>

            <form onSubmit={handleUpdatePasscode} className="bg-white border border-stone-200 rounded-xl p-6 space-y-4">
              <h2 className="text-base font-semibold text-[#161A17]">Admin Passcode</h2>
              <p className="text-xs text-stone-600">
                Update the console passcode (min 6 characters) or manage <span className="font-mono">ADMIN_PASSCODE</span> in Secrets.
              </p>
              <div className="space-y-1">
                <label className="text-xs font-medium text-stone-600">New Admin Passcode</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={newAdminPasscode}
                  onChange={(e) => setNewAdminPasscode(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg border border-stone-300 text-sm"
                />
              </div>
              <button
                type="submit"
                className="px-5 py-2.5 rounded-lg bg-[#9A6914] text-white text-sm font-medium hover:bg-[#7C530E] cursor-pointer min-h-[44px]"
              >
                Save New Passcode
              </button>
            </form>
          </div>

          <div className="bg-white border border-stone-200 rounded-xl p-6 space-y-4">
            <h2 className="text-base font-semibold text-[#161A17]">Tikur Pay API Configuration Status</h2>
            <p className="text-xs text-stone-600 leading-relaxed">
              For security, API keys are not entered inside this webpage. Add{' '}
              <span className="font-mono text-[#161A17]">TIKUR_PAY_API_KEY</span> (and optionally{' '}
              <span className="font-mono text-[#161A17]">TIKUR_PAY_WEBHOOK_SECRET</span>) in the{' '}
              <strong>Google AI Studio Secrets / Settings</strong> panel outside the app preview to connect live
              to <span className="font-mono text-[#161A17]">https://tikurpays.et/api/verify</span>.
            </p>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between p-3 rounded-lg bg-stone-50 border border-stone-200">
                <span className="font-mono text-stone-600">TIKUR_PAY_API_KEY</span>
                <span className={overview.tikurPay?.hasApiKey ? 'text-[#9A6914] font-semibold' : 'text-stone-500'}>
                  {overview.tikurPay?.hasApiKey ? 'Configured in Secrets' : 'Not set (Mock Mode)'}
                </span>
              </div>
              <div className="flex items-center justify-between p-3 rounded-lg bg-stone-50 border border-stone-200">
                <span className="font-mono text-stone-600">TIKUR_PAY_API_URL</span>
                <span className={overview.tikurPay?.hasApiUrl ? 'text-[#9A6914] font-semibold' : 'text-stone-500'}>
                  {overview.tikurPay?.apiUrlHost || 'tikurpays.et/api/verify'}
                </span>
              </div>
              <div className="flex items-center justify-between p-3 rounded-lg bg-stone-50 border border-stone-200">
                <span className="font-mono text-stone-600">TIKUR_PAY_WEBHOOK_SECRET</span>
                <span className={overview.tikurPay?.hasWebhookSecret ? 'text-[#9A6914] font-semibold' : 'text-stone-500'}>
                  {overview.tikurPay?.hasWebhookSecret ? 'Configured in Secrets' : 'Optional (for async webhooks)'}
                </span>
              </div>
              <div className="flex items-center justify-between p-3 rounded-lg bg-stone-50 border border-stone-200">
                <span className="font-mono text-stone-600">Webhook Endpoint</span>
                <span className="font-mono text-[#161A17]">/api/webhooks/tikurpay</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
