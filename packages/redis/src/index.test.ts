import type { Redis } from 'ioredis';
import { describe, expect, it, vi } from 'vitest';
import { checkRedis } from './index.js';

function fakeRedis(ping: () => Promise<string>): Redis {
  return { ping: vi.fn(ping) } as unknown as Redis;
}

describe('redis checks', () => {
  it('is up when PING returns PONG', async () => {
    const check = await checkRedis(fakeRedis(async () => 'PONG'));

    expect(check).toMatchObject({ status: 'up', detail: 'PING PONG' });
  });

  it('is down when the server answers with something else', async () => {
    const check = await checkRedis(fakeRedis(async () => 'NOPE'));

    expect(check).toMatchObject({ status: 'down', error: 'Unexpected PING response: NOPE' });
  });

  it('is down when the client cannot connect', async () => {
    const check = await checkRedis(
      fakeRedis(async () => {
        throw new Error('ECONNREFUSED');
      }),
    );

    expect(check).toMatchObject({ status: 'down', error: 'ECONNREFUSED' });
  });
});
