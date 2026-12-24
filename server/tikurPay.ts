import crypto from 'node:crypto';
import type { CompanyAccounts } from '../src/db/store.ts';

const DEFAULT_TIKUR_PAY_VERIFY_URL = 'https://tikurpays.et/api/verify';

export const SUPPORTED_PAYMENT_CHANNELS = [
  'telebirr',
  'cbe',
  'cbe_birr',
  'mpesa',
  'awash',
  'boa',
  'dashen',
  'tikur_pay',
] as const;

export type PaymentChannel = (typeof SUPPORTED_PAYMENT_CHANNELS)[number];

export interface TikurPayVerificationChecks {
  statusOk: boolean;
  amountOk: boolean;
  receiverOk: boolean;
  dateOk: boolean;
}

export interface TikurPayVerificationResult {
  outcome: 'verified' | 'pending_review';
  provider: 'tikur_pay' | 'mock';
  checks: TikurPayVerificationChecks;
  observedStatus: string;
  observedAmountEtb: number | null;
  observedReceiver: string | null;
  observedPayerName?: string | null;
  observedBankName?: string | null;
  observedDateIso: string | null;
  observedReference?: string | null;
  reason: string;
}

export interface TikurPayDiagnostics {
  mode: 'live' | 'mock';
  hasApiKey: boolean;
  hasApiUrl: boolean;
  hasWebhookSecret: boolean;
  apiUrlHost: string | null;
}

function stripWrappingQuotes(value: string): string {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function normalizeTikurPayUrl(raw: string): string {
  const cleaned = stripWrappingQuotes(raw);
  if (!cleaned || cleaned.includes('tikurpay.example')) {
    return DEFAULT_TIKUR_PAY_VERIFY_URL;
  }
  try {
    const parsed = new URL(cleaned);
    const path = parsed.pathname.replace(/\/+$/, '');
    if (path === '' || path === '/api' || path === '/v1') {
      parsed.pathname = '/api/verify';
    }
    return parsed.toString();
  } catch {
    return DEFAULT_TIKUR_PAY_VERIFY_URL;
  }
}

function resolveTikurPayEnv(): { url: string; key: string; webhookSecret: string } {
  const rawUrl =
    process.env.TIKUR_PAY_API_URL ||
    process.env.TIKURPAY_API_URL ||
    '';

  const url = normalizeTikurPayUrl(rawUrl);

  const rawKey =
    process.env.TIKUR_PAY_API_KEY ||
    process.env.TIKURPAY_API_KEY ||
    process.env.TIKUR_PAY_KEY ||
    process.env.TIKUR_PAY_SECRET ||
    process.env.TIKURPAY_SECRET ||
    process.env.TIKUR_API_KEY ||
    '';

  const key = stripWrappingQuotes(rawKey).replace(/^Bearer\s+/i, '').trim();

  const webhookSecret = stripWrappingQuotes(
    process.env.TIKUR_PAY_WEBHOOK_SECRET ||
      process.env.TIKURPAY_WEBHOOK_SECRET ||
      ''
  );

  return { url, key, webhookSecret };
}

function isRealTikurPayConfigured(): { url: string; key: string } | null {
  const { url, key } = resolveTikurPayEnv();
  if (!key) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return { url, key };
  } catch {
    return null;
  }
}

export function getVerifierMode(): 'live' | 'mock' {
  return isRealTikurPayConfigured() ? 'live' : 'mock';
}

export function getTikurPayDiagnostics(): TikurPayDiagnostics {
  const { url, key, webhookSecret } = resolveTikurPayEnv();
  let apiUrlHost: string | null = null;
  let validUrl = false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      apiUrlHost = `${parsed.host}${parsed.pathname}`;
      validUrl = true;
    }
  } catch {
    validUrl = false;
  }
  const hasApiKey = key.length > 0;
  return {
    mode: hasApiKey && validUrl ? 'live' : 'mock',
    hasApiKey,
    hasApiUrl: validUrl,
    hasWebhookSecret: webhookSecret.length > 0,
    apiUrlHost,
  };
}

