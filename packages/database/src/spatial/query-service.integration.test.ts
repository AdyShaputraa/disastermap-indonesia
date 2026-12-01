import type { MultiPolygon } from 'geojson';
import type { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEST_DATABASE_URL } from '../../test/database-url.js';
import { closeDatabase, createDatabasePool } from '../index.js';
import { closePrismaClient, createPrismaClient, type PrismaClient } from '../prisma.js';
import type {
  AdministrativeLevel,
  FacilityStatus,
  FacilityType,
  RiskHazard,
  RiskSeverity,
} from './domain.js';
import { SpatialQueryService } from './query-service.js';

const MONAS = { lng: 106.8272, lat: -6.1754 };

function multiPolygon(west: number, south: number, east: number, north: number): MultiPolygon {
  return {
    type: 'MultiPolygon',
    coordinates: [
      [
        [
          [west, south],
          [east, south],
          [east, north],
          [west, north],
          [west, south],
        ],
      ],
    ],
  };
}

interface FacilitySeed {
  code: string;
  name: string;
  type: FacilityType;
  status: FacilityStatus;
  lng: number;
  lat: number;
  address?: string;
  capacity?: number;
}

async function seedFacility(pool: Pool, facility: FacilitySeed): Promise<void> {
  await pool.query(
    `
      INSERT INTO facilities
        (id, code, name, type, status, address, capacity, location, updated_at)
      VALUES
        (gen_random_uuid(), $1, $2, $3::facility_type, $4::facility_status, $5, $6,
         ST_SetSRID(ST_MakePoint($7, $8), 4326)::geography, now())
    `,
    [
      facility.code,
      facility.name,
      facility.type,
      facility.status,
      facility.address ?? null,
      facility.capacity ?? null,
      facility.lng,
      facility.lat,
    ],
  );
}

async function seedArea(
  pool: Pool,
  area: {
    code: string;
    name: string;
    level: AdministrativeLevel;
    parentCode: string | null;
    geometry: MultiPolygon;
  },
): Promise<void> {
  await pool.query(
    `
      INSERT INTO administrative_areas
        (id, code, name, level, parent_code, boundary, updated_at)
      VALUES
        (gen_random_uuid(), $1, $2, $3::administrative_level, $4,
         ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($5), 4326)), now())
    `,
    [area.code, area.name, area.level, area.parentCode, JSON.stringify(area.geometry)],
  );
}

async function seedRiskZone(
  pool: Pool,
  zone: {
    code: string;
    name: string;
    hazard: RiskHazard;
    severity: RiskSeverity;
    geometry: MultiPolygon;
    validFrom: Date | null;
    validTo: Date | null;
  },
): Promise<void> {
  await pool.query(
    `
      INSERT INTO risk_zones
        (id, code, name, hazard, severity, source, valid_from, valid_to, boundary, updated_at)
      VALUES
        (gen_random_uuid(), $1, $2, $3::risk_hazard, $4::risk_severity, 'integration-test',
         $5::timestamptz, $6::timestamptz,
         ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($7), 4326)), now())
    `,
    [
      zone.code,
      zone.name,
      zone.hazard,
      zone.severity,
      zone.validFrom,
      zone.validTo,
      JSON.stringify(zone.geometry),
    ],
  );
}

let pool: Pool;
let prisma: PrismaClient;
let service: SpatialQueryService;

