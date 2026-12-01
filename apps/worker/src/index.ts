import { loadEnvFile, parseEnv, workerEnvSchema } from '@disastermap/config';
import {
  checkPostgis,
  checkPostgres,
  closeDatabase,
  createDatabasePool,
} from '@disastermap/database';
import { closePrismaClient, createPrismaClient } from '@disastermap/database/prisma';
import { ProviderHealthService } from '@disastermap/ingest';
import { createLogger } from '@disastermap/logger';
import { checkRedis, closeRedis, createRedisClient } from '@disastermap/redis';
import { SERVICE_NAMES } from '@disastermap/shared';
import { createWorkerHealthServer } from './health-server.js';

loadEnvFile();

const env = parseEnv(workerEnvSchema);
const logger = createLogger({
  name: SERVICE_NAMES.worker,
  level: env.LOG_LEVEL,
  base: { version: env.SERVICE_VERSION, environment: env.NODE_ENV },
});

const pool = createDatabasePool({
  connectionString: env.DATABASE_URL,
  max: env.DATABASE_POOL_MAX,
  connectionTimeoutMillis: env.DATABASE_CONNECTION_TIMEOUT_MS,
  statementTimeoutMillis: env.DATABASE_STATEMENT_TIMEOUT_MS,
  applicationName: SERVICE_NAMES.worker,
  onError: (error) => logger.error({ err: error }, 'database pool error'),
});

const redis = createRedisClient({
  url: env.REDIS_URL,
  keyPrefix: env.REDIS_KEY_PREFIX,
  onError: (error) => logger.error({ err: error }, 'redis client error'),
});

const prisma = createPrismaClient(pool);
const providerHealth = new ProviderHealthService(prisma);

const server = createWorkerHealthServer({
  service: SERVICE_NAMES.worker,
  version: env.SERVICE_VERSION,
  startedAt: Date.now(),
  checks: {
    database: (timeoutMs) => checkPostgres(pool, timeoutMs ?? env.HEALTHCHECK_TIMEOUT_MS),
    postgis: (timeoutMs) => checkPostgis(pool, timeoutMs ?? env.HEALTHCHECK_TIMEOUT_MS),
    redis: (timeoutMs) => checkRedis(redis, timeoutMs ?? env.HEALTHCHECK_TIMEOUT_MS),
  },
  getProviderHealth: () => providerHealth.list(),
  onError: (error) => logger.error({ err: error }, 'worker health server error'),
});

server.listen(env.WORKER_HEALTH_PORT, env.WORKER_HEALTH_HOST, () => {
  logger.info(
    { host: env.WORKER_HEALTH_HOST, port: env.WORKER_HEALTH_PORT },
    'worker health server listening',
  );
  logger.info('worker ready, no job handlers registered');
});

server.on('error', (error) => {
  logger.fatal({ err: error }, 'worker health server failed');
  process.exit(1);
});

let shuttingDown = false;

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  logger.info({ signal }, 'worker shutting down');

  const forceExit = setTimeout(() => {
    logger.error('graceful shutdown timed out');
    process.exit(1);
  }, 10_000);
  forceExit.unref();

  server.close(async (error) => {
    if (error) {
      logger.error({ err: error }, 'worker health server failed to close');
    }

    await Promise.allSettled([closePrismaClient(prisma), closeRedis(redis), closeDatabase(pool)]);
    logger.info('worker stopped');
    clearTimeout(forceExit);
    process.exit(error ? 1 : 0);
  });
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'unhandled rejection');
  process.exit(1);
});

process.on('uncaughtException', (error) => {
  logger.fatal({ err: error }, 'uncaught exception');
  process.exit(1);
});
