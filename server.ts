import 'dotenv/config';
import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { db, getCompanyAccounts, initDatabase } from './server/db.ts';
import {
  SESSION_TTL_SECONDS,
  canonicalizeTransactionRef,
  generateOrderCode,
  generateReferralCode,
  hashOtp,
  hashPassword,
  normalizeEthiopianPhone,
  signSessionToken,
  verifyOtpHash,
  verifyPassword,
  verifySessionToken,
  type AuthTokenPayload,
} from './server/security.ts';
import {
  getTikurPayDiagnostics,
  getVerifierMode,
  normalizeTikurPayPayload,
  verifyTikurPayWebhookSignature,
  verifyWithTikurPay,
} from './server/tikurPay.ts';

initDatabase();

const app = express();
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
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

declare global {
  namespace Express {
    interface Request {
      auth?: AuthTokenPayload;
      rawBody?: string;
    }
  }
}

type AuthedRequest = Request;


function authenticateOptional(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    const payload = verifySessionToken(token);
    if (payload) {
      req.auth = payload;
    }
  }
  next();
}

function requireCustomerOrUser(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const payload = verifySessionToken(header.slice(7).trim());
  if (!payload || typeof payload.sub !== 'number') {
    res.status(401).json({ error: 'Invalid or expired session.' });
    return;
  }
  req.auth = payload;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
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

function serializePackage(row: Record<string, unknown>) {
  return {
    id: row.id as number,
    slug: row.slug as string,
    nameEn: row.name_en as string,
    nameAm: row.name_am as string,
    subtitleEn: row.subtitle_en as string,
    subtitleAm: row.subtitle_am as string,
    priceEtb: row.price_etb as number,
    itemsEn: JSON.parse(String(row.items_en || '[]')) as string[],
    itemsAm: JSON.parse(String(row.items_am || '[]')) as string[],
    imageUrl: row.image_url as string,
    isActive: Boolean(row.is_active),
    sortOrder: row.sort_order as number,
  };
}

function serializeUser(row: Record<string, unknown>) {
  return {
    id: row.id as number,
    phone: row.phone as string,
    fullName: row.full_name as string,
    role: row.role as 'customer' | 'admin',
    referralCode: row.referral_code as string,
    referredByUserId: (row.referred_by_user_id as number | null) ?? null,
    hasPurchasedPackage: Boolean(row.has_purchased_package),
    walletBalanceEtb: row.wallet_balance_etb as number,
    createdAt: row.created_at as string,
  };
}

function processMatureReferralRewards(): number {
  const settle = db.transaction(() => {
    const matured = db
      .prepare(`
        SELECT r.*, b.full_name AS referred_name, i.wallet_balance_etb AS inviter_balance
        FROM referral_rewards r
        JOIN users b ON b.id = r.referred_user_id
        JOIN users i ON i.id = r.inviter_user_id
        WHERE r.status = 'pending'
          AND i.has_purchased_package = 1
          AND b.has_purchased_package = 1
          AND datetime(r.eligible_at) <= datetime('now')
      `)
      .all() as Array<Record<string, unknown>>;

    let creditedCount = 0;
    for (const reward of matured) {
      const claim = db
        .prepare(`UPDATE referral_rewards SET status = 'credited', credited_at = datetime('now') WHERE id = ? AND status = 'pending'`)
        .run(reward.id);

      if (claim.changes !== 1) continue;

      const inviter = db
        .prepare('SELECT wallet_balance_etb FROM users WHERE id = ?')
        .get(reward.inviter_user_id) as { wallet_balance_etb: number } | undefined;
      if (!inviter) continue;

      const amountEtb = Number(reward.amount_etb) || 40;
      const newBalance = Number(inviter.wallet_balance_etb) + amountEtb;

      db.prepare('UPDATE users SET wallet_balance_etb = ? WHERE id = ?').run(
        newBalance,
        reward.inviter_user_id
      );
      db.prepare('UPDATE users SET referral_bonus_paid_for_user = 1 WHERE id = ?').run(
        reward.referred_user_id
      );
      db.prepare(`
        INSERT INTO wallet_ledger (
          user_id, change_etb, balance_after_etb, entry_type, reference_type, reference_id, description
        ) VALUES (?, ?, ?, 'referral_bonus', 'order', ?, ?)
      `).run(
        reward.inviter_user_id,
        amountEtb,
        newBalance,
        reward.order_id,
        `24h matured referral reward (+${amountEtb} ETB) for ${String(reward.referred_name)}`
      );
      creditedCount += 1;
    }

    return creditedCount;
  });

  return settle();
}

function settleVerifiedOrderTx(orderId: number, adminId: number | null, adminNote: string | null) {
  const settle = db.transaction(() => {
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as Record<string, unknown> | undefined;
    if (!order) {
      throw new Error('Order not found');
    }
    if (order.status === 'verified') {
      return { alreadyVerified: true, referralScheduled: false };
    }

    db.prepare(`
      UPDATE orders
      SET status = 'verified',
          verified_at = datetime('now'),
          reviewed_by_admin_id = COALESCE(?, reviewed_by_admin_id),
          admin_note = COALESCE(?, admin_note)
      WHERE id = ?
    `).run(adminId, adminNote, orderId);

    const buyer = db.prepare('SELECT * FROM users WHERE id = ?').get(order.user_id) as Record<string, unknown> | undefined;
    if (!buyer) {
      throw new Error('Buyer not found');
    }

    const wasFirstPurchase = Number(buyer.has_purchased_package) === 0;
    db.prepare(
      `UPDATE users SET has_purchased_package = 1, first_purchased_at = COALESCE(first_purchased_at, datetime('now')) WHERE id = ?`
    ).run(buyer.id);

    // If this buyer previously invited friends who already bought, start the 24h clock from now
    if (wasFirstPurchase) {
      db.prepare(`
        UPDATE referral_rewards
        SET eligible_at = datetime('now', '+24 hours')
        WHERE inviter_user_id = ? AND status = 'pending'
      `).run(buyer.id);
    }

    let referralScheduled = false;
    const inviterId = buyer.referred_by_user_id as number | null;
    const alreadyPaidForUser = Number(buyer.referral_bonus_paid_for_user) === 1;

    // One level only, 40 ETB scheduled 24h after BOTH inviter and referred have bought a verified package
    if (inviterId && !alreadyPaidForUser && inviterId !== Number(buyer.id)) {
      const existingReward = db
        .prepare('SELECT id FROM referral_rewards WHERE referred_user_id = ?')
        .get(buyer.id);

      if (!existingReward) {
        db.prepare(`
          INSERT INTO referral_rewards (
            inviter_user_id, referred_user_id, order_id, amount_etb, status, eligible_at
          ) VALUES (?, ?, ?, 40, 'pending', datetime('now', '+24 hours'))
        `).run(inviterId, buyer.id, orderId);
        referralScheduled = true;
      }
    }

    return { alreadyVerified: false, referralScheduled };
  });

  return settle();
}

// Health & Public Storefront Data
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    verifierMode: getVerifierMode(),
    tikurPay: getTikurPayDiagnostics(),
    sessionTtlSeconds: SESSION_TTL_SECONDS,
  });
});