beforeAll(async () => {
  pool = createDatabasePool({
    connectionString: TEST_DATABASE_URL,
    applicationName: 'disastermap-integration',
  });
  prisma = createPrismaClient(pool);
  service = new SpatialQueryService(prisma);

  await pool.query(
    'TRUNCATE TABLE risk_zones, administrative_areas, facilities RESTART IDENTITY CASCADE',
  );

  await seedFacility(pool, {
    code: 'FAC-HOSPITAL',
    name: 'RS Jakarta Pusat',
    type: 'hospital',
    status: 'active',
    lng: 106.83,
    lat: -6.178,
    capacity: 400,
  });
  await seedFacility(pool, {
    code: 'FAC-CLINIC',
    name: 'Klinik Menteng',
    type: 'clinic',
    status: 'active',
    lng: 106.832,
    lat: -6.195,
  });
  await seedFacility(pool, {
    code: 'FAC-FIRE',
    name: 'Pos Damkar Gambir',
    type: 'fire_station',
    status: 'active',
    lng: 106.818,
    lat: -6.17,
  });
  await seedFacility(pool, {
    code: 'FAC-INACTIVE-SHELTER',
    name: 'Shelter Nonaktif',
    type: 'shelter',
    status: 'inactive',
    lng: 106.8273,
    lat: -6.1755,
  });
  await seedFacility(pool, {
    code: 'FAC-BANDUNG',
    name: 'RS Bandung',
    type: 'hospital',
    status: 'active',
    lng: 107.6191,
    lat: -6.9175,
  });

  await seedArea(pool, {
    code: '31',
    name: 'DKI Jakarta',
    level: 'province',
    parentCode: null,
    geometry: multiPolygon(106.7, -6.35, 106.95, -6.05),
  });
  await seedArea(pool, {
    code: '3171',
    name: 'Jakarta Pusat',
    level: 'regency',
    parentCode: '31',
    geometry: multiPolygon(106.8, -6.22, 106.87, -6.14),
  });
  await seedArea(pool, {
    code: '317101',
    name: 'Gambir',
    level: 'district',
    parentCode: '3171',
    geometry: multiPolygon(106.81, -6.2, 106.84, -6.15),
  });
  await seedArea(pool, {
    code: '32',
    name: 'Jawa Barat',
    level: 'province',
    parentCode: null,
    geometry: multiPolygon(107, -7, 108, -6),
  });

  await seedRiskZone(pool, {
    code: 'RISK-FLOOD-CURRENT',
    name: 'Banjir Jakarta Pusat',
    hazard: 'flood',
    severity: 'high',
    geometry: multiPolygon(106.8, -6.2, 106.85, -6.15),
    validFrom: new Date('2026-01-01T00:00:00.000Z'),
    validTo: null,
  });
  await seedRiskZone(pool, {
    code: 'RISK-QUAKE-CURRENT',
    name: 'Gempa Sesar Baribis',
    hazard: 'earthquake',
    severity: 'critical',
    geometry: multiPolygon(106.75, -6.25, 106.9, -6.1),
    validFrom: new Date('2026-01-01T00:00:00.000Z'),
    validTo: new Date('2026-06-01T00:00:00.000Z'),
  });
  await seedRiskZone(pool, {
    code: 'RISK-FLOOD-HISTORIC',
    name: 'Banjir Historis',
    hazard: 'flood',
    severity: 'moderate',
    geometry: multiPolygon(106.8, -6.2, 106.85, -6.15),
    validFrom: new Date('2020-01-01T00:00:00.000Z'),
    validTo: new Date('2021-01-01T00:00:00.000Z'),
  });
  await seedRiskZone(pool, {
    code: 'RISK-LANDSLIDE',
    name: 'Longsor Bandung Utara',
    hazard: 'landslide',
    severity: 'low',
    geometry: multiPolygon(107.2, -6.9, 107.3, -6.8),
    validFrom: null,
    validTo: null,
  });
});

afterAll(async () => {
  await closePrismaClient(prisma);
  await closeDatabase(pool);
});

describe('PostGIS schema', () => {
  it('has PostGIS installed', async () => {
    const result = await pool.query<{ version: string }>('SELECT postgis_version() AS version');

    expect(result.rows[0]?.version).toMatch(/^3\./);
  });

  it('has GiST indexes for spatial columns and geography radius predicates', async () => {
    const result = await pool.query<{ indexname: string; indexdef: string }>(
      `
        SELECT indexname, indexdef
        FROM pg_indexes
        WHERE schemaname = 'public'
          AND tablename = ANY($1::text[])
          AND indexdef LIKE '%USING gist%'
      `,
      [['facilities', 'administrative_areas', 'risk_zones']],
    );

    expect(new Set(result.rows.map((row) => row.indexname))).toEqual(
      new Set([
        'facilities_location_gist',
        'administrative_areas_boundary_gist',
        'administrative_areas_boundary_geography_gist',
        'risk_zones_boundary_gist',
        'risk_zones_boundary_geography_gist',
      ]),
    );

    const geographyIndexes = result.rows.filter((row) => row.indexname.endsWith('_geography_gist'));

    expect(geographyIndexes).toHaveLength(2);
    for (const index of geographyIndexes) {
      expect(index.indexdef).toContain('::geography');
    }
  });
});

describe('radius search', () => {
  it('returns active facilities ordered by distance', async () => {
    const collection = await service.findFacilitiesWithinRadius({
      ...MONAS,
      radiusMeters: 3000,
    });

    expect(collection.features.map((feature) => feature.properties.code)).toEqual([
      'FAC-HOSPITAL',
      'FAC-FIRE',
      'FAC-CLINIC',
    ]);
    expect(collection.features[0]?.properties.distanceMeters).toBeGreaterThan(300);
    expect(collection.features[0]?.properties.distanceMeters).toBeLessThan(600);
    expect(
      collection.features.some((feature) => feature.properties.code === 'FAC-INACTIVE-SHELTER'),
    ).toBe(false);
  });

  it('filters by facility type', async () => {
    const collection = await service.findFacilitiesWithinRadius({
      ...MONAS,
      radiusMeters: 5000,
      type: 'hospital',
    });

    expect(collection.features.map((feature) => feature.properties.code)).toEqual(['FAC-HOSPITAL']);
  });

  it('respects the radius and the limit', async () => {
    const shortRadius = await service.findFacilitiesWithinRadius({
      ...MONAS,
      radiusMeters: 500,
    });
    const limited = await service.findFacilitiesWithinRadius({
      ...MONAS,
      radiusMeters: 5000,
      limit: 1,
    });

    expect(shortRadius.features.map((feature) => feature.properties.code)).toEqual([
      'FAC-HOSPITAL',
    ]);
    expect(limited.features).toHaveLength(1);
  });

  it('rejects invalid input before it reaches SQL', async () => {
    await expect(
      service.findFacilitiesWithinRadius({ ...MONAS, radiusMeters: -1 }),
    ).rejects.toThrow();

    await expect(
      service.findFacilitiesWithinRadius({
        ...MONAS,
        radiusMeters: 1000,
        type: "hospital' OR 1=1 --" as never,
      }),
    ).rejects.toThrow();
  });
});

