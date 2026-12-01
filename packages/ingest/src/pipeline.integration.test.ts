import { closeDatabase, createDatabasePool } from '@disastermap/database';
import {
  closePrismaClient,
  createPrismaClient,
  type PrismaClient,
} from '@disastermap/database/prisma';
import { closeRedis, createRedisClient } from '@disastermap/redis';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TEST_DATABASE_URL } from '../test/database-url.js';
import { FakeHttpClient, jsonResponse } from '../test/http-helpers.js';
import { TEST_REDIS_URL } from '../test/redis-url.js';
import { RedisCache } from './cache.js';
import { ProviderHealthService } from './health.js';
import { IngestionPipeline } from './pipeline.js';
import { BmkgAdapter, BnpbCkanAdapter, OsmAdapter, UsgsAdapter } from './providers/index.js';
import type { ProviderRuntime, ProviderRuntimes } from './registry.js';
import type { ProviderAdapter, ProviderId, ProviderKind, ProviderLogger } from './types.js';

const logger: ProviderLogger = {
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
};

// Synthetic fixtures based on the documented provider schemas. They are not
// live captures, and the suite never calls a provider.
const bmkgLatest = {
  Infogempa: {
    gempa: {
      Tanggal: '30 Nov 2026',
      Jam: '19:28:04 WIB',
      DateTime: '2026-11-30T12:28:04+00:00',
      Coordinates: '-5.34,104.59',
      Lintang: '5.34 LS',
      Bujur: '104.59 BT',
      Magnitude: '4.1',
      Kedalaman: '4 km',
      Wilayah: 'Pusat gempa berada di darat 19 km barat laut Tanggamus',
      Potensi: 'Gempa ini dirasakan untuk diteruskan pada masyarakat',
    },
  },
};
const bmkgRecent = { Infogempa: { gempa: [] } };
const usgsFixture = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      id: 'us-test-1',
      properties: {
        mag: 4.2,
        place: '19 km northwest of Tanggamus, Indonesia',
        time: Date.UTC(2026, 10, 30, 12, 30, 0),
        url: 'https://earthquake.usgs.gov/earthquakes/eventpage/us-test-1',
        alert: null,
        tsunami: 0,
        title: 'M 4.2 - 19 km northwest of Tanggamus, Indonesia',
        type: 'earthquake',
      },
      geometry: { type: 'Point', coordinates: [104.59, -5.34, 10] },
    },
  ],
};
const osmFixture = {
  elements: [
    {
      type: 'node',
      id: 1001,
      lat: -6.1754,
      lon: 106.8272,
      tags: { amenity: 'hospital', name: 'Rumah Sakit Contoh' },
    },
    {
      type: 'way',
      id: 2002,
      center: { lat: -6.2, lon: 106.85 },
      tags: { amenity: 'clinic', name: 'Klinik Contoh' },
    },
  ],
};
const bnpbPackage = {
  success: true,
  result: {
    id: 'f61d78e5-04c6-4ce8-9acf-e425dadc1f4d',
    name: 'data-bencana-indonesia',
    title: 'Kompilasi Data Kejadian dan Dampak Bencana',
    resources: [
      {
        id: '5dfcae7e-acb3-4548-82b5-61d876ea478a',
        name: 'Jumlah Kejadian Bencana Menurut Provinsi Tahun 2010-2024',
        url: 'https://data.bnpb.go.id/dataset/example/resource/download/data.xlsx',
      },
    ],
  },
};
const bnpbData = {
  success: true,
  result: {
    total: 1,
    records: [
      {
        'Kode Wilayah Provinsi': 11,
        'Nama Provinsi': 'ACEH',
        Latitude: 4.6951,
        Longitude: 96.9103,
        '2023.0': 236,
        '2024.0': 99,
      },
    ],
  },
};

function dummyRuntime(id: ProviderId, kind: ProviderKind): ProviderRuntime {
  return {
    adapter: {
      id,
      kind,
      documentationUrl: 'https://docs.test',
      isConfigured: () => false,
      fetch: async () => [],
    },
    rateLimitMs: 0,
    cacheTtlSeconds: 60,
  };
}

