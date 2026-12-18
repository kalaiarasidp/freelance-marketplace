import createClient from 'openapi-fetch';
import type { AuthSuccess, ErrorResponse } from './types';
import type { paths } from './schema';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly requestId?: string;
  public readonly details?: Record<string, string[]>;

  constructor(params: {
    status: number;
    message: string;
    code?: string;
    requestId?: string;
    details?: Record<string, string[]>;
  }) {
    super(params.message);
    this.name = 'ApiClientError';
    this.status = params.status;
    this.code = params.code ?? 'API_ERROR';
    this.requestId = params.requestId;
    this.details = params.details;
  }
}

const API_ORIGIN = (
  (import.meta.env.VITE_API_ORIGIN as string | undefined) ?? ''
).replace(/\/+$/, '');

export const API_BASE_URL = `${API_ORIGIN}/api`;

export function getSocketOrigin(): string {
  return API_ORIGIN || '/';
}

let inMemoryAccessToken: string | null = null;
let inFlightRefresh: Promise<AuthSuccess['data'] | null> | null = null;
let onSessionExpiredCallback: (() => void) | null = null;

export function getAccessToken(): string | null {
  return inMemoryAccessToken;
}

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export function setSessionExpiredHandler(handler: (() => void) | null): void {
  onSessionExpiredCallback = handler;
}

function isAuthLifecycleUrl(url: string): boolean {
  return (
    url.includes('/auth/login') ||
    url.includes('/auth/register') ||
    url.includes('/auth/refresh') ||
    url.includes('/auth/logout')
  );
}

/**
 * Single-flight silent refresh: concurrent callers share one in-flight POST /api/auth/refresh
 * request so rotating refresh tokens never trigger server-side token-family reuse detection.
 */
export async function refreshAccessToken(): Promise<AuthSuccess['data'] | null> {
  if (inFlightRefresh) {
    return inFlightRefresh;
  }

  inFlightRefresh = (async () => {
    try {
      const response = await globalThis.fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });

      if (!response.ok) {
        setAccessToken(null);
        return null;
      }

      const payload = (await response.json()) as AuthSuccess;
      setAccessToken(payload.data.accessToken);
      return payload.data;
    } catch {
      setAccessToken(null);
      return null;
    } finally {
      inFlightRefresh = null;
    }
  })();

  return inFlightRefresh;
}

async function authAwareFetch(request: Request): Promise<Response> {
  const sendWithToken = (req: Request, token: string | null): Promise<Response> => {
    const headers = new Headers(req.headers);
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    return globalThis.fetch(new Request(req, { headers, credentials: 'include' }));
  };

  const retryClone = request.clone();
  const initialResponse = await sendWithToken(request, inMemoryAccessToken);

  if (initialResponse.status !== 401 || isAuthLifecycleUrl(request.url)) {
    return initialResponse;
  }

  const refreshed = await refreshAccessToken();
  if (!refreshed) {
    onSessionExpiredCallback?.();
    return initialResponse;
  }

  return sendWithToken(retryClone, refreshed.accessToken);
}

export const apiClient = createClient<paths>({
  baseUrl: API_BASE_URL,
  credentials: 'include',
  fetch: authAwareFetch,
});

export function unwrapApiResponse<TData>(result: {
  data?: TData;
  error?: unknown;
  response: Response;
}): TData {
  if (result.response.ok && result.data !== undefined) {
    return result.data;
  }

  const errPayload = result.error as Partial<ErrorResponse> | undefined;
  throw new ApiClientError({
    status: result.response.status,
    message: errPayload?.message ?? `Request failed (${result.response.status})`,
    code: errPayload?.code ?? 'HTTP_ERROR',
    requestId: errPayload?.requestId,
    details: errPayload?.details,
  });
}

export function normalizeError(err: unknown): ApiClientError {
  if (err instanceof ApiClientError) {
    return err;
  }
  if (err instanceof Error) {
    return new ApiClientError({ status: 0, message: err.message, code: 'NETWORK_ERROR' });
  }
  return new ApiClientError({
    status: 0,
    message: 'An unexpected error occurred',
    code: 'UNKNOWN_ERROR',
  });
}