describe('nearest facility', () => {
  it('returns the closest active facility with distance', async () => {
    const feature = await service.findNearestFacility(MONAS);

    expect(feature?.properties.code).toBe('FAC-HOSPITAL');
    expect(feature?.properties.distanceMeters).toBeGreaterThan(300);
    expect(feature?.properties.distanceMeters).toBeLessThan(600);
  });

  it('filters by type and ignores inactive facilities', async () => {
    const clinic = await service.findNearestFacility({ ...MONAS, type: 'clinic' });
    const shelter = await service.findNearestFacility({ ...MONAS, type: 'shelter' });

    expect(clinic?.properties.code).toBe('FAC-CLINIC');
    expect(shelter).toBeNull();
  });

  it('returns null outside the maximum distance', async () => {
    const feature = await service.findNearestFacility({
      ...MONAS,
      maxDistanceMeters: 100,
    });

    expect(feature).toBeNull();
  });
});

describe('administrative intersection', () => {
  it('returns all containing areas from district to province', async () => {
    const collection = await service.findAdministrativeAreasAtPoint(MONAS);

    expect(collection.features.map((feature) => feature.properties.name)).toEqual([
      'Gambir',
      'Jakarta Pusat',
      'DKI Jakarta',
    ]);
    expect(collection.features[0]?.geometry.type).toBe('MultiPolygon');
  });

  it('filters by administrative level', async () => {
    const collection = await service.findAdministrativeAreasAtPoint({
      ...MONAS,
      level: 'province',
    });

    expect(collection.features.map((feature) => feature.properties.code)).toEqual(['31']);
  });

  it('intersects an arbitrary polygon', async () => {
    const collection = await service.findAdministrativeAreas({
      geometry: multiPolygon(106.82, -6.19, 106.835, -6.17),
      limit: 2,
    });

    expect(collection.features.map((feature) => feature.properties.name)).toEqual([
      'Gambir',
      'Jakarta Pusat',
    ]);
  });
});

describe('risk-zone intersection', () => {
  it('returns current and historic zones ordered by severity', async () => {
    const collection = await service.findRiskZonesAtPoint(MONAS);

    expect(collection.features.map((feature) => feature.properties.name)).toEqual([
      'Gempa Sesar Baribis',
      'Banjir Jakarta Pusat',
      'Banjir Historis',
    ]);
  });

  it('filters zones by active timestamp', async () => {
    const active = await service.findRiskZonesAtPoint({
      ...MONAS,
      activeAt: new Date('2026-03-01T00:00:00.000Z'),
    });
    const expired = await service.findRiskZonesAtPoint({
      ...MONAS,
      activeAt: new Date('2026-07-01T00:00:00.000Z'),
    });

    expect(active.features.map((feature) => feature.properties.name)).toEqual([
      'Gempa Sesar Baribis',
      'Banjir Jakarta Pusat',
    ]);
    expect(expired.features.map((feature) => feature.properties.name)).toEqual([
      'Banjir Jakarta Pusat',
    ]);
  });

  it('filters by hazard and severity', async () => {
    const floods = await service.findRiskZonesAtPoint({
      ...MONAS,
      hazard: 'flood',
      activeAt: new Date('2026-03-01T00:00:00.000Z'),
    });
    const critical = await service.findRiskZonesAtPoint({ ...MONAS, severity: 'critical' });

    expect(floods.features.map((feature) => feature.properties.code)).toEqual([
      'RISK-FLOOD-CURRENT',
    ]);
    expect(critical.features.map((feature) => feature.properties.code)).toEqual([
      'RISK-QUAKE-CURRENT',
    ]);
  });

  it('serializes validity as ISO timestamps', async () => {
    const collection = await service.findRiskZonesAtPoint({
      ...MONAS,
      hazard: 'earthquake',
    });
    const properties = collection.features[0]?.properties;

    expect(properties?.validFrom).toBe('2026-01-01T00:00:00.000Z');
    expect(properties?.validTo).toBe('2026-06-01T00:00:00.000Z');
  });

  it('returns an empty collection outside every risk zone', async () => {
    const collection = await service.findRiskZonesAtPoint({
      lng: 110.3695,
      lat: -7.7956,
    });

    expect(collection.features).toEqual([]);
  });
});