function buildRuntimes(overrides: Partial<ProviderRuntimes> = {}): ProviderRuntimes {
  return {
    bmkg: {
      adapter: new BmkgAdapter({ baseUrl: 'https://bmkg.test' }),
      rateLimitMs: 0,
      cacheTtlSeconds: 60,
    },
    bnpb_ckan: {
      adapter: new BnpbCkanAdapter({ baseUrl: 'https://bnpb.test' }),
      rateLimitMs: 0,
      cacheTtlSeconds: 60,
    },
    nasa_firms: dummyRuntime('nasa_firms', 'event'),
    usgs: {
      adapter: new UsgsAdapter({ now: () => new Date('2026-11-30T13:00:00.000Z') }),
      rateLimitMs: 0,
      cacheTtlSeconds: 60,
    },
    gdacs: dummyRuntime('gdacs', 'event'),
    osm: {
      adapter: new OsmAdapter({
        enabled: true,
        bbox: { west: 95, south: -11, east: 141, north: 6 },
      }),
      rateLimitMs: 0,
      cacheTtlSeconds: 60,
    },
    ...overrides,
  };
}

function fixtureHandler(request: { url: string; method?: string }) {
  if (request.url.includes('autogempa.json')) {
    return jsonResponse(bmkgLatest);
  }
  if (request.url.includes('gempaterkini.json')) {
    return jsonResponse(bmkgRecent);
  }
  if (request.url.includes('earthquake.usgs.gov')) {
    return jsonResponse(usgsFixture);
  }
  if (request.url.includes('overpass-api.de')) {
    return jsonResponse(osmFixture);
  }
  if (request.url.includes('package_show')) {
    return jsonResponse(bnpbPackage);
  }
  if (request.url.includes('datastore_search')) {
    return jsonResponse(bnpbData);
  }
  return jsonResponse({ error: 'not found' }, 404);
}

let pool: ReturnType<typeof createDatabasePool>;
let prisma: PrismaClient;
let redis: ReturnType<typeof createRedisClient>;
let cache!: RedisCache;

function createPipeline(overrides: Partial<ProviderRuntimes> = {}): {
  pipeline: IngestionPipeline;
  http: FakeHttpClient;
} {
  const http = new FakeHttpClient(fixtureHandler);
  const pipeline = new IngestionPipeline({
    prisma,
    cache,
    baseHttpClient: http,
    runtimes: buildRuntimes(overrides),
    logger,
    retry: { attempts: 1 },
  });

  return { pipeline, http };
}

beforeAll(async () => {
  pool = createDatabasePool({
    connectionString: TEST_DATABASE_URL,
    applicationName: 'disastermap-ingest-integration',
  });
  prisma = createPrismaClient(pool);
  redis = createRedisClient({ url: TEST_REDIS_URL });
  cache = new RedisCache(redis);
});

beforeEach(async () => {
  vi.clearAllMocks();
  await pool.query(
    'TRUNCATE TABLE ingestion_runs, provider_health, event_sources, ingested_events, disaster_statistics, facilities RESTART IDENTITY CASCADE',
  );
  await redis.flushdb();
});

afterAll(async () => {
  await closePrismaClient(prisma);
  await closeRedis(redis);
  await closeDatabase(pool);
});