app.get('/api/packages', (_req, res) => {
  const rows = db
    .prepare('SELECT * FROM packages WHERE is_active = 1 ORDER BY sort_order ASC, id ASC')
    .all() as Record<string, unknown>[];
  res.json({ packages: rows.map(serializePackage) });
});

app.get('/api/config/payment', (_req, res) => {
  res.json({
    accounts: getCompanyAccounts(),
    verifierMode: getVerifierMode(),
    tikurPay: getTikurPayDiagnostics(),
    sessionTtlSeconds: SESSION_TTL_SECONDS,
  });
});

// Phone OTP & Auth
app.post('/api/auth/send-otp', (req, res) => {
  const rawPhone = String(req.body?.phone || '');
  const purpose = req.body?.purpose === 'reset' ? 'reset' : 'signup';
  const phone = normalizeEthiopianPhone(rawPhone);

  if (!phone) {
    res.status(400).json({ error: 'Enter a valid Ethiopian mobile number (e.g. 0911223344 or +251911223344).' });
    return;
  }

  const existingUser = db.prepare('SELECT id FROM users WHERE phone = ?').get(phone) as { id: number } | undefined;
  if (purpose === 'signup' && existingUser) {
    res.status(409).json({ error: 'An account already exists with this phone number. Please sign in instead.' });
    return;
  }
  if (purpose === 'reset' && !existingUser) {
    res.status(404).json({ error: 'No account found with this phone number.' });
    return;
  }

  // Basic rate-limit: max 5 OTP sends in last 15 minutes per phone
  const recentCount = db
    .prepare(
      `SELECT COUNT(*) AS count FROM otp_requests WHERE phone = ? AND created_at > datetime('now', '-15 minutes')`
    )
    .get(phone) as { count: number };

  if (recentCount.count >= 5) {
    res.status(429).json({ error: 'Too many OTP requests. Please wait a few minutes before trying again.' });
    return;
  }

  const code = String(crypto.randomInt(100000, 1000000));
  const codeHash = hashOtp(phone, code);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();

  db.prepare(
    'INSERT INTO otp_requests (phone, purpose, code_hash, expires_at) VALUES (?, ?, ?, ?)'
  ).run(phone, purpose, codeHash, expiresAt);

  const hasSmsGateway = Boolean(process.env.SMS_PROVIDER_URL && process.env.SMS_PROVIDER_KEY);
  res.json({
    ok: true,
    phone,
    expiresInSeconds: 600,
    ...(hasSmsGateway ? {} : { demoOtpCode: code }),
  });
});

