export const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? '/api';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export type ApiParamValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | readonly string[]
  | readonly number[];

export type ApiParams = Record<string, ApiParamValue>;

export function buildApiUrl(path: string, params?: ApiParams): string {
  const url = new URL(`${API_BASE}${path}`, window.location.origin);

  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value === undefined || value === null || value === '') {
        continue;
      }

      url.searchParams.set(key, Array.isArray(value) ? value.join(',') : String(value));
    }
  }

  return `${url.pathname}${url.search}`;
}

export async function fetchJson<T>(
  path: string,
  params?: ApiParams,
  signal?: AbortSignal,
): Promise<T> {
  const timeout = AbortSignal.timeout(30_000);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let response: Response;

  try {
    response = await fetch(buildApiUrl(path, params), {
      headers: { accept: 'application/json' },
      cache: 'no-store',
      signal: combined,
    });
  } catch (error) {
    if (timeout.aborted && !signal?.aborted) {
      throw new ApiError(408, 'The request timed out. Check the API and retry.');
    }

    throw error;
  }

  if (!response.ok) {
    let message = `Request failed with HTTP ${response.status}`;

    try {
      const body = (await response.json()) as {
        error?: { message?: string };
      };
      message = body.error?.message ?? message;
    } catch {
      // Keep the status message when the response is not JSON.
    }

    throw new ApiError(response.status, message);
  }

  return (await response.json()) as T;
}
