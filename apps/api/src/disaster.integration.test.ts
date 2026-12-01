import { closeDatabase, createDatabasePool } from '@disastermap/database';
import {
  closePrismaClient,
  createPrismaClient,
  type PrismaClient,
} from '@disastermap/database/prisma';
import { createLogger } from '@disastermap/logger';
import type { DependencyCheck } from '@disastermap/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from './app.js';
import { DisasterService } from './services/disaster-service.js';
import { TEST_DATABASE_URL } from './test/database-url.js';

const up: DependencyCheck = { status: 'up', latencyMs: 1 };

const EVENT_EARTHQUAKE = '11111111-1111-4111-8111-111111111111';
const EVENT_FLOOD = '22222222-2222-4222-8222-222222222222';
const EVENT_WILDFIRE = '33333333-3333-4333-8333-333333333333';

let pool: ReturnType<typeof createDatabasePool>;
let prisma: PrismaClient;

function buildApp() {
  return createApp({
    logger: createLogger({ name: 'disastermap-api-integration', level: 'silent', pretty: false }),
    service: 'disastermap-api',
    version: '0.1.0',
    environment: 'test',
    corsOrigins: ['http://localhost:3000'],
    trustProxy: false,
    exposeErrors: true,
    startedAt: Date.now() - 5000,
    healthTimeoutMs: 500,
    cacheMaxAgeSeconds: 15,
    rateLimit: { enabled: false, windowMs: 60_000, max: 1000 },
    checks: {
      database: async () => up,
      postgis: async () => up,
      redis: async () => up,
    },
    disaster: new DisasterService(prisma),
  });
}

async function seed(): Promise<void> {
  await pool.query(
    `
    INSERT INTO ingested_events
      (id, dedup_key, hazard, title, description, severity, magnitude, occurred_at,
       country_code, location, first_seen_at, last_seen_at, updated_at)
    VALUES
      ($1, 'dedup:earthquake', 'earthquake', 'M 5.6 Jakarta earthquake',
       'Strong shaking felt across Jakarta', 'severe', 5.6, '2026-11-30T10:00:00Z',
       'IDN', ST_SetSRID(ST_MakePoint(106.8272, -6.1754), 4326), now(), now(), now()),
      ($2, 'dedup:flood', 'flood', 'Flood in Surabaya',
       'River overflow after heavy rain', 'moderate', NULL, '2026-11-29T08:00:00Z',
       'IDN', ST_SetSRID(ST_MakePoint(112.7521, -7.2575), 4326), now(), now(), now()),
      ($3, 'dedup:wildfire', 'wildfire', 'Forest fire in Riau',
       NULL, 'extreme', NULL, '2026-11-28T04:00:00Z',
       'IDN', ST_SetSRID(ST_MakePoint(101.7, 0.5), 4326), now(), now(), now())
  `,
    [EVENT_EARTHQUAKE, EVENT_FLOOD, EVENT_WILDFIRE],
  );

  await pool.query(
    `
    INSERT INTO event_sources
      (id, event_id, provider, external_id, source_url, raw_payload, fetched_at, last_seen_at)
    VALUES
      (gen_random_uuid(), $1, 'usgs', 'usgs:1', 'https://example.test/usgs/1', '{}'::jsonb, now(), now()),
      (gen_random_uuid(), $1, 'bmkg', 'bmkg:1', 'https://example.test/bmkg/1', '{}'::jsonb, now(), now()),
      (gen_random_uuid(), $2, 'gdacs', 'gdacs:1', 'https://example.test/gdacs/1', '{}'::jsonb, now(), now()),
      (gen_random_uuid(), $3, 'nasa_firms', 'firms:1', 'https://example.test/firms/1', '{}'::jsonb, now(), now())
  `,
    [EVENT_EARTHQUAKE, EVENT_FLOOD, EVENT_WILDFIRE],
  );

  await pool.query(`
    INSERT INTO facilities
      (id, code, name, type, status, address, capacity, source, source_id, source_url,
       raw_payload, last_synced_at, location, updated_at)
    VALUES
      (gen_random_uuid(), 'facility-jakarta', 'Jakarta Central Hospital', 'hospital', 'active',
       'Jl. Sudirman', 120, 'osm', 'osm:node/1', 'https://example.test/osm/1', '{}'::jsonb,
       now(), ST_SetSRID(ST_MakePoint(106.822, -6.18), 4326)::geography, now()),
      (gen_random_uuid(), 'facility-surabaya', 'Surabaya Clinic', 'clinic', 'active',
       'Jl. Merdeka', 20, 'osm', 'osm:node/2', 'https://example.test/osm/2', '{}'::jsonb,
       now(), ST_SetSRID(ST_MakePoint(112.75, -7.26), 4326)::geography, now())
  `);

  await pool.query(`
    INSERT INTO risk_zones
      (id, code, name, hazard, severity, source, valid_from, valid_to, boundary, updated_at)
    VALUES
      (gen_random_uuid(), 'risk-jakarta', 'Jakarta flood zone', 'flood', 'high', 'test',
       '2026-01-01T00:00:00Z', '2026-12-31T00:00:00Z',
       ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON('{
         "type": "MultiPolygon",
         "coordinates": [[[[105.5, -7.0], [107.5, -7.0], [107.5, -5.5], [105.5, -5.5], [105.5, -7.0]]]]
       }'), 4326)), now())
  `);

  await pool.query(`
    INSERT INTO administrative_areas
      (id, code, name, level, parent_code, boundary, updated_at)
    VALUES
      (gen_random_uuid(), '31', 'DKI Jakarta', 'province', NULL,
       ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON('{
         "type": "MultiPolygon",
         "coordinates": [[[[106.5, -6.5], [107.2, -6.5], [107.2, -6.0], [106.5, -6.0], [106.5, -6.5]]]]
       }'), 4326)), now())
  `);

  await pool.query(`
    INSERT INTO disaster_statistics
      (id, provider, dataset_id, dataset_name, resource_id, resource_name, region_code,
       region_name, metric, year, value, location, source_url, raw_payload, fetched_at, updated_at)
    VALUES
      (gen_random_uuid(), 'bnpb_ckan', 'dataset-1', 'Disaster statistics', 'resource-1',
       'Annual counts', '31', 'DKI Jakarta', 'disaster_count', 2023, 100,
       ST_SetSRID(ST_MakePoint(106.8, -6.2), 4326), 'https://example.test/bnpb', '{}'::jsonb,
       now(), now()),
      (gen_random_uuid(), 'bnpb_ckan', 'dataset-1', 'Disaster statistics', 'resource-1',
       'Annual counts', '31', 'DKI Jakarta', 'disaster_count', 2024, 120,
       ST_SetSRID(ST_MakePoint(106.8, -6.2), 4326), 'https://example.test/bnpb', '{}'::jsonb,
       now(), now()),
      (gen_random_uuid(), 'bnpb_ckan', 'dataset-1', 'Disaster statistics', 'resource-1',
       'Annual counts', '35', 'Jawa Timur', 'disaster_count', 2024, 80,
       ST_SetSRID(ST_MakePoint(112.7, -7.2), 4326), 'https://example.test/bnpb', '{}'::jsonb,
       now(), now())
  `);

  await pool.query(`
    INSERT INTO provider_health
      (provider, status, checked_at, last_success_at, last_failure_at, last_error,
       consecutive_failures, latency_ms, updated_at)
    VALUES
      ('bmkg', 'healthy', now(), now(), NULL, NULL, 0, 42, now()),
      ('usgs', 'degraded', now(), now(), now(), 'rate limited', 1, 800, now())
  `);
}

