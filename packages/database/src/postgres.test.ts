import type { Pool } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import { checkPostgis, checkPostgres } from './postgres.js';

function fakePool(rows: Record<string, unknown>[]): Pool {
  return { query: vi.fn().mockResolvedValue({ rows }) } as unknown as Pool;
}

describe('database checks', () => {
  it('reports the PostgreSQL server version', async () => {
    const check = await checkPostgres(fakePool([{ version: '17.6' }]));

    expect(check).toMatchObject({ status: 'up', detail: 'PostgreSQL 17.6' });
  });

  it('reports the PostGIS version', async () => {
    const check = await checkPostgis(fakePool([{ postgis_version: '3.6.2 abc' }]));

    expect(check).toMatchObject({ status: 'up', detail: 'PostGIS 3.6.2 abc' });
  });

  it('fails when the PostGIS extension is missing', async () => {
    const check = await checkPostgis(fakePool([{}]));

    expect(check.status).toBe('down');
    expect(check.error).toBe('PostGIS extension is not installed');
  });

  it('reports connection errors without throwing', async () => {
    const pool = {
      query: vi.fn().mockRejectedValue(new Error('connection refused')),
    } as unknown as Pool;

    const check = await checkPostgres(pool);

    expect(check).toMatchObject({ status: 'down', error: 'connection refused' });
  });
});
