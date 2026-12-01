import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { findWorkspaceRoot } from './files.js';
import { apiEnvSchema, webEnvSchema, workerEnvSchema } from './schemas.js';
import { parseEnv } from './validate.js';

const databaseUrl = 'postgresql://disastermap:secret@localhost:5432/disastermap';
const redisUrl = 'redis://localhost:6379';

describe('parseEnv', () => {
  it('applies safe defaults for api configuration', () => {
    const env = parseEnv(apiEnvSchema, { DATABASE_URL: databaseUrl, REDIS_URL: redisUrl });

    expect(env.NODE_ENV).toBe('development');
    expect(env.LOG_LEVEL).toBe('info');
    expect(env.PORT).toBe(3001);
    expect(env.HOST).toBe('0.0.0.0');
    expect(env.TRUST_PROXY).toBe(true);
    expect(env.CORS_ORIGINS).toEqual([
      'http://localhost:3000',
      'http://127.0.0.1:3000',
      'http://localhost:8080',
      'http://127.0.0.1:8080',
    ]);
    expect(env.DATABASE_POOL_MAX).toBe(10);
    expect(env.DATABASE_STATEMENT_TIMEOUT_MS).toBe(15_000);
    expect(env.API_RATE_LIMIT_ENABLED).toBe(true);
    expect(env.API_RATE_LIMIT_WINDOW_MS).toBe(60_000);
    expect(env.API_RATE_LIMIT_MAX).toBe(300);
    expect(env.API_CACHE_MAX_AGE_SECONDS).toBe(15);
    expect(env.REDIS_KEY_PREFIX).toBe('disastermap');
  });

  it('coerces ports, numbers, and comma separated origins', () => {
    const env = parseEnv(apiEnvSchema, {
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
      PORT: '4100',
      DATABASE_POOL_MAX: '25',
      DATABASE_STATEMENT_TIMEOUT_MS: '25000',
      TRUST_PROXY: 'false',
      API_RATE_LIMIT_ENABLED: 'false',
      API_RATE_LIMIT_MAX: '50',
      CORS_ORIGINS: ' https://disastermap.id , https://admin.disastermap.id ',
    });

    expect(env.PORT).toBe(4100);
    expect(env.DATABASE_POOL_MAX).toBe(25);
    expect(env.DATABASE_STATEMENT_TIMEOUT_MS).toBe(25_000);
    expect(env.API_RATE_LIMIT_ENABLED).toBe(false);
    expect(env.API_RATE_LIMIT_MAX).toBe(50);
    expect(env.TRUST_PROXY).toBe(false);
    expect(env.CORS_ORIGINS).toEqual(['https://disastermap.id', 'https://admin.disastermap.id']);
  });

  it('accepts a numeric proxy hop count', () => {
    const env = parseEnv(apiEnvSchema, {
      DATABASE_URL: databaseUrl,
      REDIS_URL: redisUrl,
      TRUST_PROXY: '2',
    });

    expect(env.TRUST_PROXY).toBe(2);
  });

  it('reports every invalid variable in one error', () => {
    expect(() => parseEnv(apiEnvSchema, { DATABASE_URL: 'mysql://localhost/db' })).toThrowError(
      /DATABASE_URL[\s\S]*REDIS_URL/,
    );
  });

  it('rejects a redis url with the wrong protocol', () => {
    expect(() =>
      parseEnv(apiEnvSchema, { DATABASE_URL: databaseUrl, REDIS_URL: 'http://localhost:6379' }),
    ).toThrowError(/REDIS_URL/);
  });
});

describe('service specific schemas', () => {
  it('defaults the worker health server to port 3002', () => {
    const env = parseEnv(workerEnvSchema, { DATABASE_URL: databaseUrl, REDIS_URL: redisUrl });

    expect(env.WORKER_HEALTH_PORT).toBe(3002);
    expect(env.WORKER_HEALTH_HOST).toBe('0.0.0.0');
  });

  it('defaults web configuration for local development', () => {
    const env = parseEnv(webEnvSchema, {});

    expect(env.INTERNAL_API_URL).toBe('http://127.0.0.1:3001');
    expect(env.NEXT_PUBLIC_API_BASE_URL).toBe('/api');
  });

  it('rejects an internal api url that is not http', () => {
    expect(() => parseEnv(webEnvSchema, { INTERNAL_API_URL: 'api:3001' })).toThrowError(
      /INTERNAL_API_URL/,
    );
  });
});

describe('findWorkspaceRoot', () => {
  it('walks up to the directory containing pnpm-workspace.yaml', () => {
    const expected = fileURLToPath(new URL('../../../', import.meta.url));

    expect(findWorkspaceRoot()).toBe(expected.replace(/[\\/]$/, ''));
  });
});
