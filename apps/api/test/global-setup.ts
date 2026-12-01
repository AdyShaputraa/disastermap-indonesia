import { execSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabasePool } from '@disastermap/database';
import { TEST_DATABASE_URL } from '../src/test/database-url.js';

const packageDirectory = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const databasePackageDirectory = resolve(packageDirectory, '../../packages/database');

function adminUrlFor(url: string): string {
  const adminUrl = new URL(url);
  adminUrl.pathname = '/postgres';
  return adminUrl.toString();
}

async function waitForPostgres(url: string, attempts = 30): Promise<void> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const pool = createDatabasePool({
      connectionString: url,
      max: 1,
      connectionTimeoutMillis: 2000,
      applicationName: 'disastermap-api-test-setup',
    });

    try {
      await pool.query('SELECT 1');
      await pool.end();
      return;
    } catch (error) {
      lastError = error;
      await pool.end().catch(() => undefined);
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

  const pool = createDatabasePool({
    connectionString: adminUrlFor(url),
    max: 1,
    applicationName: 'disastermap-api-test-setup',
  });

  try {
    const exists = await pool.query('SELECT 1 FROM pg_database WHERE datname = $1', [databaseName]);

    if (exists.rowCount === 0) {
      await pool.query(`CREATE DATABASE "${databaseName}"`);
    }
  } finally {
    await pool.end();
  }
}

export async function setup(): Promise<void> {
  await waitForPostgres(adminUrlFor(TEST_DATABASE_URL));
  await ensureTestDatabase(TEST_DATABASE_URL);

  execSync('pnpm exec prisma migrate deploy', {
    cwd: databasePackageDirectory,
    env: {
      ...process.env,
      DATABASE_URL: TEST_DATABASE_URL,
    },
    stdio: 'inherit',
  });
}