app.post('/api/auth/verify-otp', (req, res) => {
  const phone = normalizeEthiopianPhone(String(req.body?.phone || ''));
  const code = String(req.body?.code || '').trim();
  const purpose = req.body?.purpose === 'reset' ? 'reset' : 'signup';

  if (!phone || !/^\d{6}$/.test(code)) {
    res.status(400).json({ error: 'Valid phone number and 6-digit OTP code are required.' });
    return;
  }

  const latest = db
    .prepare(
      `SELECT * FROM otp_requests WHERE phone = ? AND purpose = ? AND verified_at IS NULL ORDER BY id DESC LIMIT 1`
    )
    .get(phone, purpose) as Record<string, unknown> | undefined;

  if (!latest) {
    res.status(400).json({ error: 'No active OTP request found. Please request a new code.' });
    return;
  }

  if (Date.parse(String(latest.expires_at)) < Date.now()) {
    res.status(400).json({ error: 'OTP code expired. Please request a new one.' });
    return;
  }

  if (Number(latest.attempts) >= 5) {
    res.status(429).json({ error: 'Maximum OTP attempts exceeded. Request a new code.' });
    return;
  }

  if (!verifyOtpHash(phone, code, String(latest.code_hash))) {
    db.prepare('UPDATE otp_requests SET attempts = attempts + 1 WHERE id = ?').run(latest.id);
    res.status(400).json({ error: 'Incorrect OTP code.' });
    return;
  }

  const verificationToken = crypto.randomBytes(24).toString('hex');
  db.prepare(
    `UPDATE otp_requests SET verified_at = datetime('now'), verification_token = ? WHERE id = ?`
  ).run(verificationToken, latest.id);

  res.json({ ok: true, phone, verificationToken });
});

app.post('/api/auth/signup', (req, res) => {
  const phone = normalizeEthiopianPhone(String(req.body?.phone || ''));
  const fullName = String(req.body?.fullName || '').trim();
  const password = String(req.body?.password || '');
  const verificationToken = String(req.body?.verificationToken || '').trim();
  const referralCodeInput = String(req.body?.referralCode || '').trim().toUpperCase();

  if (!phone) {
    res.status(400).json({ error: 'Valid Ethiopian phone number is required.' });
    return;
  }
  if (fullName.length < 2 || fullName.length > 80) {
    res.status(400).json({ error: 'Full name must be between 2 and 80 characters.' });
    return;
  }
  if (password.length < 6 || password.length > 128) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }
  if (!verificationToken) {
    res.status(400).json({ error: 'Phone OTP verification is required before signing up.' });
    return;
  }

  const otpRecord = db
    .prepare(
      `SELECT * FROM otp_requests WHERE phone = ? AND purpose = 'signup' AND verification_token = ? AND verified_at IS NOT NULL ORDER BY id DESC LIMIT 1`
    )
    .get(phone, verificationToken) as Record<string, unknown> | undefined;

  if (!otpRecord) {
    res.status(400).json({ error: 'Phone verification token is invalid or expired.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE phone = ?').get(phone);
  if (existing) {
    res.status(409).json({ error: 'An account with this phone number already exists.' });
    return;
  }

  let referrerId: number | null = null;
  if (referralCodeInput) {
    const referrer = db
      .prepare('SELECT id, phone FROM users WHERE UPPER(referral_code) = ?')
      .get(referralCodeInput) as { id: number; phone: string } | undefined;

    if (!referrer) {
      res.status(400).json({ error: 'Referral code was not found. Leave blank or check the code.' });
      return;
    }
    if (referrer.phone === phone) {
      res.status(400).json({ error: 'Self-referral is not permitted.' });
      return;
    }
    referrerId = referrer.id;
  }

  const passwordHash = hashPassword(password);
  const referralCode = generateReferralCode(fullName);

  const createAccountTx = db.transaction(() => {
    const info = db
      .prepare(`
        INSERT INTO users (
          phone, full_name, password_hash, role, referral_code,
          referred_by_user_id, has_purchased_package, wallet_balance_etb, phone_verified
        ) VALUES (?, ?, ?, 'customer', ?, ?, 0, 30, 1)
      `)
      .run(phone, fullName, passwordHash, referralCode, referrerId);

    const newUserId = Number(info.lastInsertRowid);

    db.prepare(`
      INSERT INTO wallet_ledger (
        user_id, change_etb, balance_after_etb, entry_type, reference_type, reference_id, description
      ) VALUES (?, 30, 30, 'signup_bonus', 'user', ?, 'Welcome sign-up bonus (30 ETB)')
    `).run(newUserId, newUserId);

    // Consume OTP verification token
    db.prepare('UPDATE otp_requests SET verification_token = NULL WHERE id = ?').run(otpRecord.id);

    return db.prepare('SELECT * FROM users WHERE id = ?').get(newUserId) as Record<string, unknown>;
  });

  const createdUser = createAccountTx();
  const token = signSessionToken({
    sub: createdUser.id as number,
    role: 'customer',
    phone: createdUser.phone as string,
  });

  res.status(201).json({
    token,
    sessionExpiresInSeconds: SESSION_TTL_SECONDS,
    user: serializeUser(createdUser),
  });
});

app.post('/api/auth/login', (req, res) => {
  const phone = normalizeEthiopianPhone(String(req.body?.phone || ''));
  const password = String(req.body?.password || '');

  if (!phone || !password) {
    res.status(400).json({ error: 'Phone number and password are required.' });
    return;
  }

  const rateKey = `user:${phone}`;
  if (isRateLimitedLogin(rateKey)) {
    res.status(429).json({ error: 'Too many failed sign-in attempts. Please wait 15 minutes.' });
    return;
  }

  const user = db.prepare('SELECT * FROM users WHERE phone = ?').get(phone) as
    | Record<string, unknown>
    | undefined;

  if (!user || !verifyPassword(password, String(user.password_hash))) {
    recordLoginFailure(rateKey);
    res.status(401).json({ error: 'Invalid phone number or password.' });
    return;
  }

  clearLoginFailures(rateKey);
  const token = signSessionToken({
    sub: user.id as number,
    role: user.role === 'admin' ? 'admin' : 'customer',
    phone: user.phone as string,
  });

  res.json({
    token,
    sessionExpiresInSeconds: SESSION_TTL_SECONDS,
    user: serializeUser(user),
  });
});

app.post('/api/auth/reset-password', (req, res) => {
  const phone = normalizeEthiopianPhone(String(req.body?.phone || ''));
  const verificationToken = String(req.body?.verificationToken || '').trim();
  const newPassword = String(req.body?.newPassword || '');

  if (!phone || !verificationToken || newPassword.length < 6) {
    res.status(400).json({ error: 'Valid phone, OTP verification, and 6+ character password required.' });
    return;
  }

  const otpRecord = db
    .prepare(
      `SELECT * FROM otp_requests WHERE phone = ? AND purpose = 'reset' AND verification_token = ? AND verified_at IS NOT NULL ORDER BY id DESC LIMIT 1`
    )
    .get(phone, verificationToken) as Record<string, unknown> | undefined;

  if (!otpRecord) {
    res.status(400).json({ error: 'OTP verification token is invalid or expired.' });
    return;
  }

  const passwordHash = hashPassword(newPassword);
  db.transaction(() => {
    db.prepare('UPDATE users SET password_hash = ? WHERE phone = ?').run(passwordHash, phone);
    db.prepare('UPDATE otp_requests SET verification_token = NULL WHERE id = ?').run(otpRecord.id);
  })();

  res.json({ ok: true });
});

app.get('/api/auth/me', requireCustomerOrUser, (req: AuthedRequest, res) => {
  processMatureReferralRewards();
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.auth!.sub) as
    | Record<string, unknown>
    | undefined;
  if (!user) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  res.json({ user: serializeUser(user) });
});

