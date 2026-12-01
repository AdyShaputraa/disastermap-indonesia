import { describe, expect, it } from 'vitest';
import { FetchHttpClient, type FetchLike } from './http.js';

function response(body: string, status = 200): Awaited<ReturnType<FetchLike>> {
  return {
    status,
    url: 'https://example.test/data',
    headers: {
      forEach(callback) {
        callback('application/json', 'content-type');
      },
    },
    text: async () => body,
  };
}

describe('FetchHttpClient', () => {
  it('sends the configured user agent and normalizes response headers', async () => {
    let sentHeaders: Record<string, string> | undefined;
    const fetchImpl: FetchLike = async (_input, init) => {
      sentHeaders = init.headers;
      return response('{"ok":true}');
    };
    const client = new FetchHttpClient({ userAgent: 'DisasterMap-Test/1.0', fetchImpl });

    const result = await client.request({ url: 'https://example.test/data' });

    expect(sentHeaders).toMatchObject({ 'user-agent': 'DisasterMap-Test/1.0' });
    expect(result).toMatchObject({ status: 200, body: '{"ok":true}' });
    expect(result.headers['content-type']).toBe('application/json');
  });

  it('aborts a request after the configured timeout', async () => {
    const fetchImpl: FetchLike = (_input, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => {
          reject(new Error('aborted by timeout'));
        });
      });
    const client = new FetchHttpClient({ timeoutMs: 10, fetchImpl });

    await expect(client.request({ url: 'https://example.test/slow' })).rejects.toThrow(
      'aborted by timeout',
    );
  });

  it('passes the method and body through unchanged', async () => {
    let sentMethod: string | undefined;
    let sentBody: string | undefined;
    const fetchImpl: FetchLike = async (_input, init) => {
      sentMethod = init.method;
      sentBody = init.body;
      return response('ok');
    };
    const client = new FetchHttpClient({ fetchImpl });

    await client.request({
      url: 'https://example.test/search',
      method: 'POST',
      body: 'q=test',
    });

    expect(sentMethod).toBe('POST');
    expect(sentBody).toBe('q=test');
  });
});
