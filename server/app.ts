import crypto from 'node:crypto';
import express, { type Express, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import {
  claimInitialAdminPasscodeHash,
  createOrderRecord,
  createWithdrawalRequest,
  decideWithdrawalById,
  findOrderByTransactionRef,
  getActivePackageById,
  getActivePackages,
  getAdminOverviewData,
  getCompanyAccounts,
  getOrderByCode,
  getOrderById,
  getOrderForUserByCode,
  getOrdersForFirebaseUid,
  getStoredAdminPasscodeHash,
  getWalletOverviewForUser,
  processDueDailyAwards,
  processMatureReferralRewards,
  rejectOrderById,
  saveCompanyAccounts,
  settleVerifiedOrderTx,
  updateAdminPasscodeHash,
  updateOrderVerification,
  updatePackageById,
} from '../src/db/store.ts';
import { DomainError, getOrCreateUser, getUserByUid, updateUserProfile } from '../src/db/users.ts';
import { requireAuth, type AuthRequest } from '../src/middleware/auth.ts';
import {
  SESSION_TTL_SECONDS,
  canonicalizeTransactionRef,
  generateOrderCode,
  hashPassword,
  normalizeEthiopianPhone,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
  type AuthTokenPayload,
} from './security.ts';
import {
  getTikurPayDiagnostics,
  getVerifierMode,
  normalizeTikurPayPayload,
  verifyTikurPayWebhookSignature,
  verifyWithTikurPay,
} from './tikurPay.ts';

declare global {
  namespace Express {
    interface Request {
      auth?: AuthTokenPayload;
      rawBody?: string;
    }
  }
}

function wrap(
  fn: (req: AuthRequest, res: Response, next: NextFunction) => Promise<void> | void
): RequestHandler {
  return (req, res, next) => {
    Promise.resolve(fn(req as AuthRequest, res, next)).catch(next);
  };
}

const loginFailureTracker = new Map<string, number[]>();

function isRateLimitedLogin(key: string, maxFailures = 10, windowMs = 15 * 60 * 1000): boolean {
  const now = Date.now();
  const timestamps = (loginFailureTracker.get(key) || []).filter((ts) => now - ts < windowMs);
  loginFailureTracker.set(key, timestamps);
  return timestamps.length >= maxFailures;
}

function recordLoginFailure(key: string): void {
  const now = Date.now();
  const timestamps = (loginFailureTracker.get(key) || []).filter((ts) => now - ts < 15 * 60 * 1000);
  timestamps.push(now);
  loginFailureTracker.set(key, timestamps);
}

function clearLoginFailures(key: string): void {
  loginFailureTracker.delete(key);
}

function authenticateAdminOptional(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    const payload = verifySessionToken(token);
    if (payload && payload.role === 'admin') {
      req.auth = payload;
    }
  }
  next();
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Admin authentication required.' });
    return;
  }
  const payload = verifySessionToken(header.slice(7).trim());
  if (!payload || payload.role !== 'admin') {
    res.status(403).json({ error: 'Admin privileges required.' });
    return;
  }
  req.auth = payload;
  next();
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function serializePackage(row: {
  id: number;
  slug: string;
  nameEn: string;
  nameAm: string;
  subtitleEn: string;
  subtitleAm: string;
  priceEtb: number;
  dailyRewardEtb: number;
  itemsEn: string;
  itemsAm: string;
  imageUrl: string;
  isActive: number;
  sortOrder: number;
}) {
  return {
    id: row.id,
    slug: row.slug,
    nameEn: row.nameEn,
    nameAm: row.nameAm,
    subtitleEn: row.subtitleEn,
    subtitleAm: row.subtitleAm,
    priceEtb: row.priceEtb,
    dailyRewardEtb: row.dailyRewardEtb,
    itemsEn: JSON.parse(row.itemsEn || '[]') as string[],
    itemsAm: JSON.parse(row.itemsAm || '[]') as string[],
    imageUrl: row.imageUrl,
    isActive: Boolean(row.isActive),
    sortOrder: row.sortOrder,
  };
}