// Orders & Tikur Pay Checkout (Telebirr only)
app.post('/api/orders/checkout', requireCustomerOrUser, async (req: AuthedRequest, res) => {
  const packageId = Number(req.body?.packageId);
  const paymentMethod = 'telebirr';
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

  const pkg = db
    .prepare('SELECT * FROM packages WHERE id = ? AND is_active = 1')
    .get(packageId) as Record<string, unknown> | undefined;

  if (!pkg) {
    res.status(404).json({ error: 'Selected package is unavailable.' });
    return;
  }

  // Check duplicate transaction usage before calling verifier
  const existingTx = db
    .prepare('SELECT id, order_code FROM orders WHERE transaction_ref = ?')
    .get(canonical.ref) as { id: number; order_code: string } | undefined;

  if (existingTx) {
    res.status(409).json({
      error: `This transaction link has already been used (Order ${existingTx.order_code}). Each transaction can only be used once.`,
    });
    return;
  }

  const orderCode = generateOrderCode();
  const detectedChannel = 'telebirr';
  const accounts = getCompanyAccounts();
  const verification = await verifyWithTikurPay({
    transactionLink,
    expectedAmountEtb: Number(pkg.price_etb),
    accounts,
    paymentMethod: detectedChannel,
    orderCode,
  });

  const userId = Number(req.auth!.sub);

  try {
    const createdOrderId = db.transaction(() => {
      const insertResult = db
        .prepare(`
          INSERT INTO orders (
            order_code, user_id, package_id, package_name_snapshot, amount_etb,
            payment_method, transaction_link, transaction_ref, status,
            verification_provider, verification_details
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending_review', ?, ?)
        `)
        .run(
          orderCode,
          userId,
          pkg.id,
          `${String(pkg.name_en)} (${String(pkg.price_etb)} ETB)`,
          pkg.price_etb,
          detectedChannel,
          transactionLink,
          canonical.ref,
          verification.provider,
          JSON.stringify(verification)
        );

      return Number(insertResult.lastInsertRowid);
    })();

    let referralScheduled = false;
    if (verification.outcome === 'verified') {
      const settlement = settleVerifiedOrderTx(createdOrderId, null, 'Auto-verified via Tikur Pay check');
      referralScheduled = settlement.referralScheduled;
    }

    const orderRow = db.prepare('SELECT * FROM orders WHERE id = ?').get(createdOrderId) as Record<
      string,
      unknown
    >;
    const updatedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<
      string,
      unknown
    >;

    res.status(201).json({
      order: {
        id: orderRow.id,
        orderCode: orderRow.order_code,
        packageId: orderRow.package_id,
        packageName: orderRow.package_name_snapshot,
        amountEtb: orderRow.amount_etb,
        paymentMethod: orderRow.payment_method,
        transactionLink: orderRow.transaction_link,
        status: orderRow.status,
        verificationProvider: orderRow.verification_provider,
        verificationDetails: JSON.parse(String(orderRow.verification_details)),
        createdAt: orderRow.created_at,
        verifiedAt: orderRow.verified_at,
      },
      referralScheduledForInviter: referralScheduled,
      user: serializeUser(updatedUser),
    });
  } catch (err) {
    if (err instanceof Error && err.message.includes('UNIQUE constraint failed')) {
      res.status(409).json({ error: 'This transaction link has already been used.' });
      return;
    }
    throw err;
  }
});

