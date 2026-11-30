import { type DependencyCheck, runCheck } from '@disastermap/shared';
import { Redis } from 'ioredis';

export interface RedisClientOptions {
  url: string;
  keyPrefix?: string;
  maxRetriesPerRequest?: number;
  onError?: (error: Error) => void;
}

export function createRedisClient(options: RedisClientOptions): Redis {
  const client = new Redis(options.url, {
    keyPrefix: options.keyPrefix,
    lazyConnect: true,
    maxRetriesPerRequest: options.maxRetriesPerRequest ?? 3,
    enableReadyCheck: true,
    connectTimeout: 5000,
    retryStrategy: (attempt) => Math.min(attempt * 200, 2000),
  });

  if (options.onError) {
    client.on('error', options.onError);
  }

  return client;
}

export async function checkRedis(client: Redis, timeoutMs = 2000): Promise<DependencyCheck> {
  return runCheck(
    async () => {
      const response = await client.ping();

      if (response !== 'PONG') {
        throw new Error(`Unexpected PING response: ${response}`);
      }

      return 'PING PONG';
    },
    { timeoutMs },
  );
}

export async function closeRedis(client: Redis): Promise<void> {
  if (client.status === 'end') {
    return;
  }

  try {
    await client.quit();
  } catch {
    client.disconnect();
  }
}