function serializeUser(row: {
  id: number;
  uid: string;
  email: string;
  phone: string | null;
  fullName: string;
  role: string;
  referralCode: string;
  referredByUserId: number | null;
  hasPurchasedPackage: number;
  walletBalanceEtb: number;
  createdAt: Date;
}) {
  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    phone: row.phone,
    fullName: row.fullName,
    role: row.role === 'admin' ? ('admin' as const) : ('customer' as const),
    referralCode: row.referralCode,
    referredByUserId: row.referredByUserId ?? null,
    hasPurchasedPackage: Boolean(row.hasPurchasedPackage),
    walletBalanceEtb: row.walletBalanceEtb,
    createdAt: toIso(row.createdAt) || new Date().toISOString(),
  };
}

function isEnvAdminConfigured(): boolean {
  return Boolean(process.env['ADMIN_PASSCODE'] && process.env['ADMIN_PASSCODE'].trim().length > 0);
}

function getAllowedOrigins(): Set<string> {
  const origins = new Set<string>([
    'https://third-burner-64flp.firebaseapp.com',
    'https://third-burner-64flp.web.app',
    'https://adey1.vercel.app',
  ]);

  const addOrigin = (raw: string | undefined) => {
    if (!raw) return;
    try {
      const parsed = new URL(raw.trim());
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        origins.add(parsed.origin);
      }
    } catch {
      // Ignore malformed origin values
    }
  };

  addOrigin(process.env['APP_URL']);
  const extra = process.env['ALLOWED_ORIGINS'] || '';
  for (const item of extra.split(',')) {
    addOrigin(item);
  }

  if (process.env['NODE_ENV'] !== 'production') {
    origins.add('http://localhost:3000');
    origins.add('http://127.0.0.1:3000');
  }

  return origins;
}

