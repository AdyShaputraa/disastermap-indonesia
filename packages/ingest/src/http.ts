export interface HttpRequest {
  url: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  body?: string;
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
  url: string;
  fromCache?: boolean;
}

export interface HttpClient {
  request(request: HttpRequest): Promise<HttpResponse>;
}

export interface Sleep {
  (milliseconds: number): Promise<void>;
}

export const defaultSleep: Sleep = (milliseconds) =>
  new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });

export type FetchLike = (
  input: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body?: string;
    signal: AbortSignal;
  },
) => Promise<{
  status: number;
  url: string;
  headers: { forEach(callback: (value: string, key: string) => void): void };
  text(): Promise<string>;
}>;

export interface FetchHttpClientOptions {
  timeoutMs?: number;
  userAgent?: string;
  fetchImpl?: FetchLike;
}

export class FetchHttpClient implements HttpClient {
  private readonly timeoutMs: number;
  private readonly userAgent: string;
  private readonly fetchImpl: FetchLike;

  constructor(options: FetchHttpClientOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.userAgent =
      options.userAgent ??
      'DisasterMap-Indonesia/0.1 (+https://github.com/AdyShaputraa/disastermap-indonesia)';
    this.fetchImpl = options.fetchImpl ?? (fetch as unknown as FetchLike);
  }

  async request(request: HttpRequest): Promise<HttpResponse> {
    const response = await this.fetchImpl(request.url, {
      method: request.method ?? 'GET',
      headers: {
        'user-agent': this.userAgent,
        ...request.headers,
      },
      ...(request.body === undefined ? {} : { body: request.body }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    const headers: Record<string, string> = {};
    response.headers.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });

    return {
      status: response.status,
      headers,
      body: await response.text(),
      url: response.url,
    };
  }
}

export class HttpError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly responseBody?: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export function assertHttpSuccess(response: HttpResponse): void {
  if (response.status < 200 || response.status >= 300) {
    throw new HttpError(
      `HTTP ${response.status} for ${response.url}`,
      response.status,
      response.body.slice(0, 500),
    );
  }
}
