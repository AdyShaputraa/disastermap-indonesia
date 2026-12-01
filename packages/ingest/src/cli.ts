import { loadEnvFile } from '@disastermap/config';
import { closeDatabase, createDatabasePool } from '@disastermap/database';
import {
  closePrismaClient,
  createPrismaClient,
  type PrismaClient,
} from '@disastermap/database/prisma';
import { createLogger } from '@disastermap/logger';
import { closeRedis, createRedisClient } from '@disastermap/redis';
import { RedisCache } from './cache.js';
import { parseIngestEnv } from './config.js';
import { ProviderHealthService } from './health.js';
import { IngestionPipeline, type ProviderRunResult } from './pipeline.js';
import { createProviderRuntimes } from './registry.js';
import { PROVIDER_IDS, type ProviderId } from './types.js';

loadEnvFile();

const env = parseIngestEnv();
const logger = createLogger({
  name: 'disastermap-ingest',
  level: env.LOG_LEVEL,
  base: { environment: env.NODE_ENV },
});

const pool = createDatabasePool({
  connectionString: env.DATABASE_URL,
  statementTimeoutMillis: env.DATABASE_STATEMENT_TIMEOUT_MS,
  applicationName: 'disastermap-ingest',
  onError: (error) => logger.error({ err: error }, 'database pool error'),
});
const prisma: PrismaClient = createPrismaClient(pool);
const redis = createRedisClient({
  url: env.REDIS_URL,
  onError: (error) => logger.error({ err: error }, 'redis client error'),
});
const cache = env.INGEST_CACHE_ENABLED ? new RedisCache(redis) : undefined;
const runtimes = createProviderRuntimes(env);

async function listProviderHealth(): Promise<void> {
  const health = new ProviderHealthService(prisma);
  process.stdout.write(`${JSON.stringify(await health.list(), null, 2)}\n`);
}

async function runProviders(providerArg: string | undefined): Promise<ProviderRunResult[]> {
  const providers: ProviderId[] =
    providerArg && providerArg !== 'all' ? [parseProvider(providerArg)] : [...PROVIDER_IDS];
  const pipeline = new IngestionPipeline({
    prisma,
    runtimes,
    logger,
    ...(cache ? { cache } : {}),
    http: {
      timeoutMs: env.INGEST_HTTP_TIMEOUT_MS,
      userAgent: env.INGEST_USER_AGENT,
    },
    retry: {
      attempts: env.INGEST_HTTP_RETRIES,
      baseDelayMs: env.INGEST_HTTP_RETRY_BASE_MS,
    },
    onCacheError: (error) => logger.warn({ err: error }, 'ingestion cache error'),
  });
  const results = await pipeline.runAll(providers, {
    since: new Date(Date.now() - env.INGEST_LOOKBACK_DAYS * 86_400_000),
  });

  process.stdout.write(`${JSON.stringify(results, null, 2)}\n`);

  return results;
}

function parseProvider(value: string): ProviderId {
  if (!(PROVIDER_IDS as readonly string[]).includes(value)) {
    throw new Error(
      `Unknown provider "${value}". Expected one of: ${PROVIDER_IDS.join(', ')}, all`,
    );
  }

  return value as ProviderId;
}

async function main(): Promise<void> {
  const command = process.argv[2];

  if (command === 'health') {
    await listProviderHealth();
    return;
  }

  const results = await runProviders(command);

  if (results.some((result) => result.status === 'failed')) {
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    logger.fatal({ err: error }, 'ingestion CLI failed');
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.allSettled([closePrismaClient(prisma), closeRedis(redis), closeDatabase(pool)]);
  });
