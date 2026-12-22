import crypto from 'node:crypto';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  return process.env.SESSION_SECRET?.trim() || EPHEMERAL_SECRET;
}

export function normalizeEthiopianPhone(raw: string): string | null {
  const cleaned = raw.replace(/[\s\-()]/g, '');
  if (/^\+251[79]\d{8}$/.test(cleaned)) {
    return cleaned;
  }
  if (/^251[79]\d{8}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  if (/^0[79]\d{8}$/.test(cleaned)) {
    return `+251${cleaned.slice(1)}`;
  }
  if (/^[79]\d{8}$/.test(cleaned)) {
    return `+251${cleaned}`;
  }
  return null;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function hashOtp(phone: string, code: string): string {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(`${phone}:${code}`)
    .digest('hex');
}

export function verifyOtpHash(phone: string, code: string, storedHex: string): boolean {
  const actual = Buffer.from(hashOtp(phone, code), 'hex');
  const expected = Buffer.from(storedHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export interface AuthTokenPayload {
  sub: number | 'admin';
  role: 'customer' | 'admin';
  phone?: string;
  exp: number;
}

export const SESSION_TTL_SECONDS = 30 * 60;

export function signSessionToken(
  payload: Omit<AuthTokenPayload, 'exp'>,
  ttlSeconds = SESSION_TTL_SECONDS
): string {
  const fullPayload: AuthTokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): AuthTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as AuthTokenPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function generateReferralCode(fullName: string): string {
  const prefix = fullName
    .replace(/[^a-zA-Z0-9]/g, '')
    .toUpperCase()
    .slice(0, 4)
    .padEnd(4, 'A');
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `ADEY-${prefix}-${suffix}`;
}

export function generateOrderCode(): string {
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `ADY-${rand}`;
}

/**
 * Canonicalizes a transaction URL or reference string so the same payment receipt
 * cannot be submitted twice with trivial URL casing, trailing slash, or param tweaks.
 */
export function canonicalizeTransactionRef(rawInput: string): { valid: boolean; ref: string; reason?: string } {
  const trimmed = rawInput.trim();
  if (trimmed.length < 6 || trimmed.length > 500) {
    return { valid: false, ref: '', reason: 'Transaction link must be between 6 and 500 characters.' };
  }

  const lower = trimmed.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:')) {
    return { valid: false, ref: '', reason: 'Unsupported URL scheme.' };
  }

  if (lower.startsWith('http://') || lower.startsWith('https://')) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { valid: false, ref: '', reason: 'Only http/https transaction links are accepted.' };
      }

      // Check for common receipt query parameters first
      const receiptParamKeys = ['id', 'tx', 'txn', 'ref', 'reference', 'receipt', 'trx'];
      for (const key of receiptParamKeys) {
        const val = parsed.searchParams.get(key);
        if (val && val.trim().length >= 4) {
          return {
            valid: true,
            ref: `${parsed.hostname.toLowerCase()}::${val.trim().toLowerCase()}`,
          };
        }
      }

      // Otherwise normalize host + pathname + sorted query params
      const cleanPath = parsed.pathname.replace(/\/+$/, '').toLowerCase();
      const sortedParams = Array.from(parsed.searchParams.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k.toLowerCase()}=${v.trim().toLowerCase()}`)
        .join('&');

      return {
        valid: true,
        ref: `${parsed.hostname.toLowerCase()}${cleanPath}${sortedParams ? `?${sortedParams}` : ''}`,
      };
    } catch {
      return { valid: false, ref: '', reason: 'Invalid transaction URL format.' };
    }
  }

  // Fallback for plain receipt/reference codes if user enters one
  return {
    valid: true,
    ref: trimmed.replace(/\s+/g, '').toLowerCase(),
  };
}
