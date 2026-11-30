import type { Feature, FeatureCollection, MultiPolygon, Point } from 'geojson';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaClient } from '../prisma.js';
import type { AdministrativeAreaRow, FacilityRow, RiskZoneRow } from './domain.js';
import {
  type AdministrativeAreaFeatureProperties,
  type FacilityFeatureProperties,
  type RiskZoneFeatureProperties,
  serializeAdministrativeAreas,
  serializeFacilities,
  serializeFacility,
  serializeRiskZones,
} from './geojson.js';
import {
  type AdministrativeIntersectionInput,
  type AdministrativePointInput,
  administrativeIntersectionInputSchema,
  administrativePointInputSchema,
  type NearestFacilityInput,
  nearestFacilityInputSchema,
  type RadiusSearchInput,
  type RiskIntersectionInput,
  type RiskPointInput,
  radiusSearchInputSchema,
  riskIntersectionInputSchema,
  riskPointInputSchema,
} from './inputs.js';

function pointFragment(lng: number, lat: number): Prisma.Sql {
  return Prisma.sql`ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography`;
}

export class SpatialQueryService {
  constructor(private readonly prisma: PrismaClient) {}

  async findFacilitiesWithinRadius(
    input: RadiusSearchInput,
  ): Promise<FeatureCollection<Point, FacilityFeatureProperties>> {
    const query = radiusSearchInputSchema.parse(input);
    const point = pointFragment(query.lng, query.lat);
    const typeFilter = query.type
      ? Prisma.sql`AND f.type = ${query.type}::facility_type`
      : Prisma.empty;

    const rows = await this.prisma.$queryRaw<FacilityRow[]>(Prisma.sql`
      SELECT
        f.id::text AS id,
        f.code,
        f.name,
        f.type::text AS type,
        f.status::text AS status,
        f.address,
        f.capacity,
        ST_AsGeoJSON(f.location::geometry) AS geometry,
        ST_Distance(f.location, ${point}) AS "distanceMeters"
      FROM facilities f
      WHERE f.status = 'active'
        AND ST_DWithin(f.location, ${point}, ${query.radiusMeters})
        ${typeFilter}
      ORDER BY f.location <-> ${point}
      LIMIT ${query.limit}
    `);

    return serializeFacilities(rows);
  }

  async findNearestFacility(
    input: NearestFacilityInput,
  ): Promise<Feature<Point, FacilityFeatureProperties> | null> {
    const query = nearestFacilityInputSchema.parse(input);
    const point = pointFragment(query.lng, query.lat);
    const typeFilter = query.type
      ? Prisma.sql`AND f.type = ${query.type}::facility_type`
      : Prisma.empty;
    const distanceFilter =
      query.maxDistanceMeters === undefined
        ? Prisma.empty
        : Prisma.sql`AND ST_DWithin(f.location, ${point}, ${query.maxDistanceMeters})`;

    const rows = await this.prisma.$queryRaw<FacilityRow[]>(Prisma.sql`
      SELECT
        f.id::text AS id,
        f.code,
        f.name,
        f.type::text AS type,
        f.status::text AS status,
        f.address,
        f.capacity,
        ST_AsGeoJSON(f.location::geometry) AS geometry,
        ST_Distance(f.location, ${point}) AS "distanceMeters"
      FROM facilities f
      WHERE f.status = 'active'
        ${typeFilter}
        ${distanceFilter}
      ORDER BY f.location <-> ${point}
      LIMIT 1
    `);

    return rows[0] ? serializeFacility(rows[0]) : null;
  }

  async findAdministrativeAreas(
    input: AdministrativeIntersectionInput,
  ): Promise<FeatureCollection<MultiPolygon, AdministrativeAreaFeatureProperties>> {
    const query = administrativeIntersectionInputSchema.parse(input);
    const levelFilter = query.level
      ? Prisma.sql`AND a.level = ${query.level}::administrative_level`
      : Prisma.empty;

    const rows = await this.prisma.$queryRaw<AdministrativeAreaRow[]>(Prisma.sql`
      SELECT
        a.id::text AS id,
        a.code,
        a.name,
        a.level::text AS level,
        a.parent_code AS "parentCode",
        ST_AsGeoJSON(a.boundary) AS geometry
      FROM administrative_areas a
      WHERE ST_Intersects(
        a.boundary,
        ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(query.geometry)}), 4326)
      )
        ${levelFilter}
      ORDER BY a.level DESC, a.code ASC
      LIMIT ${query.limit}
    `);

    return serializeAdministrativeAreas(rows);
  }

  async findAdministrativeAreasAtPoint(
    input: AdministrativePointInput,
  ): Promise<FeatureCollection<MultiPolygon, AdministrativeAreaFeatureProperties>> {
    const query = administrativePointInputSchema.parse(input);

    return this.findAdministrativeAreas({
      geometry: { type: 'Point', coordinates: [query.lng, query.lat] },
      level: query.level,
      limit: query.limit,
    });
  }

  async findRiskZones(
    input: RiskIntersectionInput,
  ): Promise<FeatureCollection<MultiPolygon, RiskZoneFeatureProperties>> {
    const query = riskIntersectionInputSchema.parse(input);
    const hazardFilter = query.hazard
      ? Prisma.sql`AND r.hazard = ${query.hazard}::risk_hazard`
      : Prisma.empty;
    const severityFilter = query.severity
      ? Prisma.sql`AND r.severity = ${query.severity}::risk_severity`
      : Prisma.empty;
    const activeAtFilter = query.activeAt
      ? Prisma.sql`
          AND (r.valid_from IS NULL OR r.valid_from <= ${query.activeAt})
          AND (r.valid_to IS NULL OR r.valid_to >= ${query.activeAt})
        `
      : Prisma.empty;

    const rows = await this.prisma.$queryRaw<RiskZoneRow[]>(Prisma.sql`
      SELECT
        r.id::text AS id,
        r.code,
        r.name,
        r.hazard::text AS hazard,
        r.severity::text AS severity,
        r.source,
        r.valid_from AS "validFrom",
        r.valid_to AS "validTo",
        ST_AsGeoJSON(r.boundary) AS geometry
      FROM risk_zones r
      WHERE ST_Intersects(
        r.boundary,
        ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(query.geometry)}), 4326)
      )
        ${hazardFilter}
        ${severityFilter}
        ${activeAtFilter}
      ORDER BY r.severity DESC, r.name ASC
      LIMIT ${query.limit}
    `);

    return serializeRiskZones(rows);
  }

  async findRiskZonesAtPoint(
    input: RiskPointInput,
  ): Promise<FeatureCollection<MultiPolygon, RiskZoneFeatureProperties>> {
    const query = riskPointInputSchema.parse(input);

    return this.findRiskZones({
      geometry: { type: 'Point', coordinates: [query.lng, query.lat] },
      hazard: query.hazard,
      severity: query.severity,
      activeAt: query.activeAt,
      limit: query.limit,
    });
  }
}