app.get('/api/orders/my', requireCustomerOrUser, (req: AuthedRequest, res) => {
  const rows = db
    .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT 50')
    .all(req.auth!.sub) as Record<string, unknown>[];

  res.json({
    orders: rows.map((row) => ({
      id: row.id,
      orderCode: row.order_code,
      packageId: row.package_id,
      packageName: row.package_name_snapshot,
      amountEtb: row.amount_etb,
      paymentMethod: row.payment_method,
      transactionLink: row.transaction_link,
      status: row.status,
      verificationProvider: row.verification_provider,
      verificationDetails: JSON.parse(String(row.verification_details || '{}')),
      adminNote: row.admin_note,
      createdAt: row.created_at,
      verifiedAt: row.verified_at,
    })),
  });
});

app.get('/api/orders/:orderCode/status', requireCustomerOrUser, async (req: AuthedRequest, res) => {
  const orderCode = String(req.params.orderCode || '').trim().toUpperCase();
  const userId = Number(req.auth!.sub);
  let row = db
    .prepare('SELECT * FROM orders WHERE order_code = ? AND user_id = ?')
    .get(orderCode, userId) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }

  if (row.status === 'pending_review' && req.query.recheck === '1' && getVerifierMode() === 'live') {
    const accounts = getCompanyAccounts();
    const verification = await verifyWithTikurPay({
      transactionLink: String(row.transaction_link),
      expectedAmountEtb: Number(row.amount_etb),
      accounts,
      paymentMethod: String(row.payment_method),
      orderCode: String(row.order_code),
    });

    db.prepare('UPDATE orders SET verification_details = ?, verification_provider = ? WHERE id = ?').run(
      JSON.stringify(verification),
      verification.provider,
      row.id
    );

    if (verification.outcome === 'verified') {
      settleVerifiedOrderTx(Number(row.id), null, 'Auto-verified via Tikur PAY recheck');
    }

    row = db
      .prepare('SELECT * FROM orders WHERE id = ?')
      .get(row.id) as Record<string, unknown>;
  }

  processMatureReferralRewards();

  res.json({
    order: {
      id: row.id,
      orderCode: row.order_code,
      packageId: row.package_id,
      packageName: row.package_name_snapshot,
      amountEtb: row.amount_etb,
      paymentMethod: row.payment_method,
      transactionLink: row.transaction_link,
      status: row.status,
      verificationProvider: row.verification_provider,
      verificationDetails: JSON.parse(String(row.verification_details || '{}')),
      adminNote: row.admin_note,
      createdAt: row.created_at,
      verifiedAt: row.verified_at,
    },
  });
});

// Tikur PAY Asynchronous Webhook (HMAC-SHA256 verified)
app.post('/api/webhooks/tikurpay', (req, res) => {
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

  const order = db
    .prepare('SELECT * FROM orders WHERE order_code = ?')
    .get(orderCode) as Record<string, unknown> | undefined;

  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }

  if (order.status === 'verified') {
    res.json({ ok: true, status: 'verified' });
    return;
  }

  const accounts = getCompanyAccounts();
  const verification = normalizeTikurPayPayload(
    body,
    Number(order.amount_etb),
    accounts,
    String(order.payment_method)
  );

  db.prepare('UPDATE orders SET verification_details = ?, verification_provider = ? WHERE id = ?').run(
    JSON.stringify(verification),
    'tikur_pay',
    order.id
  );

  if (verification.outcome === 'verified') {
    settleVerifiedOrderTx(Number(order.id), null, 'Verified via Tikur PAY webhook');
    res.json({ ok: true, status: 'verified' });
    return;
  }

  res.json({ ok: true, status: order.status });
});

// User Dashboard: Wallet, Ledger, Referrals, Withdrawals
app.get('/api/wallet/overview', requireCustomerOrUser, (req: AuthedRequest, res) => {
  processMatureReferralRewards();
  const userId = Number(req.auth!.sub);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
    | Record<string, unknown>
    | undefined;

  if (!user) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const inviterHasPurchased = Boolean(user.has_purchased_package);

  const ledger = db
    .prepare('SELECT * FROM wallet_ledger WHERE user_id = ? ORDER BY id DESC LIMIT 100')
    .all(userId) as Record<string, unknown>[];

  const withdrawals = db
    .prepare('SELECT * FROM withdrawals WHERE user_id = ? ORDER BY id DESC LIMIT 50')
    .all(userId) as Record<string, unknown>[];

  const invitedUsers = db
    .prepare(`
      SELECT
        u.id,
        u.full_name,
        u.has_purchased_package,
        u.referral_bonus_paid_for_user,
        u.created_at,
        r.status AS reward_row_status,
        r.amount_etb AS reward_amount_etb,
        r.eligible_at AS reward_eligible_at,
        r.credited_at AS reward_credited_at
      FROM users u
      LEFT JOIN referral_rewards r ON r.referred_user_id = u.id
      WHERE u.referred_by_user_id = ?
      ORDER BY u.id DESC
      LIMIT 100
    `)
    .all(userId) as Record<string, unknown>[];

  res.json({
    user: serializeUser(user),
    ledger: ledger.map((l) => ({
      id: l.id,
      changeEtb: l.change_etb,
      balanceAfterEtb: l.balance_after_etb,
      entryType: l.entry_type,
      description: l.description,
      createdAt: l.created_at,
    })),
    withdrawals: withdrawals.map((w) => ({
      id: w.id,
      amountEtb: w.amount_etb,
      payoutMethod: w.payout_method,
      accountName: w.account_name,
      accountNumber: w.account_number,
      bankName: w.bank_name,
      status: w.status,
      adminNote: w.admin_note,
      createdAt: w.created_at,
      processedAt: w.processed_at,
    })),
    invitedUsers: invitedUsers.map((u) => {
      const referredBought = Boolean(u.has_purchased_package);
      const rewardStatus =
        u.reward_row_status === 'credited' || Boolean(u.referral_bonus_paid_for_user)
          ? 'credited'
          : !referredBought
            ? 'awaiting_referred_purchase'
            : !inviterHasPurchased
              ? 'awaiting_inviter_purchase'
              : 'pending_24h';

      return {
        id: u.id,
        fullName: u.full_name,
        hasPurchasedPackage: referredBought,
        bonusCredited: rewardStatus === 'credited',
        rewardStatus,
        rewardAmountEtb: Number(u.reward_amount_etb || 40),
        eligibleAt: (u.reward_eligible_at as string | null) ?? null,
        creditedAt: (u.reward_credited_at as string | null) ?? null,
        createdAt: u.created_at,
      };
    }),
  });
});

