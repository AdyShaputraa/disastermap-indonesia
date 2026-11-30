import type { HttpClient, HttpRequest, HttpResponse } from '../src/http.js';

export class FakeHttpClient implements HttpClient {
  readonly calls: HttpRequest[] = [];

  constructor(
    private readonly handler: (request: HttpRequest) => Promise<HttpResponse> | HttpResponse,
  ) {}

  async request(request: HttpRequest): Promise<HttpResponse> {
    this.calls.push(request);
    return this.handler(request);
  }
}

export function jsonResponse(
  body: unknown,
  status = 200,
  url = 'https://provider.test/data',
): HttpResponse {
  return {
    status,
    body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
    url,
  };
}

export function textResponse(
  body: string,
  status = 200,
  url = 'https://provider.test/data',
): HttpResponse {
  return {
    status,
    body,
    headers: { 'content-type': 'text/plain' },
    url,
  };
}
