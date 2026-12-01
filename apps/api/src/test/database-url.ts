import { loadEnvFile } from '@disastermap/config';

loadEnvFile();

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
