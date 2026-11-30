import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';

const packageDirectory = dirname(fileURLToPath(import.meta.url));

config({
  path: resolve(packageDirectory, '../../../.env'),
  override: false,
  quiet: true,
});

function resolveTestDatabaseUrl(): string {
  if (process.env.TEST_DATABASE_URL) {
    return process.env.TEST_DATABASE_URL;
  }

  const base = process.env.DATABASE_URL;

  if (base) {
    const url = new URL(base);
    url.pathname = '/disastermap_test';
    return url.toString();
  }

  return 'postgresql://disastermap:disastermap@127.0.0.1:5432/disastermap_test';
}

export const TEST_DATABASE_URL = resolveTestDatabaseUrl();
