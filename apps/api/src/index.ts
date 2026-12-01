import { apiEnvSchema, loadEnvFile, parseEnv } from '@disastermap/config';
import {
  checkPostgis,
  checkPostgres,
  closeDatabase,
  createDatabasePool,
} from '@disastermap/database';
import { closePrismaClient, createPrismaClient } from '@disastermap/database/prisma';
import { createLogger } from '@disastermap/logger';
import { checkRedis, closeRedis, createRedisClient } from '@disastermap/redis';
import { SERVICE_NAMES } from '@disastermap/shared';
import { createApp } from './app.js';
import { DisasterService } from './services/disaster-service.js';

loadEnvFile();

const env = parseEnv(apiEnvSchema);
const logger = createLogger({
  name: SERVICE_NAMES.api,
  level: env.LOG_LEVEL,
  base: { version: env.SERVICE_VERSION, environment: env.NODE_ENV },
});

const pool = createDatabasePool({
  connectionString: env.DATABASE_URL,
  max: env.DATABASE_POOL_MAX,
  connectionTimeoutMillis: env.DATABASE_CONNECTION_TIMEOUT_MS,
  statementTimeoutMillis: env.DATABASE_STATEMENT_TIMEOUT_MS,
  applicationName: SERVICE_NAMES.api,
  onError: (error) => logger.error({ err: error }, 'database pool error'),
});

const redis = createRedisClient({
  url: env.REDIS_URL,
  keyPrefix: env.REDIS_KEY_PREFIX,
  onError: (error) => logger.error({ err: error }, 'redis client error'),
});

const prisma = createPrismaClient(pool);
const disaster = new DisasterService(prisma);

const startedAt = Date.now();
const app = createApp({
  logger,
  service: SERVICE_NAMES.api,
  version: env.SERVICE_VERSION,
  environment: env.NODE_ENV,
  corsOrigins: env.CORS_ORIGINS,
  trustProxy: env.TRUST_PROXY,
  exposeErrors: env.NODE_ENV !== 'production',
  startedAt,
  healthTimeoutMs: env.HEALTHCHECK_TIMEOUT_MS,
  cacheMaxAgeSeconds: env.API_CACHE_MAX_AGE_SECONDS,
  rateLimit: {
    enabled: env.API_RATE_LIMIT_ENABLED,
    windowMs: env.API_RATE_LIMIT_WINDOW_MS,
    max: env.API_RATE_LIMIT_MAX,
  },
  disaster,
  checks: {
    database: (timeoutMs) => checkPostgres(pool, timeoutMs ?? env.HEALTHCHECK_TIMEOUT_MS),
    postgis: (timeoutMs) => checkPostgis(pool, timeoutMs ?? env.HEALTHCHECK_TIMEOUT_MS),
    redis: (timeoutMs) => checkRedis(redis, timeoutMs ?? env.HEALTHCHECK_TIMEOUT_MS),
  },
});

const server = app.listen(env.PORT, env.HOST, () => {
  logger.info({ host: env.HOST, port: env.PORT }, 'api listening');
});

server.requestTimeout = 30_000;
server.headersTimeout = 35_000;
server.keepAliveTimeout = 5000;

server.on('error', (error) => {
  logger.fatal({ err: error }, 'http server error');
  process.exit(1);
});

let shuttingDown = false;

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  logger.info({ signal }, 'api shutting down');

  const forceExit = setTimeout(() => {
    logger.error('graceful shutdown timed out');
    process.exit(1);
  }, 10_000);
  forceExit.unref();

  server.close(async (error) => {
    if (error) {
      logger.error({ err: error }, 'http server failed to close');
    }

    await Promise.allSettled([closePrismaClient(prisma), closeDatabase(pool), closeRedis(redis)]);
    logger.info('api stopped');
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
