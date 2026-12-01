import { type DependencyCheck, runCheck } from '@disastermap/shared';
import { Pool, type PoolConfig } from 'pg';

export interface DatabasePoolOptions {
  connectionString: string;
  max?: number;
  connectionTimeoutMillis?: number;
  statementTimeoutMillis?: number;
  queryTimeoutMillis?: number;
  applicationName?: string;
  onError?: (error: Error) => void;
}

export function createDatabasePool(options: DatabasePoolOptions): Pool {
  const statementTimeoutMillis = options.statementTimeoutMillis;

  const config: PoolConfig = {
    connectionString: options.connectionString,
    max: options.max ?? 10,
    connectionTimeoutMillis: options.connectionTimeoutMillis ?? 5000,
    idleTimeoutMillis: 30_000,
    application_name: options.applicationName ?? 'disastermap',
    keepAlive: true,
    ...(statementTimeoutMillis
      ? {
          statement_timeout: statementTimeoutMillis,
          query_timeout: options.queryTimeoutMillis ?? statementTimeoutMillis + 1000,
        }
      : {}),
  };

  const pool = new Pool(config);

  if (options.onError) {
    pool.on('error', options.onError);
  }

  return pool;
}

export async function checkPostgres(pool: Pool, timeoutMs = 2000): Promise<DependencyCheck> {
  return runCheck(
    async () => {
      const result = await pool.query<{ version: string }>(
        "SELECT current_setting('server_version') AS version",
      );
      const version = result.rows[0]?.version;

      return version ? `PostgreSQL ${version}` : 'PostgreSQL';
    },
    { timeoutMs },
  );
}

export async function checkPostgis(pool: Pool, timeoutMs = 2000): Promise<DependencyCheck> {
  return runCheck(
    async () => {
      const result = await pool.query<{ postgis_version: string }>(
        'SELECT postgis_version() AS postgis_version',
      );
      const version = result.rows[0]?.postgis_version;

      if (!version) {
        throw new Error('PostGIS extension is not installed');
      }

      return `PostGIS ${version}`;
    },
    { timeoutMs },
  );
}

export async function closeDatabase(pool: Pool): Promise<void> {
  await pool.end();
}