app.post('/api/withdrawals', requireCustomerOrUser, (req: AuthedRequest, res) => {
  const userId = Number(req.auth!.sub);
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

  try {
    const result = db.transaction(() => {
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
        | Record<string, unknown>
        | undefined;
      if (!user) throw new Error('USER_NOT_FOUND');

      if (Number(user.has_purchased_package) !== 1) {
        throw new Error('NO_PACKAGE_PURCHASE');
      }

      const currentBalance = Number(user.wallet_balance_etb);
      if (currentBalance < amountEtb) {
        throw new Error('INSUFFICIENT_BALANCE');
      }

      const newBalance = currentBalance - amountEtb;
      db.prepare('UPDATE users SET wallet_balance_etb = ? WHERE id = ?').run(newBalance, userId);

      const wInfo = db
        .prepare(`
          INSERT INTO withdrawals (
            user_id, amount_etb, payout_method, account_name, account_number, bank_name, status
          ) VALUES (?, ?, ?, ?, ?, ?, 'pending')
        `)
        .run(
          userId,
          amountEtb,
          payoutMethod,
          accountName,
          accountNumber,
          payoutMethod === 'bank' ? bankName : 'Telebirr'
        );

      const withdrawalId = Number(wInfo.lastInsertRowid);

      db.prepare(`
        INSERT INTO wallet_ledger (
          user_id, change_etb, balance_after_etb, entry_type, reference_type, reference_id, description
        ) VALUES (?, ?, ?, 'withdrawal_hold', 'withdrawal', ?, ?)
      `).run(
        userId,
        -amountEtb,
        newBalance,
        withdrawalId,
        `Withdrawal request via ${payoutMethod === 'bank' ? bankName : 'Telebirr'} (${accountNumber})`
      );

      return {
        withdrawalId,
        newBalance,
      };
    })();

    res.status(201).json({
      ok: true,
      withdrawalId: result.withdrawalId,
      walletBalanceEtb: result.newBalance,
    });
  } catch (err) {
    if (err instanceof Error) {
      if (err.message === 'NO_PACKAGE_PURCHASE') {
        res.status(403).json({
          error: 'Withdrawals are unlocked only after your first verified package purchase.',
        });
        return;
      }
      if (err.message === 'INSUFFICIENT_BALANCE') {
        res.status(400).json({ error: 'Insufficient wallet balance.' });
        return;
      }
    }
    throw err;
  }
});

// Admin Authentication & First-Run Setup
function isEnvAdminConfigured(): boolean {
  return Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
}

function getStoredAdminPasscodeHash(): string | null {
  const row = db
    .prepare('SELECT value FROM app_settings WHERE key = ?')
    .get('admin_passcode_hash') as { value: string } | undefined;
  return row ? row.value : null;
}

app.get('/api/admin/bootstrap-status', authenticateOptional, (req: AuthedRequest, res) => {
  const envConfigured = isEnvAdminConfigured();
  const hashClaimed = Boolean(getStoredAdminPasscodeHash());
  res.json({
    needsSetup: !envConfigured && !hashClaimed,
    envConfigured,
    isAdminSession: req.auth?.role === 'admin',
  });
});

app.post('/api/admin/bootstrap', (req, res) => {
  if (isEnvAdminConfigured() || getStoredAdminPasscodeHash()) {
    res.status(409).json({ error: 'Admin passcode is already configured.' });
    return;
  }
  const passcode = String(req.body?.passcode || '');
  if (passcode.length < 6 || passcode.length > 128) {
    res.status(400).json({ error: 'Admin passcode must be at least 6 characters.' });
    return;
  }

  const hashed = hashPassword(passcode);
  db.prepare('INSERT OR IGNORE INTO app_settings (key, value) VALUES (?, ?)').run(
    'admin_passcode_hash',
    hashed
  );

  const token = signSessionToken({ sub: 'admin', role: 'admin' });
  res.status(201).json({
    ok: true,
    adminToken: token,
    sessionExpiresInSeconds: SESSION_TTL_SECONDS,
  });
});

