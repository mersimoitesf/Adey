import { auth } from './lib/firebase';

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

type UnauthorizedListener = (url: string) => void;
let unauthorizedListener: UnauthorizedListener | null = null;

export function setUnauthorizedListener(listener: UnauthorizedListener | null): void {
  unauthorizedListener = listener;
}

const DEFAULT_REMOTE_API_ORIGIN =
  'https://ais-pre-4u5f4hl4frg2baeolutkxw-460710561985.europe-west2.run.app';

const EXTERNAL_FRONTEND_HOSTS = new Set([
  'third-burner-64flp.firebaseapp.com',
  'third-burner-64flp.web.app',
  'adey1.vercel.app',
]);

function resolveApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const rawBase = (import.meta.env.VITE_API_BASE_URL || '').trim();
  if (rawBase) {
    try {
      const parsed = new URL(rawBase);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
        return `${parsed.origin}${normalizedPath}`;
      }
    } catch {
      // Ignore invalid override and check host fallback
    }
  }
  if (typeof window !== 'undefined' && EXTERNAL_FRONTEND_HOSTS.has(window.location.hostname)) {
    return `${DEFAULT_REMOTE_API_ORIGIN}${normalizedPath}`;
  }
  return normalizedPath;
}

export async function apiRequest<T>(
  url: string,
  options: {
    method?: string;
    body?: unknown;
    token?: string | null;
    requireFirebaseAuth?: boolean;
  } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let usedAuth = false;
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
    usedAuth = true;
  } else if (options.requireFirebaseAuth) {
    await auth.authStateReady();
    const currentUser = auth.currentUser;
    if (!currentUser) {
      throw new ApiError('Please sign in with Google first.', 401);
    }
    const idToken = await currentUser.getIdToken();
    headers.Authorization = `Bearer ${idToken}`;
    usedAuth = true;
  }

  const response = await fetch(resolveApiUrl(url), {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    if (response.status === 401 && usedAuth && unauthorizedListener) {
      unauthorizedListener(url);
    }
    throw new ApiError(String(data.error || `Request failed (${response.status})`), response.status);
  }

  return data as T;
}
