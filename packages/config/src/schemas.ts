import { z } from 'zod';

export const nodeEnvSchema = z.enum(['development', 'test', 'production']).default('development');

export const logLevelSchema = z
  .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
  .default('info');

const portSchema = z.coerce.number().int().min(1).max(65535);

const versionSchema = z.string().min(1).default('0.1.0');

const booleanish = z
  .enum(['true', 'false'])
  .default('true')
  .transform((value) => value === 'true');

const trustProxy = z
  .union([
    z.enum(['true', 'false']).transform((value) => value === 'true'),
    z.coerce.number().int().min(0).max(10),
  ])
  .default(true);

function csvList(defaultValue: string) {
  return z
    .string()
    .default(defaultValue)
    .transform((value) =>
      value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
    );
}

function isPostgresUrl(value: string): boolean {
  return /^postgres(ql)?:\/\/.+/.test(value);
}

function isRedisUrl(value: string): boolean {
  return /^rediss?:\/\/.+/.test(value);
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:';
  } catch {
    return false;
  }
}

const databaseShape = {
  DATABASE_URL: z
    .string()
    .min(1)
    .refine(isPostgresUrl, 'must be a postgres:// or postgresql:// connection string'),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  DATABASE_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(100).max(60_000).default(5000),
  DATABASE_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(15_000),
};

const redisShape = {
  REDIS_URL: z.string().min(1).refine(isRedisUrl, 'must be a redis:// or rediss:// URL'),
  REDIS_KEY_PREFIX: z.string().min(1).default('disastermap'),
};

export const apiEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema,
  LOG_LEVEL: logLevelSchema,
  SERVICE_VERSION: versionSchema,
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: portSchema.default(3001),
  CORS_ORIGINS: csvList(
    'http://localhost:3000,http://127.0.0.1:3000,http://localhost:8080,http://127.0.0.1:8080',
  ),
  TRUST_PROXY: trustProxy,
  HEALTHCHECK_TIMEOUT_MS: z.coerce.number().int().min(100).max(60_000).default(2000),
  API_RATE_LIMIT_ENABLED: booleanish,
  API_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(3_600_000).default(60_000),
  API_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(100_000).default(300),
  API_CACHE_MAX_AGE_SECONDS: z.coerce.number().int().min(0).max(3600).default(15),
  ...databaseShape,
  ...redisShape,
});

export const workerEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema,
  LOG_LEVEL: logLevelSchema,
  SERVICE_VERSION: versionSchema,
  WORKER_HEALTH_HOST: z.string().min(1).default('0.0.0.0'),
  WORKER_HEALTH_PORT: portSchema.default(3002),
  HEALTHCHECK_TIMEOUT_MS: z.coerce.number().int().min(100).max(60_000).default(2000),
  ...databaseShape,
  ...redisShape,
});

export const webEnvSchema = z.object({
  NODE_ENV: nodeEnvSchema,
  SERVICE_VERSION: versionSchema,
  INTERNAL_API_URL: z
    .string()
    .refine(isHttpUrl, 'must be an http:// or https:// URL')
    .default('http://127.0.0.1:3001'),
  NEXT_PUBLIC_API_BASE_URL: z.string().min(1).default('/api'),
  NEXT_PUBLIC_APP_NAME: z.string().min(1).default('DisasterMap Indonesia'),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;
export type WorkerEnv = z.infer<typeof workerEnvSchema>;
export type WebEnv = z.infer<typeof webEnvSchema>;
