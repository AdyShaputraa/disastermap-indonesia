import { execSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { closeRedis, createRedisClient } from '@disastermap/redis';
import { Client } from 'pg';
import { TEST_DATABASE_URL } from './database-url.js';
import { TEST_REDIS_URL } from './redis-url.js';

const packageDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const repositoryRoot = resolve(packageDirectory, '../..');

function adminUrlFor(url: string): string {
  const adminUrl = new URL(url);
  adminUrl.pathname = '/postgres';
  return adminUrl.toString();
}

async function waitForPostgres(url: string, attempts = 30): Promise<void> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const client = new Client({ connectionString: url, connectionTimeoutMillis: 2000 });

    try {
      await client.connect();
      await client.query('SELECT 1');
      await client.end();
      return;
    } catch (error) {
      lastError = error;
      await client.end().catch(() => undefined);
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 1000));
    }
  }

  throw new Error(`PostgreSQL did not become ready after ${attempts} attempts`, {
    cause: lastError,
  });
}

async function ensureTestDatabase(url: string): Promise<void> {
  const parsed = new URL(url);
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ''));

  if (!/^[A-Za-z0-9_]+$/.test(databaseName)) {
    throw new Error(`Unsafe test database name: ${databaseName}`);
  }

  const admin = new Client({ connectionString: adminUrlFor(url) });

  await admin.connect();
  try {
    const exists = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [
      databaseName,
    ]);

    if (exists.rowCount === 0) {
      await admin.query(`CREATE DATABASE "${databaseName}"`);
    }
  } finally {
    await admin.end();
  }
}

async function prepareRedis(url: string): Promise<void> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= 30; attempt += 1) {
    const redis = createRedisClient({ url });

    try {
      await redis.ping();
      await redis.flushdb();
      await closeRedis(redis);
      return;
    } catch (error) {
      lastError = error;
      await closeRedis(redis).catch(() => undefined);
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 1000));
    }
  }

  throw new Error('Redis did not become ready', { cause: lastError });
}

export async function setup(): Promise<void> {
  await waitForPostgres(adminUrlFor(TEST_DATABASE_URL));
  await ensureTestDatabase(TEST_DATABASE_URL);
  execSync('pnpm --filter @disastermap/database exec prisma migrate deploy', {
    cwd: repositoryRoot,
    env: {
      ...process.env,
      DATABASE_URL: TEST_DATABASE_URL,
    },
    stdio: 'inherit',
  });
  await prepareRedis(TEST_REDIS_URL);
}
