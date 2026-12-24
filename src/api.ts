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

  const response = await fetch(url, {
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