app.post('/api/admin/login', (req, res) => {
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

  const envPass = process.env.ADMIN_PASSCODE?.trim();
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

  const storedHash = getStoredAdminPasscodeHash();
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
});

// Admin Panel Endpoints
app.get('/api/admin/overview', requireAdmin, (_req, res) => {
  processMatureReferralRewards();
  const packages = db
    .prepare('SELECT * FROM packages ORDER BY sort_order ASC, id ASC')
    .all() as Record<string, unknown>[];

  const orders = db
    .prepare(`
      SELECT o.*, u.full_name AS buyer_name, u.phone AS buyer_phone
      FROM orders o
      JOIN users u ON u.id = o.user_id
      ORDER BY
        CASE WHEN o.status = 'pending_review' THEN 0 ELSE 1 END,
        o.id DESC
      LIMIT 100
    `)
    .all() as Record<string, unknown>[];

  const withdrawals = db
    .prepare(`
      SELECT w.*, u.full_name AS user_name, u.phone AS user_phone, u.wallet_balance_etb
      FROM withdrawals w
      JOIN users u ON u.id = w.user_id
      ORDER BY
        CASE WHEN w.status = 'pending' THEN 0 ELSE 1 END,
        w.id DESC
      LIMIT 100
    `)
    .all() as Record<string, unknown>[];

  const stats = db
    .prepare(`
      SELECT
        (SELECT COUNT(*) FROM users) AS totalUsers,
        (SELECT COUNT(*) FROM orders WHERE status = 'verified') AS verifiedOrders,
        (SELECT COUNT(*) FROM orders WHERE status = 'pending_review') AS pendingReviewOrders,
        (SELECT COALESCE(SUM(amount_etb), 0) FROM orders WHERE status = 'verified') AS totalRevenueEtb,
        (SELECT COUNT(*) FROM withdrawals WHERE status = 'pending') AS pendingWithdrawals
    `)
    .get() as Record<string, number>;

  res.json({
    stats,
    accounts: getCompanyAccounts(),
    verifierMode: getVerifierMode(),
    tikurPay: getTikurPayDiagnostics(),
    packages: packages.map(serializePackage),
    orders: orders.map((o) => ({
      id: o.id,
      orderCode: o.order_code,
      buyerName: o.buyer_name,
      buyerPhone: o.buyer_phone,
      packageName: o.package_name_snapshot,
      amountEtb: o.amount_etb,
      paymentMethod: o.payment_method,
      transactionLink: o.transaction_link,
      status: o.status,
      verificationProvider: o.verification_provider,
      verificationDetails: JSON.parse(String(o.verification_details || '{}')),
      adminNote: o.admin_note,
      createdAt: o.created_at,
      verifiedAt: o.verified_at,
    })),
    withdrawals: withdrawals.map((w) => ({
      id: w.id,
      userName: w.user_name,
      userPhone: w.user_phone,
      amountEtb: w.amount_etb,
      payoutMethod: w.payout_method,
      accountName: w.account_name,
      accountNumber: w.account_number,
      bankName: w.bank_name,
      status: w.status,
      adminNote: w.admin_note,
      createdAt: w.created_at,
      processedAt: w.processed_at,
    })),
  });
});

app.put('/api/admin/packages/:id', requireAdmin, (req, res) => {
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
  const itemsEn = Array.isArray(req.body?.itemsEn)
    ? req.body.itemsEn.map((x: unknown) => String(x).trim()).filter(Boolean)
    : [];
  const itemsAm = Array.isArray(req.body?.itemsAm)
    ? req.body.itemsAm.map((x: unknown) => String(x).trim()).filter(Boolean)
    : [];
  const isActive = req.body?.isActive === false ? 0 : 1;

  if (!nameEn || !nameAm || !Number.isInteger(priceEtb) || priceEtb <= 0) {
    res.status(400).json({ error: 'Package English/Amharic names and positive ETB price are required.' });
    return;
  }
  if (itemsEn.length === 0 || itemsAm.length === 0) {
    res.status(400).json({ error: 'At least one cosmetic item in English and Amharic is required.' });
    return;
  }

  const info = db
    .prepare(`
      UPDATE packages
      SET name_en = ?, name_am = ?, subtitle_en = ?, subtitle_am = ?,
          price_etb = ?, items_en = ?, items_am = ?, is_active = ?, updated_at = datetime('now')
      WHERE id = ?
    `)
    .run(
      nameEn,
      nameAm,
      subtitleEn,
      subtitleAm,
      priceEtb,
      JSON.stringify(itemsEn),
      JSON.stringify(itemsAm),
      isActive,
      pkgId
    );

  if (info.changes === 0) {
    res.status(404).json({ error: 'Package not found.' });
    return;
  }

  const updated = db.prepare('SELECT * FROM packages WHERE id = ?').get(pkgId) as Record<string, unknown>;
  res.json({ package: serializePackage(updated) });
});