export function verifyTikurPayWebhookSignature(rawBody: string, signatureHeader: string): boolean {
  const { webhookSecret } = resolveTikurPayEnv();
  if (!webhookSecret || !signatureHeader) return false;
  const cleanSig = signatureHeader.replace(/^sha256=/i, '').trim();
  const expected = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBody)
    .digest('hex');

  const a = Buffer.from(cleanSig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function matchesMaskedAccount(observedRaw: string, expectedAccount: string): boolean {
  const cleanedObserved = observedRaw.replace(/[\s\-+]/g, '').toUpperCase();
  const cleanedExpected = expectedAccount.replace(/[\s\-+]/g, '').toUpperCase();
  if (!cleanedObserved || !cleanedExpected) return false;
  if (!/[*X]{2,}/.test(cleanedObserved)) return false;

  const escapedPattern = cleanedObserved
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/[*X]+/g, '.*');

  try {
    const regex = new RegExp(`^${escapedPattern}$`);
    if (regex.test(cleanedExpected)) return true;
    if (cleanedExpected.startsWith('0') && regex.test(`251${cleanedExpected.slice(1)}`)) {
      return true;
    }
    if (cleanedExpected.startsWith('251') && regex.test(`0${cleanedExpected.slice(3)}`)) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function isReceiverMatching(
  observedNameOrCombined: string | null,
  observedAccount: string | null,
  accounts: CompanyAccounts
): boolean {
  const combined = [observedNameOrCombined, observedAccount].filter(Boolean).join(' ').trim();
  if (!combined) return false;

  const normObserved = combined.replace(/[\s\-+]/g, '').toLowerCase();
  const candidates = [accounts.telebirr, accounts.accountName]
    .filter(Boolean)
    .map((c) => c.replace(/[\s\-+]/g, '').toLowerCase());

  if (
    candidates.some((c) => {
      if (!c) return false;
      const tail = c.length >= 9 ? c.slice(-9) : c;
      return normObserved.includes(c) || normObserved.includes(tail);
    })
  ) {
    return true;
  }

  // Handle masked Telebirr accounts returned by receipt APIs (e.g. 0935****03, 2519****403)
  for (const field of [observedAccount, observedNameOrCombined]) {
    if (!field) continue;
    if (matchesMaskedAccount(field, accounts.telebirr)) {
      return true;
    }
  }

  const nameTokens = accounts.accountName
    .toLowerCase()
    .split(/\s+/)
    .filter((tok) => tok.length >= 3);
  if (nameTokens.length >= 2 && nameTokens.every((tok) => combined.toLowerCase().includes(tok))) {
    return true;
  }

  return false;
}

function isDateRecent(observedDateIso: string | null): boolean {
  if (!observedDateIso) return false;
  const ts = Date.parse(observedDateIso);
  if (Number.isNaN(ts)) return false;
  const now = Date.now();
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  const fiveMinFutureMs = 5 * 60 * 1000;
  return ts >= now - thirtyDaysMs && ts <= now + fiveMinFutureMs;
}

export function detectBankCode(paymentMethod: string, transactionLink: string): string {
  const lower = transactionLink.toLowerCase();
  if (lower.includes('ethiotelecom') || lower.includes('telebirr')) return 'telebirr';
  if (lower.includes('cbebirr')) return 'cbe_birr';
  if (lower.includes('mbreciept.cbe') || lower.includes('cbe.com') || /\bft[0-9a-z]{6,}/i.test(transactionLink)) {
    return 'cbe';
  }
  if (lower.includes('mpesa')) return 'mpesa';
  if (lower.includes('awash')) return 'awash';
  if (lower.includes('abyssinia') || lower.includes('boa')) return 'boa';
  if (lower.includes('dashen')) return 'dashen';
  if (paymentMethod === 'tikur_pay') return 'telebirr';
  return paymentMethod;
}

function toTikurPayBankCode(bankCode: string): string | undefined {
  if (bankCode === 'cbe_birr') return 'cbebirr';
  if (bankCode === 'tikur_pay') return undefined;
  return bankCode;
}

function formatBankDisplayName(bankCode: string): string {
  switch (bankCode) {
    case 'telebirr':
      return 'Ethio Telecom Telebirr';
    case 'cbe':
      return 'Commercial Bank of Ethiopia (CBE)';
    case 'cbe_birr':
      return 'CBE Birr';
    case 'mpesa':
      return 'Safaricom M-Pesa Ethiopia';
    case 'awash':
      return 'Awash Bank';
    case 'boa':
      return 'Bank of Abyssinia (BOA)';
    case 'dashen':
      return 'Dashen Bank';
    default:
      return 'Tikur Pay';
  }
}

function extractReceiptReference(transactionLink: string): string {
  const trimmed = transactionLink.trim();
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      const paramRef =
        parsed.searchParams.get('id') ||
        parsed.searchParams.get('tx') ||
        parsed.searchParams.get('txn') ||
        parsed.searchParams.get('ref');
      if (paramRef) return paramRef.toUpperCase();
      const lastSeg = parsed.pathname.split('/').filter(Boolean).pop();
      if (lastSeg) return lastSeg.toUpperCase();
    } catch {
      // ignore parse fallback
    }
  }
  return trimmed.slice(0, 32).toUpperCase();
}