describe('ingestion pipeline', () => {
  it('ingests BMKG idempotently and serves repeat requests from Redis cache', async () => {
    const { pipeline, http } = createPipeline();

    const first = await pipeline.run('bmkg');
    const second = await pipeline.run('bmkg');

    expect(first.status).toBe('succeeded');
    expect(first.counts.inserted).toBe(1);
    expect(second.status).toBe('succeeded');
    expect(second.counts.updated).toBe(1);

    const events = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM ingested_events',
    );
    const sources = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM event_sources',
    );
    const bmkgCalls = http.calls.filter((call) => call.url.includes('autogempa.json'));

    expect(events.rows[0]?.count).toBe(1);
    expect(sources.rows[0]?.count).toBe(1);
    expect(bmkgCalls).toHaveLength(1);
    expect(logger.error).not.toHaveBeenCalled();

    const health = await new ProviderHealthService(prisma).get('bmkg');
    const runs = await prisma.ingestionRun.findMany({ where: { provider: 'BMKG' } });

    expect(health.status).toBe('healthy');
    expect(runs).toHaveLength(2);
    expect(runs.every((run) => run.status === 'SUCCEEDED')).toBe(true);
  });

  it('deduplicates the same earthquake across providers', async () => {
    const { pipeline } = createPipeline();

    await pipeline.run('bmkg');
    const usgs = await pipeline.run('usgs');

    expect(usgs.status).toBe('succeeded');
    expect(usgs.counts.skipped).toBe(1);

    const events = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM ingested_events',
    );
    const sources = await pool.query<{ count: number }>(
      'SELECT count(*)::int AS count FROM event_sources',
    );
    const merged = await pool.query<{ provider_count: number }>(
      'SELECT count(*)::int AS provider_count FROM event_sources WHERE event_id = (SELECT id FROM ingested_events LIMIT 1)',
    );

    expect(events.rows[0]?.count).toBe(1);
    expect(sources.rows[0]?.count).toBe(2);
    expect(merged.rows[0]?.provider_count).toBe(2);
  });

  it('upserts OSM facilities and BNPB statistics idempotently', async () => {
    const { pipeline } = createPipeline();

    const osmFirst = await pipeline.run('osm');
    const osmSecond = await pipeline.run('osm');
    const bnpbFirst = await pipeline.run('bnpb_ckan');
    const bnpbSecond = await pipeline.run('bnpb_ckan');

    expect(osmFirst.counts.inserted).toBe(2);
    expect(osmSecond.counts.updated).toBe(2);
    expect(bnpbFirst.counts.inserted).toBe(2);
    expect(bnpbSecond.counts.updated).toBe(2);

    const facilities = await pool.query<{ count: number; source: string }>(
      "SELECT count(*)::int AS count, min(source) AS source FROM facilities WHERE source = 'osm'",
    );
    const statistics = await pool.query<{ count: number; metric: string }>(
      "SELECT count(*)::int AS count, min(metric) AS metric FROM disaster_statistics WHERE provider = 'bnpb_ckan'",
    );

    expect(facilities.rows[0]).toMatchObject({ count: 2, source: 'osm' });
    expect(statistics.rows[0]).toMatchObject({ count: 2, metric: 'disaster_count' });

    const health = await new ProviderHealthService(prisma).list();
    expect(health.find((item) => item.provider === 'osm')?.status).toBe('healthy');
    expect(health.find((item) => item.provider === 'bnpb_ckan')?.status).toBe('healthy');
  });

  it('records failures and marks the provider unhealthy', async () => {
    const failingAdapter: ProviderAdapter = {
      id: 'bmkg',
      kind: 'event',
      documentationUrl: 'https://data.bmkg.go.id/gempabumi/',
      isConfigured: () => true,
      fetch: async () => {
        throw new Error('provider down');
      },
    };
    const { pipeline } = createPipeline({
      bmkg: { adapter: failingAdapter, rateLimitMs: 0, cacheTtlSeconds: 60 },
    });

    const first = await pipeline.run('bmkg');
    const second = await pipeline.run('bmkg');

    expect(first.status).toBe('failed');
    expect(second.status).toBe('failed');
    expect(second.error).toBe('provider down');

    const run = await prisma.ingestionRun.findFirst({
      where: { provider: 'BMKG' },
      orderBy: { startedAt: 'desc' },
    });
    const health = await new ProviderHealthService(prisma).get('bmkg');

    expect(run?.status).toBe('FAILED');
    expect(health.status).toBe('unhealthy');
    expect(health.consecutiveFailures).toBe(2);
    expect(health.lastError).toBe('provider down');
  });

  it('skips unconfigured providers without making a request', async () => {
    const { pipeline } = createPipeline();

    const result = await pipeline.run('nasa_firms');
    const health = await new ProviderHealthService(prisma).get('nasa_firms');
    const run = await prisma.ingestionRun.findFirst({ where: { provider: 'NASA_FIRMS' } });

    expect(result.status).toBe('skipped');
    expect(run?.status).toBe('SKIPPED');
    expect(health.status).toBe('unconfigured');
  });
});