export function createApp(): Express {
  const app = express();
  app.set('trust proxy', 1);

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    const requestOrigin = req.headers.origin;
    if (requestOrigin && getAllowedOrigins().has(requestOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', requestOrigin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
      res.setHeader('Access-Control-Max-Age', '86400');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }

    next();
  });

  app.use(
    express.json({
      limit: '256kb',
      verify: (req, _res, buf) => {
        (req as Request & { rawBody?: string }).rawBody = buf.toString('utf8');
      },
    })
  );

  // Health & Public Storefront Data (zero DB startup probes)
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      verifierMode: getVerifierMode(),
      tikurPay: getTikurPayDiagnostics(),
      sessionTtlSeconds: SESSION_TTL_SECONDS,
    });
  });

  app.get(
    '/api/packages',
    wrap(async (_req, res) => {
      const rows = await getActivePackages();
      res.json({ packages: rows.map(serializePackage) });
    })
  );

  app.get(
    '/api/config/payment',
    wrap(async (_req, res) => {
      res.json({
        accounts: await getCompanyAccounts(),
        verifierMode: getVerifierMode(),
        tikurPay: getTikurPayDiagnostics(),
        sessionTtlSeconds: SESSION_TTL_SECONDS,
      });
    })
  );

  // Firebase Auth User Sync & Profile
  app.post(
    '/api/auth/sync',
    requireAuth,
    wrap(async (req, res) => {
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const displayName = String(req.body?.fullName || req.user!.name || '').trim();
      const rawPhone = String(req.body?.phone || '').trim();
      const referralCodeInput = String(req.body?.referralCode || '').trim().toUpperCase();

      let normalizedPhone: string | null | undefined = undefined;
      if (rawPhone) {
        const parsed = normalizeEthiopianPhone(rawPhone);
        if (!parsed) {
          res.status(400).json({
            error: 'Enter a valid Ethiopian mobile number (e.g. 0911223344 or +251911223344).',
          });
          return;
        }
        normalizedPhone = parsed;
      }

      const synced = await getOrCreateUser({
        uid,
        email,
        fullName: displayName || undefined,
        phone: normalizedPhone,
        referralCodeInput: referralCodeInput || undefined,
      });

      const finalUser =
        normalizedPhone !== undefined || displayName
          ? await updateUserProfile(uid, {
              fullName: displayName || undefined,
              phone: normalizedPhone,
            })
          : synced;

      await processMatureReferralRewards();
      await processDueDailyAwards(finalUser.id);
      const refreshed = (await getUserByUid(uid)) || finalUser;

      res.json({
        sessionExpiresInSeconds: SESSION_TTL_SECONDS,
        user: serializeUser(refreshed),
      });
    })
  );

  app.get(
    '/api/auth/me',
    requireAuth,
    wrap(async (req, res) => {
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const user = await getOrCreateUser({
        uid,
        email,
        fullName: req.user!.name,
      });
      await processMatureReferralRewards();
      await processDueDailyAwards(user.id);
      const refreshed = (await getUserByUid(uid)) || user;
      res.json({ user: serializeUser(refreshed) });
    })
  );

  app.put(
    '/api/auth/profile',
    requireAuth,
    wrap(async (req, res) => {
      const uid = req.user!.uid;
      const fullName = String(req.body?.fullName || '').trim();
      const rawPhone = String(req.body?.phone || '').trim();

      let phone: string | null | undefined = undefined;
      if (rawPhone) {
        const parsed = normalizeEthiopianPhone(rawPhone);
        if (!parsed) {
          res.status(400).json({
            error: 'Enter a valid Ethiopian mobile number (e.g. 0911223344 or +251911223344).',
          });
          return;
        }
        phone = parsed;
      }

      await getOrCreateUser({
        uid,
        email: req.user!.email ?? '',
        fullName: req.user!.name,
      });

      const updated = await updateUserProfile(uid, {
        fullName: fullName || undefined,
        phone,
      });

      res.json({ user: serializeUser(updated) });
    })
  );

  // Orders & Tikur Pay Checkout (Telebirr only)
  app.post(
    '/api/orders/checkout',
    requireAuth,
    wrap(async (req, res) => {
      const uid = req.user!.uid;
      const email = req.user!.email ?? '';
      const user = await getOrCreateUser({ uid, email, fullName: req.user!.name });

      const packageId = Number(req.body?.packageId);
      const transactionLink = String(req.body?.transactionLink || '').trim();

      if (!Number.isInteger(packageId) || packageId <= 0) {
        res.status(400).json({ error: 'Please select a valid package.' });
        return;
      }

      const canonical = canonicalizeTransactionRef(transactionLink);
      if (!canonical.valid) {
        res.status(400).json({ error: canonical.reason || 'Invalid transaction link.' });
        return;
      }

      const pkg = await getActivePackageById(packageId);
      if (!pkg) {
        res.status(404).json({ error: 'Selected package is unavailable.' });
        return;
      }

      const existingTx = await findOrderByTransactionRef(canonical.ref);
      if (existingTx) {
        res.status(409).json({
          error: `This transaction link has already been used (Order ${existingTx.orderCode}). Each transaction can only be used once.`,
        });
        return;
      }

      const orderCode = generateOrderCode();
      const detectedChannel = 'telebirr';
      const accounts = await getCompanyAccounts();
      const verification = await verifyWithTikurPay({
        transactionLink,
        expectedAmountEtb: pkg.priceEtb,
        accounts,
        paymentMethod: detectedChannel,
        orderCode,
      });

      const createdOrder = await createOrderRecord({
        orderCode,
        userId: user.id,
        packageId: pkg.id,
        packageNameSnapshot: `${pkg.nameEn} (${pkg.priceEtb} ETB)`,
        amountEtb: pkg.priceEtb,
        paymentMethod: detectedChannel,
        transactionLink,
        transactionRef: canonical.ref,
        verificationProvider: verification.provider,
        verificationDetails: JSON.stringify(verification),
      });

      let referralScheduled = false;
      if (verification.outcome === 'verified') {
        const settlement = await settleVerifiedOrderTx(
          createdOrder.id,
          null,
          'Auto-verified via Tikur Pay check'
        );
        referralScheduled = settlement.referralScheduled;
      }

      const refreshedOrder = (await getOrderById(createdOrder.id)) || createdOrder;
      const updatedUser = (await getUserByUid(uid)) || user;

      res.status(201).json({
        order: {
          id: refreshedOrder.id,
          orderCode: refreshedOrder.orderCode,
          packageId: refreshedOrder.packageId,
          packageName: refreshedOrder.packageNameSnapshot,
          amountEtb: refreshedOrder.amountEtb,
          paymentMethod: refreshedOrder.paymentMethod,
          transactionLink: refreshedOrder.transactionLink,
          status: refreshedOrder.status,
          verificationProvider: refreshedOrder.verificationProvider,
          verificationDetails: JSON.parse(refreshedOrder.verificationDetails),
          createdAt: toIso(refreshedOrder.createdAt),
          verifiedAt: toIso(refreshedOrder.verifiedAt),
        },
        referralScheduledForInviter: referralScheduled,
        user: serializeUser(updatedUser),
      });
    })
  );

  app.get(
    '/api/orders/my',
    requireAuth,
    wrap(async (req, res) => {
      const uid = req.user!.uid;
      await getOrCreateUser({ uid, email: req.user!.email ?? '', fullName: req.user!.name });
      const rows = await getOrdersForFirebaseUid(uid);

      res.json({
        orders: rows.map((row) => ({
          id: row.id,
          orderCode: row.orderCode,
          packageId: row.packageId,
          packageName: row.packageNameSnapshot,
          amountEtb: row.amountEtb,
          paymentMethod: row.paymentMethod,
          transactionLink: row.transactionLink,
          status: row.status,
          verificationProvider: row.verificationProvider,
          verificationDetails: JSON.parse(row.verificationDetails || '{}'),
          adminNote: row.adminNote,
          createdAt: toIso(row.createdAt),
          verifiedAt: toIso(row.verifiedAt),
        })),
      });
    })
  );

  app.get(
    '/api/orders/:orderCode/status',
    requireAuth,
    wrap(async (req, res) => {
      const uid = req.user!.uid;
      const orderCode = String(req.params.orderCode || '').trim().toUpperCase();
      let row = await getOrderForUserByCode(uid, orderCode);

      if (!row) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      if (row.status === 'pending_review' && req.query.recheck === '1' && getVerifierMode() === 'live') {
        const accounts = await getCompanyAccounts();
        const verification = await verifyWithTikurPay({
          transactionLink: row.transactionLink,
          expectedAmountEtb: row.amountEtb,
          accounts,
          paymentMethod: row.paymentMethod,
          orderCode: row.orderCode,
        });

        await updateOrderVerification(row.id, JSON.stringify(verification), verification.provider);

        if (verification.outcome === 'verified') {
          await settleVerifiedOrderTx(row.id, null, 'Auto-verified via Tikur PAY recheck');
        }

        row = (await getOrderForUserByCode(uid, orderCode))!;
      }

      await processMatureReferralRewards();
      await processDueDailyAwards();

      res.json({
        order: {
          id: row.id,
          orderCode: row.orderCode,
          packageId: row.packageId,
          packageName: row.packageNameSnapshot,
          amountEtb: row.amountEtb,
          paymentMethod: row.paymentMethod,
          transactionLink: row.transactionLink,
          status: row.status,
          verificationProvider: row.verificationProvider,
          verificationDetails: JSON.parse(row.verificationDetails || '{}'),
          adminNote: row.adminNote,
          createdAt: toIso(row.createdAt),
          verifiedAt: toIso(row.verifiedAt),
        },
      });
    })
  );

  // Tikur PAY Asynchronous Webhook (HMAC-SHA256 verified)
  app.post(
    '/api/webhooks/tikurpay',
    wrap(async (req, res) => {
      const signature = String(
        req.headers['x-tikurpay-signature'] || req.headers['x-signature'] || ''
      );
      const rawBody = req.rawBody || JSON.stringify(req.body || {});

      if (!verifyTikurPayWebhookSignature(rawBody, signature)) {
        res.status(401).json({ error: 'Invalid webhook signature.' });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const orderCode = String(body.paymentNumber || body.payment_number || body.orderCode || '')
        .trim()
        .toUpperCase();

      if (!orderCode) {
        res.status(400).json({ error: 'paymentNumber is required.' });
        return;
      }

      const order = await getOrderByCode(orderCode);
      if (!order) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }

      if (order.status === 'verified') {
        res.json({ ok: true, status: 'verified' });
        return;
      }

      const accounts = await getCompanyAccounts();
      const verification = normalizeTikurPayPayload(
        body,
        order.amountEtb,
        accounts,
        order.paymentMethod
      );

      await updateOrderVerification(order.id, JSON.stringify(verification), 'tikur_pay');

      if (verification.outcome === 'verified') {
        await settleVerifiedOrderTx(order.id, null, 'Verified via Tikur PAY webhook');
        res.json({ ok: true, status: 'verified' });
        return;
      }

      res.json({ ok: true, status: order.status });
    })
  );

  // User Dashboard: Wallet, Ledger, Referrals, Withdrawals
  app.get(
    '/api/wallet/overview',
    requireAuth,
    wrap(async (req, res) => {
      const uid = req.user!.uid;
      const synced = await getOrCreateUser({
        uid,
        email: req.user!.email ?? '',
        fullName: req.user!.name,
      });

      await processMatureReferralRewards();
      await processDueDailyAwards(synced.id);
      const user = (await getUserByUid(uid)) || synced;
      const inviterHasPurchased = Boolean(user.hasPurchasedPackage);
      const { ledger, withdrawals: userWithdrawals, invitedUsers, dailyAwards } =
        await getWalletOverviewForUser(user.id);

      res.json({
        user: serializeUser(user),
        dailyAwards: dailyAwards.map((d) => ({
          id: d.id,
          orderCode: d.orderCode,
          packageNameEn: d.packageNameEn,
          packageNameAm: d.packageNameAm,
          dailyAmountEtb: d.dailyAmountEtb,
          daysCredited: d.daysCredited,
          totalCreditedEtb: d.totalCreditedEtb,
          nextCreditAt: toIso(d.nextCreditAt),
          lastCreditedAt: toIso(d.lastCreditedAt),
          status: d.status,
        })),
        ledger: ledger.map((l) => ({
          id: l.id,
          changeEtb: l.changeEtb,
          balanceAfterEtb: l.balanceAfterEtb,
          entryType: l.entryType,
          description: l.description,
          createdAt: toIso(l.createdAt),
        })),
        withdrawals: userWithdrawals.map((w) => ({
          id: w.id,
          amountEtb: w.amountEtb,
          payoutMethod: w.payoutMethod,
          accountName: w.accountName,
          accountNumber: w.accountNumber,
          bankName: w.bankName,
          status: w.status,
          adminNote: w.adminNote,
          createdAt: toIso(w.createdAt),
          processedAt: toIso(w.processedAt),
        })),
        invitedUsers: invitedUsers.map((u) => {
          const referredBought = Boolean(u.hasPurchasedPackage);
          const rewardStatus =
            u.rewardRowStatus === 'credited' || Boolean(u.referralBonusPaidForUser)
              ? 'credited'
              : !referredBought
                ? 'awaiting_referred_purchase'
                : !inviterHasPurchased
                  ? 'awaiting_inviter_purchase'
                  : 'pending_24h';

          return {
            id: u.id,
            fullName: u.fullName,
            hasPurchasedPackage: referredBought,
            bonusCredited: rewardStatus === 'credited',
            rewardStatus,
            rewardAmountEtb: Number(u.rewardAmountEtb || 40),
            eligibleAt: toIso(u.rewardEligibleAt),
            creditedAt: toIso(u.rewardCreditedAt),
            createdAt: toIso(u.createdAt),
          };
        }),
      });
    })
  );

  app.post(
    '/api/withdrawals',
    requireAuth,
    wrap(async (req, res) => {
      const uid = req.user!.uid;
      await getOrCreateUser({ uid, email: req.user!.email ?? '', fullName: req.user!.name });

      const amountEtb = Number(req.body?.amountEtb);
      const payoutMethod = req.body?.payoutMethod === 'bank' ? 'bank' : 'telebirr';
      const accountName = String(req.body?.accountName || '').trim();
      const accountNumber = String(req.body?.accountNumber || '').trim();
      const bankName = String(req.body?.bankName || '').trim();

      if (!Number.isInteger(amountEtb) || amountEtb < 100) {
        res.status(400).json({ error: 'Minimum withdrawal amount is 100 ETB (whole numbers).' });
        return;
      }
      if (accountName.length < 2 || accountName.length > 80) {
        res.status(400).json({ error: 'Account holder name is required.' });
        return;
      }
      if (accountNumber.length < 5 || accountNumber.length > 40) {
        res.status(400).json({ error: 'Valid Telebirr phone or bank account number is required.' });
        return;
      }
      if (payoutMethod === 'bank' && bankName.length < 2) {
        res.status(400).json({ error: 'Bank name is required for bank withdrawals.' });
        return;
      }

      const result = await createWithdrawalRequest({
        uid,
        amountEtb,
        payoutMethod,
        accountName,
        accountNumber,
        bankName,
      });

      res.status(201).json({
        ok: true,
        withdrawalId: result.withdrawalId,
        walletBalanceEtb: result.newBalance,
      });
    })
  );

  // Admin Authentication & First-Run Setup
  app.get(
    '/api/admin/bootstrap-status',
    authenticateAdminOptional,
    wrap(async (req, res) => {
      const envConfigured = isEnvAdminConfigured();
      const hashClaimed = Boolean(await getStoredAdminPasscodeHash());
      res.json({
        needsSetup: !envConfigured && !hashClaimed,
        envConfigured,
        isAdminSession: req.auth?.role === 'admin',
      });
    })
  );

  app.post(
    '/api/admin/bootstrap',
    wrap(async (req, res) => {
      if (isEnvAdminConfigured() || (await getStoredAdminPasscodeHash())) {
        res.status(409).json({ error: 'Admin passcode is already configured.' });
        return;
      }
      const passcode = String(req.body?.passcode || '');
      if (passcode.length < 6 || passcode.length > 128) {
        res.status(400).json({ error: 'Admin passcode must be at least 6 characters.' });
        return;
      }

      const hashed = hashPassword(passcode);
      await claimInitialAdminPasscodeHash(hashed);

      const token = signSessionToken({ sub: 'admin', role: 'admin' });
      res.status(201).json({
        ok: true,
        adminToken: token,
        sessionExpiresInSeconds: SESSION_TTL_SECONDS,
      });
    })
  );

  app.post(
    '/api/admin/login',
    wrap(async (req, res) => {
      const passcode = String(req.body?.passcode || '');
      if (!passcode) {
        res.status(400).json({ error: 'Admin passcode is required.' });
        return;
      }

      const adminRateKey = `admin:${req.ip || 'global'}`;
      if (isRateLimitedLogin(adminRateKey)) {
        res.status(429).json({ error: 'Too many failed admin attempts. Please wait 15 minutes.' });
        return;
      }

      const envPass = process.env['ADMIN_PASSCODE']?.trim();
      if (envPass) {
        const a = Buffer.from(passcode, 'utf8');
        const b = Buffer.from(envPass, 'utf8');
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
          recordLoginFailure(adminRateKey);
          res.status(401).json({ error: 'Invalid admin passcode.' });
          return;
        }
        clearLoginFailures(adminRateKey);
        const token = signSessionToken({ sub: 'admin', role: 'admin' });
        res.json({
          ok: true,
          adminToken: token,
          sessionExpiresInSeconds: SESSION_TTL_SECONDS,
        });
        return;
      }

      const storedHash = await getStoredAdminPasscodeHash();
      if (!storedHash) {
        res.status(409).json({ error: 'Admin passcode has not been set up yet.' });
        return;
      }

      if (!verifyPassword(passcode, storedHash)) {
        recordLoginFailure(adminRateKey);
        res.status(401).json({ error: 'Invalid admin passcode.' });
        return;
      }

      clearLoginFailures(adminRateKey);
      const token = signSessionToken({ sub: 'admin', role: 'admin' });
      res.json({
        ok: true,
        adminToken: token,
        sessionExpiresInSeconds: SESSION_TTL_SECONDS,
      });
    })
  );

  // Admin Panel Endpoints
  app.get(
    '/api/admin/overview',
    requireAdmin,
    wrap(async (_req, res) => {
      await processMatureReferralRewards();
      await processDueDailyAwards();
      const data = await getAdminOverviewData();
      const accounts = await getCompanyAccounts();

      res.json({
        stats: data.stats,
        accounts,
        verifierMode: getVerifierMode(),
        tikurPay: getTikurPayDiagnostics(),
        packages: data.packages.map(serializePackage),
        orders: data.orders.map((o) => ({
          id: o.id,
          orderCode: o.orderCode,
          buyerName: o.buyerName,
          buyerPhone: o.buyerPhone || o.buyerEmail,
          packageName: o.packageNameSnapshot,
          amountEtb: o.amountEtb,
          paymentMethod: o.paymentMethod,
          transactionLink: o.transactionLink,
          status: o.status,
          verificationProvider: o.verificationProvider,
          verificationDetails: JSON.parse(o.verificationDetails || '{}'),
          adminNote: o.adminNote,
          createdAt: toIso(o.createdAt),
          verifiedAt: toIso(o.verifiedAt),
        })),
        withdrawals: data.withdrawals.map((w) => ({
          id: w.id,
          userName: w.userName,
          userPhone: w.userPhone || w.userEmail,
          amountEtb: w.amountEtb,
          payoutMethod: w.payoutMethod,
          accountName: w.accountName,
          accountNumber: w.accountNumber,
          bankName: w.bankName,
          status: w.status,
          adminNote: w.adminNote,
          createdAt: toIso(w.createdAt),
          processedAt: toIso(w.processedAt),
        })),
      });
    })
  );

  app.put(
    '/api/admin/packages/:id',
    requireAdmin,
    wrap(async (req, res) => {
      const pkgId = Number(req.params.id);
      if (!Number.isInteger(pkgId) || pkgId <= 0) {
        res.status(400).json({ error: 'Invalid package ID.' });
        return;
      }

      const nameEn = String(req.body?.nameEn || '').trim();
      const nameAm = String(req.body?.nameAm || '').trim();
      const subtitleEn = String(req.body?.subtitleEn || '').trim();
      const subtitleAm = String(req.body?.subtitleAm || '').trim();
      const priceEtb = Number(req.body?.priceEtb);
      const dailyRewardEtb = Number(req.body?.dailyRewardEtb ?? 0);
      const itemsEn = Array.isArray(req.body?.itemsEn)
        ? req.body.itemsEn.map((x: unknown) => String(x).trim()).filter(Boolean)
        : [];
      const itemsAm = Array.isArray(req.body?.itemsAm)
        ? req.body.itemsAm.map((x: unknown) => String(x).trim()).filter(Boolean)
        : [];
      const isActive = req.body?.isActive === false ? 0 : 1;

      if (
        !nameEn ||
        !nameAm ||
        !Number.isInteger(priceEtb) ||
        priceEtb <= 0 ||
        !Number.isInteger(dailyRewardEtb) ||
        dailyRewardEtb < 0
      ) {
        res.status(400).json({
          error: 'Package English/Amharic names, positive ETB price, and non-negative daily award are required.',
        });
        return;
      }
      if (itemsEn.length === 0 || itemsAm.length === 0) {
        res.status(400).json({ error: 'At least one cosmetic item in English and Amharic is required.' });
        return;
      }

      const updated = await updatePackageById(pkgId, {
        nameEn,
        nameAm,
        subtitleEn,
        subtitleAm,
        priceEtb,
        dailyRewardEtb,
        itemsEn,
        itemsAm,
        isActive,
      });

      if (!updated) {
        res.status(404).json({ error: 'Package not found.' });
        return;
      }

      res.json({ package: serializePackage(updated) });
    })
  );

  app.post(
    '/api/admin/orders/:id/decision',
    requireAdmin,
    wrap(async (req, res) => {
      const orderId = Number(req.params.id);
      const decision =
        req.body?.decision === 'approve' ? 'approve' : req.body?.decision === 'reject' ? 'reject' : null;
      const adminNote = String(req.body?.adminNote || '').trim() || null;

      if (!Number.isInteger(orderId) || !decision) {
        res.status(400).json({ error: 'Valid order ID and decision (approve/reject) are required.' });
        return;
      }

      const order = await getOrderById(orderId);
      if (!order) {
        res.status(404).json({ error: 'Order not found.' });
        return;
      }
      if (order.status !== 'pending_review') {
        res.status(409).json({ error: `Order is already ${order.status}.` });
        return;
      }

      if (decision === 'reject') {
        await rejectOrderById(orderId, adminNote);
        res.json({ ok: true, status: 'rejected' });
        return;
      }

      const settlement = await settleVerifiedOrderTx(
        orderId,
        null,
        adminNote || 'Approved by admin review'
      );
      res.json({ ok: true, status: 'verified', referralScheduledForInviter: settlement.referralScheduled });
    })
  );

  app.post(
    '/api/admin/withdrawals/:id/decision',
    requireAdmin,
    wrap(async (req, res) => {
      const withdrawalId = Number(req.params.id);
      const decision =
        req.body?.decision === 'approve' ? 'approve' : req.body?.decision === 'reject' ? 'reject' : null;
      const adminNote = String(req.body?.adminNote || '').trim() || null;

      if (!Number.isInteger(withdrawalId) || !decision) {
        res.status(400).json({ error: 'Valid withdrawal ID and decision (approve/reject) are required.' });
        return;
      }

      await decideWithdrawalById(withdrawalId, decision, adminNote);
      res.json({ ok: true, status: decision === 'approve' ? 'approved' : 'rejected' });
    })
  );

  app.put(
    '/api/admin/settings/accounts',
    requireAdmin,
    wrap(async (req, res) => {
      const accountName = String(req.body?.accountName || '').trim();
      const telebirr = String(req.body?.telebirr || '').trim();
      const existing = await getCompanyAccounts();

      if (!accountName || !telebirr) {
        res.status(400).json({ error: 'Account holder name and Telebirr number are required.' });
        return;
      }

      const saved = await saveCompanyAccounts({
        accountName,
        telebirr,
        cbe: existing.cbe,
      });

      res.json({ accounts: saved });
    })
  );

  app.put(
    '/api/admin/settings/passcode',
    requireAdmin,
    wrap(async (req, res) => {
      if (isEnvAdminConfigured()) {
        res.status(409).json({
          error: 'Admin passcode is managed via the ADMIN_PASSCODE secret in Google AI Studio Settings.',
        });
        return;
      }

      const newPasscode = String(req.body?.newPasscode || '');
      if (newPasscode.length < 6 || newPasscode.length > 128) {
        res.status(400).json({ error: 'New admin passcode must be between 6 and 128 characters.' });
        return;
      }

      const hashed = hashPassword(newPasscode);
      await updateAdminPasscodeHash(hashed);

      res.json({ ok: true });
    })
  );

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof DomainError) {
      if (!res.headersSent) {
        res.status(err.status).json({ error: err.message });
      }
      return;
    }
    console.error('Unhandled API error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Database query failed. Please try again later.' });
    }
  });

  return app;
}