beforeAll(() => {
  pool = createDatabasePool({
    connectionString: TEST_DATABASE_URL,
    applicationName: 'disastermap-api-integration',
  });
  prisma = createPrismaClient(pool);
});

beforeEach(async () => {
  await pool.query(
    'TRUNCATE TABLE ingestion_runs, provider_health, event_sources, ingested_events, disaster_statistics, facilities, risk_zones, administrative_areas RESTART IDENTITY CASCADE',
  );
  await seed();
});

afterAll(async () => {
  await closePrismaClient(prisma);
  await closeDatabase(pool);
});

describe('disaster read API', () => {
  it('returns all events newest first with source metadata', async () => {
    const response = await request(buildApp()).get('/api/v1/events');

    expect(response.status).toBe(200);
    expect(response.body.data.type).toBe('FeatureCollection');
    expect(response.body.meta).toMatchObject({ total: 3, returned: 3, limit: 3000, offset: 0 });
    expect(response.body.data.features.map((feature: { id: string }) => feature.id)).toEqual([
      EVENT_EARTHQUAKE,
      EVENT_FLOOD,
      EVENT_WILDFIRE,
    ]);
    expect(response.body.data.features[0].properties).toMatchObject({
      hazard: 'earthquake',
      severity: 'severe',
      magnitude: 5.6,
      sourceCount: 2,
    });
    expect(response.body.data.features[0].properties.sources).toHaveLength(2);
    expect(response.body.data.features[0].geometry).toEqual({
      type: 'Point',
      coordinates: [106.8272, -6.1754],
    });
  });

  it('applies hazard, severity, provider, text, bbox, and date filters', async () => {
    const app = buildApp();

    const hazard = await request(app).get('/api/v1/events?hazard=earthquake');
    const severity = await request(app).get('/api/v1/events?severity=extreme');
    const provider = await request(app).get('/api/v1/events?provider=usgs');
    const text = await request(app).get('/api/v1/events?q=surabaya');
    const bbox = await request(app).get('/api/v1/events?bbox=106.5,-6.5,107.2,-6.0');
    const range = await request(app).get(
      '/api/v1/events?from=2026-11-29T00:00:00Z&to=2026-11-30T23:59:59Z',
    );

    expect(hazard.body.meta.total).toBe(1);
    expect(hazard.body.data.features[0].properties.hazard).toBe('earthquake');
    expect(severity.body.meta.total).toBe(1);
    expect(provider.body.meta.total).toBe(1);
    expect(provider.body.data.features[0].properties.sources[0].provider).toBe('usgs');
    expect(text.body.meta.total).toBe(1);
    expect(text.body.data.features[0].id).toBe(EVENT_FLOOD);
    const wildcard = await request(app).get('/api/v1/events?q=%25');
    expect(wildcard.body.meta.total).toBe(0);
    expect(bbox.body.meta.total).toBe(1);
    expect(bbox.body.data.features[0].id).toBe(EVENT_EARTHQUAKE);
    expect(range.body.meta.total).toBe(2);
  });

  it('paginates events and reports the unfiltered total', async () => {
    const response = await request(buildApp()).get('/api/v1/events?limit=1&offset=1');

    expect(response.body.meta).toMatchObject({ total: 3, returned: 1, limit: 1, offset: 1 });
    expect(response.body.data.features).toHaveLength(1);
    expect(response.body.data.features[0].id).toBe(EVENT_FLOOD);
  });

  it('serves a single event and validates ids', async () => {
    const app = buildApp();
    const found = await request(app).get(`/api/v1/events/${EVENT_EARTHQUAKE}`);
    const invalid = await request(app).get('/api/v1/events/not-a-uuid');
    const missing = await request(app).get('/api/v1/events/44444444-4444-4444-8444-444444444444');

    expect(found.status).toBe(200);
    expect(found.body.data.id).toBe(EVENT_EARTHQUAKE);
    expect(invalid.status).toBe(400);
    expect(missing.status).toBe(404);
  });

  it('rejects invalid filter values with a request id', async () => {
    const response = await request(buildApp()).get('/api/v1/events?bbox=141,-11,95,6');

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('request_failed');
    expect(response.body.error.requestId).toBeTruthy();
  });

  it('returns filter facets and dataset range', async () => {
    const response = await request(buildApp()).get('/api/v1/events/filters');

    expect(response.status).toBe(200);
    expect(response.body.hazards).toEqual(
      expect.arrayContaining([
        { value: 'earthquake', count: 1 },
        { value: 'flood', count: 1 },
      ]),
    );
    expect(response.body.providers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ value: 'usgs', count: 1 }),
        expect.objectContaining({ value: 'bmkg', count: 1 }),
      ]),
    );
    expect(response.body.range.total).toBe(3);
    expect(response.body.range.earliest).toBe('2026-11-28T04:00:00.000Z');
    expect(response.body.range.latest).toBe('2026-11-30T10:00:00.000Z');
  });

  it('returns summary counts and the daily series', async () => {
    const response = await request(buildApp()).get('/api/v1/events/summary?hazard=flood');

    expect(response.status).toBe(200);
    expect(response.body.total).toBe(1);
    expect(response.body.daily).toEqual([{ date: '2026-11-29', count: 1 }]);
    expect(response.body.filtered).toMatchObject({ from: null, to: null });
  });

  it('returns analytics with statistics and provider coverage', async () => {
    const response = await request(buildApp()).get('/api/v1/analytics');

    expect(response.status).toBe(200);
    expect(response.body.events.total).toBe(3);
    expect(response.body.statistics.latestYear).toBe(2024);
    expect(response.body.statistics.years).toEqual([
      { year: 2023, total: 100, regions: 1 },
      { year: 2024, total: 200, regions: 2 },
    ]);
    expect(response.body.statistics.topProvinces[0]).toMatchObject({
      regionCode: '31',
      value: 120,
    });
    expect(response.body.statistics.source).toMatchObject({
      provider: 'bnpb_ckan',
      rows: 3,
    });
    expect(response.body.providers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          provider: 'bmkg',
          events: 1,
          health: expect.objectContaining({ status: 'healthy' }),
        }),
        expect.objectContaining({
          provider: 'usgs',
          events: 1,
          health: expect.objectContaining({ status: 'degraded', consecutiveFailures: 1 }),
        }),
      ]),
    );
  });

  it('returns facility, risk zone, and administrative layers', async () => {
    const app = buildApp();
    const facilities = await request(app).get(
      '/api/v1/layers/facilities?bbox=106.5,-6.5,107.2,-6.0&types=hospital',
    );
    const riskZones = await request(app).get('/api/v1/layers/risk-zones?hazard=flood');
    const areas = await request(app).get(
      '/api/v1/layers/administrative-areas?level=province&bbox=106.5,-6.5,107.2,-6.0',
    );

    expect(facilities.status).toBe(200);
    expect(facilities.body.meta.total).toBe(1);
    expect(facilities.body.data.features[0].properties.name).toBe('Jakarta Central Hospital');
    expect(riskZones.body.meta.total).toBe(1);
    expect(riskZones.body.data.features[0].geometry.type).toBe('MultiPolygon');
    expect(areas.body.meta.total).toBe(1);
    expect(areas.body.data.features[0].properties.name).toBe('DKI Jakarta');
  });

  it('analyzes a radius across events, facilities, risk zones, and areas', async () => {
    const response = await request(buildApp()).get(
      '/api/v1/analysis/radius?lng=106.8272&lat=-6.1754&radiusKm=25',
    );

    expect(response.status).toBe(200);
    expect(response.body.events.total).toBe(1);
    expect(response.body.events.nearest[0]).toMatchObject({
      id: EVENT_EARTHQUAKE,
      distanceKm: 0,
    });
    expect(response.body.facilities.total).toBe(1);
    expect(response.body.riskZones.total).toBe(1);
    expect(response.body.administrativeAreas[0]).toMatchObject({ name: 'DKI Jakarta' });
  });

  it('has the indexes and extensions required for production queries', async () => {
    const indexes = await pool.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes
       WHERE schemaname = 'public'
         AND indexname = ANY($1::text[])`,
      [
        [
          'ingested_events_location_geography_gist',
          'risk_zones_boundary_geography_gist',
          'administrative_areas_boundary_geography_gist',
          'ingested_events_title_trgm_idx',
          'ingested_events_description_trgm_idx',
          'ingested_events_severity_occurred_idx',
          'facilities_status_type_idx',
        ],
      ],
    );
    const extensions = await pool.query<{ extname: string }>(
      "SELECT extname FROM pg_extension WHERE extname IN ('postgis', 'pg_trgm')",
    );

    expect(indexes.rows.map((row) => row.indexname).sort()).toEqual(
      [
        'administrative_areas_boundary_geography_gist',
        'facilities_status_type_idx',
        'ingested_events_description_trgm_idx',
        'ingested_events_location_geography_gist',
        'ingested_events_severity_occurred_idx',
        'ingested_events_title_trgm_idx',
        'risk_zones_boundary_geography_gist',
      ].sort(),
    );
    expect(extensions.rows.map((row) => row.extname).sort()).toEqual(['pg_trgm', 'postgis']);
  });

  it('uses the geography and trigram indexes for hot predicates', async () => {
    const client = await pool.connect();

    try {
      await client.query('SET enable_seqscan = off');

      const eventPlan = await client.query<{ 'QUERY PLAN': string }>(
        `EXPLAIN SELECT count(*) FROM ingested_events e
         WHERE ST_DWithin(
           e.location::geography,
           ST_SetSRID(ST_MakePoint(106.8272, -6.1754), 4326)::geography,
           25000
         )`,
      );
      const riskPlan = await client.query<{ 'QUERY PLAN': string }>(
        `EXPLAIN SELECT count(*) FROM risk_zones r
         WHERE ST_DWithin(
           r.boundary::geography,
           ST_SetSRID(ST_MakePoint(106.8272, -6.1754), 4326)::geography,
           25000
         )`,
      );
      const textPlan = await client.query<{ 'QUERY PLAN': string }>(
        `EXPLAIN SELECT count(*) FROM ingested_events e
         WHERE e.title ILIKE '%jakarta%' ESCAPE '!'
            OR e.description ILIKE '%jakarta%' ESCAPE '!'`,
      );

      expect(eventPlan.rows.map((row) => row['QUERY PLAN']).join('\n')).toContain(
        'ingested_events_location_geography_gist',
      );
      expect(riskPlan.rows.map((row) => row['QUERY PLAN']).join('\n')).toContain(
        'risk_zones_boundary_geography_gist',
      );
      expect(textPlan.rows.map((row) => row['QUERY PLAN']).join('\n')).toContain(
        'ingested_events_title_trgm_idx',
      );
    } finally {
      await client.query('RESET enable_seqscan');
      client.release();
    }
  });
});