export function normalizeTikurPayPayload(
  raw: Record<string, unknown>,
  expectedAmountEtb: number,
  accounts: CompanyAccounts,
  fallbackBankCode: string
): TikurPayVerificationResult {
  const data =
    raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data)
      ? (raw.data as Record<string, unknown>)
      : raw;

  const isExplicitVerified = data.verified === true || raw.verified === true;
  const observedStatus = String(
    data.status ??
      data.paymentStatus ??
      data.state ??
      (isExplicitVerified ? 'verified' : raw.success === true ? 'completed' : 'unknown')
  ).toLowerCase();

  const rawAmount = data.amount ?? data.totalAmount ?? data.settledAmount;
  const observedAmountEtb =
    typeof rawAmount === 'number'
      ? rawAmount
      : typeof rawAmount === 'string'
        ? Number(rawAmount.replace(/[^\d.]/g, ''))
        : null;

  const observedReceiverName =
    typeof data.receiverName === 'string'
      ? data.receiverName
      : typeof data.receiver === 'string'
        ? data.receiver
        : typeof data.creditedPartyName === 'string'
          ? data.creditedPartyName
          : typeof data.merchantName === 'string'
            ? data.merchantName
            : null;

  const observedReceiverAccount =
    typeof data.receiverAccount === 'string'
      ? data.receiverAccount
      : typeof data.receiverPhone === 'string'
        ? data.receiverPhone
        : typeof data.creditedPartyAccountNo === 'string'
          ? data.creditedPartyAccountNo
          : typeof data.merchantAccount === 'string'
            ? data.merchantAccount
            : typeof data.to === 'string'
              ? data.to
              : null;

  const observedReceiver =
    [observedReceiverName, observedReceiverAccount].filter(Boolean).join(' · ') || null;

  const observedPayerName =
    typeof data.senderName === 'string'
      ? data.senderName
      : typeof data.payerName === 'string'
        ? data.payerName
        : null;

  const observedBankName =
    typeof data.bankName === 'string'
      ? data.bankName
      : typeof data.bank === 'string'
        ? data.bank
        : formatBankDisplayName(fallbackBankCode);

  const rawDate =
    data.timestamp ?? data.verified_at ?? data.date ?? data.paidAt ?? data.paymentDate ?? null;
  const observedDateIso =
    typeof rawDate === 'string'
      ? rawDate
      : typeof rawDate === 'number' && Number.isFinite(rawDate)
        ? new Date(rawDate < 1e12 ? rawDate * 1000 : rawDate).toISOString()
        : null;

  const observedReference =
    typeof data.reference === 'string'
      ? data.reference
      : typeof data.verificationId === 'string'
        ? data.verificationId
        : null;

  const statusOk =
    isExplicitVerified ||
    ['completed', 'success', 'successful', 'paid', 'verified'].includes(observedStatus);

  const amountOk =
    observedAmountEtb !== null &&
    Number.isFinite(observedAmountEtb) &&
    observedAmountEtb >= expectedAmountEtb;

  const receiverOk = isReceiverMatching(observedReceiverName, observedReceiverAccount, accounts);
  // Official /api/verify omits date in some bank responses; accept when explicitly verified by Tikur PAY
  const dateOk = observedDateIso ? isDateRecent(observedDateIso) : statusOk;
  const allPassed = statusOk && amountOk && receiverOk && dateOk;

  const gatewayMsg =
    typeof data.message === 'string'
      ? data.message
      : typeof raw.message === 'string'
        ? raw.message
        : typeof raw.error === 'string'
          ? raw.error
          : null;

  return {
    outcome: allPassed ? 'verified' : 'pending_review',
    provider: 'tikur_pay',
    checks: { statusOk, amountOk, receiverOk, dateOk },
    observedStatus,
    observedAmountEtb,
    observedReceiver,
    observedPayerName,
    observedBankName,
    observedDateIso,
    observedReference,
    reason: allPassed
      ? 'Payment automatically verified and settled via Tikur PAY.'
      : gatewayMsg
        ? `Tikur PAY notice (${gatewayMsg}); routed to review.`
        : 'One or more Tikur PAY checks (status, amount, receiver, or date) did not match; routed to review.',
  };
}