app.post('/api/admin/orders/:id/decision', requireAdmin, (req, res) => {
  const orderId = Number(req.params.id);
  const decision = req.body?.decision === 'approve' ? 'approve' : req.body?.decision === 'reject' ? 'reject' : null;
  const adminNote = String(req.body?.adminNote || '').trim() || null;

  if (!Number.isInteger(orderId) || !decision) {
    res.status(400).json({ error: 'Valid order ID and decision (approve/reject) are required.' });
    return;
  }

  const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as
    | Record<string, unknown>
    | undefined;
  if (!order) {
    res.status(404).json({ error: 'Order not found.' });
    return;
  }
  if (order.status !== 'pending_review') {
    res.status(409).json({ error: `Order is already ${String(order.status)}.` });
    return;
  }

  if (decision === 'reject') {
    db.prepare(
      `UPDATE orders SET status = 'rejected', admin_note = ? WHERE id = ?`
    ).run(adminNote || 'Rejected by admin after manual verification', orderId);
    res.json({ ok: true, status: 'rejected' });
    return;
  }

  const settlement = settleVerifiedOrderTx(
    orderId,
    typeof req.auth?.sub === 'number' ? req.auth.sub : null,
    adminNote || 'Approved by admin review'
  );
  res.json({ ok: true, status: 'verified', referralScheduledForInviter: settlement.referralScheduled });
});

app.post('/api/admin/withdrawals/:id/decision', requireAdmin, (req, res) => {
  const withdrawalId = Number(req.params.id);
  const decision = req.body?.decision === 'approve' ? 'approve' : req.body?.decision === 'reject' ? 'reject' : null;
  const adminNote = String(req.body?.adminNote || '').trim() || null;

  if (!Number.isInteger(withdrawalId) || !decision) {
    res.status(400).json({ error: 'Valid withdrawal ID and decision (approve/reject) are required.' });
    return;
  }

  try {
    db.transaction(() => {
      const withdrawal = db
        .prepare('SELECT * FROM withdrawals WHERE id = ?')
        .get(withdrawalId) as Record<string, unknown> | undefined;

      if (!withdrawal) throw new Error('NOT_FOUND');
      if (withdrawal.status !== 'pending') throw new Error('ALREADY_PROCESSED');

      if (decision === 'approve') {
        db.prepare(
          `UPDATE withdrawals SET status = 'approved', admin_note = ?, processed_at = datetime('now') WHERE id = ?`
        ).run(adminNote || 'Payout sent', withdrawalId);
      } else {
        db.prepare(
          `UPDATE withdrawals SET status = 'rejected', admin_note = ?, processed_at = datetime('now') WHERE id = ?`
        ).run(adminNote || 'Rejected and refunded to wallet', withdrawalId);

        const user = db.prepare('SELECT * FROM users WHERE id = ?').get(withdrawal.user_id) as Record<
          string,
          unknown
        >;
        const refundAmount = Number(withdrawal.amount_etb);
        const newBalance = Number(user.wallet_balance_etb) + refundAmount;
        db.prepare('UPDATE users SET wallet_balance_etb = ? WHERE id = ?').run(newBalance, withdrawal.user_id);

        db.prepare(`
          INSERT INTO wallet_ledger (
            user_id, change_etb, balance_after_etb, entry_type, reference_type, reference_id, description
          ) VALUES (?, ?, ?, 'withdrawal_refund', 'withdrawal', ?, ?)
        `).run(
          withdrawal.user_id,
          refundAmount,
          newBalance,
          withdrawalId,
          `Refund for rejected withdrawal #${withdrawalId}`
        );
      }
    })();

    res.json({ ok: true, status: decision === 'approve' ? 'approved' : 'rejected' });
  } catch (err) {
    if (err instanceof Error && err.message === 'NOT_FOUND') {
      res.status(404).json({ error: 'Withdrawal request not found.' });
      return;
    }
    if (err instanceof Error && err.message === 'ALREADY_PROCESSED') {
      res.status(409).json({ error: 'Withdrawal request was already processed.' });
      return;
    }
    throw err;
  }
});

app.put('/api/admin/settings/accounts', requireAdmin, (req, res) => {
  const accountName = String(req.body?.accountName || '').trim();
  const telebirr = String(req.body?.telebirr || '').trim();
  const existing = getCompanyAccounts();

  if (!accountName || !telebirr) {
    res.status(400).json({ error: 'Account holder name and Telebirr number are required.' });
    return;
  }

  db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)').run(
    'company_receiver_accounts',
    JSON.stringify({ accountName, telebirr, cbe: existing.cbe })
  );

  res.json({ accounts: getCompanyAccounts() });
});

app.put('/api/admin/settings/passcode', requireAdmin, (req, res) => {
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
  db.prepare('INSERT OR REPLACE INTO app_settings (key, value) VALUES (?, ?)').run(
    'admin_passcode_hash',
    hashed
  );

  res.json({ ok: true });
});

async function startServer() {
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  processMatureReferralRewards();
  setInterval(() => {
    try {
      processMatureReferralRewards();
    } catch {
      // Keep periodic referral sweeper resilient
    }
  }, 60_000);

  app.listen(port, '0.0.0.0', () => {
    console.log(`Adey PLC server running on http://0.0.0.0:${port}`);
  });
}

startServer();