export async function verifyWithTikurPay(params: {
  transactionLink: string;
  expectedAmountEtb: number;
  accounts: CompanyAccounts;
  paymentMethod: string;
  orderCode: string;
}): Promise<TikurPayVerificationResult> {
  const liveConfig = isRealTikurPayConfigured();
  const bankCode = detectBankCode(params.paymentMethod, params.transactionLink);

  if (liveConfig) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      const trimmedRef = params.transactionLink.trim();
      const apiBankCode = toTikurPayBankCode(bankCode);

      const requestBody: Record<string, unknown> = {
        reference: trimmedRef,
        transactionLink: trimmedRef,
        paymentNumber: params.orderCode,
        expectedAmount: params.expectedAmountEtb,
        currency: 'ETB',
      };
      if (apiBankCode) {
        requestBody.bank = apiBankCode;
      }

      const response = await fetch(liveConfig.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': liveConfig.key,
          Authorization: `Bearer ${liveConfig.key}`,
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });
      clearTimeout(timeout);

      const rawText = await response.text();
      let raw: Record<string, unknown> = {};
      try {
        raw = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        raw = {};
      }

      if (!response.ok) {
        const apiError =
          typeof raw.error === 'string'
            ? raw.error
            : typeof raw.message === 'string'
              ? raw.message
              : `HTTP ${response.status}`;

        return {
          outcome: 'pending_review',
          provider: 'tikur_pay',
          checks: { statusOk: false, amountOk: false, receiverOk: false, dateOk: false },
          observedStatus: `HTTP_${response.status}`,
          observedAmountEtb: null,
          observedReceiver: null,
          observedBankName: formatBankDisplayName(bankCode),
          observedDateIso: null,
          observedReference: extractReceiptReference(params.transactionLink),
          reason: `Tikur PAY returned ${apiError}; queued for review.`,
        };
      }

      return normalizeTikurPayPayload(raw, params.expectedAmountEtb, params.accounts, bankCode);
    } catch (error) {
      return {
        outcome: 'pending_review',
        provider: 'tikur_pay',
        checks: { statusOk: false, amountOk: false, receiverOk: false, dateOk: false },
        observedStatus: 'network_error',
        observedAmountEtb: null,
        observedReceiver: null,
        observedBankName: formatBankDisplayName(bankCode),
        observedDateIso: null,
        observedReference: extractReceiptReference(params.transactionLink),
        reason: `Tikur PAY connection error (${error instanceof Error ? error.message : 'timeout'}); routed to review.`,
      };
    }
  }

  // Mock Verifier matching exact tikurpays.et Telebirr response format until TIKUR_PAY_API_KEY is added
  const lower = params.transactionLink.toLowerCase();
  const nowIso = new Date().toISOString();
  const ref = extractReceiptReference(params.transactionLink);
  const bankName = formatBankDisplayName('telebirr');
  const expectedReceiverDisplay = `${params.accounts.accountName} (${params.accounts.telebirr})`;

  if (lower.includes('wrong-amount') || lower.includes('underpaid')) {
    return {
      outcome: 'pending_review',
      provider: 'mock',
      checks: { statusOk: true, amountOk: false, receiverOk: true, dateOk: true },
      observedStatus: 'completed',
      observedAmountEtb: Math.max(20, params.expectedAmountEtb - 50),
      observedReceiver: expectedReceiverDisplay,
      observedPayerName: 'Verified Sender',
      observedBankName: bankName,
      observedDateIso: nowIso,
      observedReference: ref,
      reason: `Paid amount did not match package price (${params.expectedAmountEtb} ETB). Sent to review.`,
    };
  }

  if (lower.includes('wrong-account') || lower.includes('mismatch')) {
    return {
      outcome: 'pending_review',
      provider: 'mock',
      checks: { statusOk: true, amountOk: true, receiverOk: false, dateOk: true },
      observedStatus: 'completed',
      observedAmountEtb: params.expectedAmountEtb,
      observedReceiver: 'Unrecognized Account (0999887766)',
      observedPayerName: 'Verified Sender',
      observedBankName: bankName,
      observedDateIso: nowIso,
      observedReference: ref,
      reason: `Receiver account did not match ${params.accounts.accountName} (${params.accounts.telebirr}). Sent to review.`,
    };
  }

  if (lower.includes('expired') || lower.includes('old-date')) {
    const oldDate = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000).toISOString();
    return {
      outcome: 'pending_review',
      provider: 'mock',
      checks: { statusOk: true, amountOk: true, receiverOk: true, dateOk: false },
      observedStatus: 'completed',
      observedAmountEtb: params.expectedAmountEtb,
      observedReceiver: expectedReceiverDisplay,
      observedPayerName: 'Verified Sender',
      observedBankName: bankName,
      observedDateIso: oldDate,
      observedReference: ref,
      reason: 'Transaction date is older than 30 days. Sent to review.',
    };
  }

  if (lower.includes('fail') || lower.includes('pending') || lower.includes('unclear')) {
    return {
      outcome: 'pending_review',
      provider: 'mock',
      checks: { statusOk: false, amountOk: false, receiverOk: false, dateOk: true },
      observedStatus: 'pending',
      observedAmountEtb: null,
      observedReceiver: null,
      observedBankName: bankName,
      observedDateIso: nowIso,
      observedReference: ref,
      reason: 'Transaction status unclear in mock Tikur PAY check. Routed to review.',
    };
  }

  const looksLikeValidReceipt =
    lower.includes('ethiotelecom') ||
    lower.includes('telebirr') ||
    lower.includes('cbe.com') ||
    lower.includes('mbreciept') ||
    lower.includes('mpesa') ||
    lower.includes('tikur') ||
    lower.includes('valid') ||
    lower.includes('paid') ||
    lower.includes('txn') ||
    /\bft[0-9a-z]{6,}/i.test(params.transactionLink);

  if (!looksLikeValidReceipt) {
    return {
      outcome: 'pending_review',
      provider: 'mock',
      checks: { statusOk: false, amountOk: false, receiverOk: false, dateOk: false },
      observedStatus: 'unrecognized_format',
      observedAmountEtb: null,
      observedReceiver: null,
      observedBankName: bankName,
      observedDateIso: null,
      observedReference: ref,
      reason: 'Unrecognized receipt link format; queued for review.',
    };
  }

  return {
    outcome: 'verified',
    provider: 'mock',
    checks: { statusOk: true, amountOk: true, receiverOk: true, dateOk: true },
    observedStatus: 'completed',
    observedAmountEtb: params.expectedAmountEtb,
    observedReceiver: expectedReceiverDisplay,
    observedPayerName: 'Verified Customer',
    observedBankName: bankName,
    observedDateIso: nowIso,
    observedReference: ref,
    reason: 'Payment automatically verified and settled via Mock Tikur PAY.',
  };
}
