import type {
  Feature,
  FeatureCollection,
  GeoJsonProperties,
  Geometry,
  MultiPolygon,
  Point,
} from 'geojson';
import type { AdministrativeAreaRow, FacilityRow, RiskZoneRow } from './domain.js';

const GEOMETRY_TYPES = new Set<Geometry['type']>([
  'Point',
  'MultiPoint',
  'LineString',
  'MultiLineString',
  'Polygon',
  'MultiPolygon',
  'GeometryCollection',
]);

const TYPE_LABELS: Record<Geometry['type'], string> = {
  Point: 'point',
  MultiPoint: 'multipoint',
  LineString: 'linestring',
  MultiLineString: 'multilinestring',
  Polygon: 'polygon',
  MultiPolygon: 'multipolygon',
  GeometryCollection: 'geometrycollection',
};

export function isGeoJsonGeometry(value: unknown): value is Geometry {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  const candidate = value as {
    type?: unknown;
    coordinates?: unknown;
    geometries?: unknown;
  };

  if (
    typeof candidate.type !== 'string' ||
    !GEOMETRY_TYPES.has(candidate.type as Geometry['type'])
  ) {
    return false;
  }

  if (candidate.type === 'GeometryCollection') {
    return Array.isArray(candidate.geometries);
  }

  return Array.isArray(candidate.coordinates);
}

export function parseGeometry(value: string | null | undefined): Geometry {
  if (!value) {
    throw new Error('Spatial row is missing a GeoJSON geometry');
  }

  let parsed: unknown;

  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error('Spatial row contains invalid GeoJSON');
  }

  if (!isGeoJsonGeometry(parsed)) {
    throw new Error('Spatial row contains an unsupported GeoJSON geometry');
  }

  return parsed;
}

export function parseGeometryOfType<TGeometry extends Geometry>(
  value: string | null | undefined,
  expectedType: TGeometry['type'],
): TGeometry {
  const geometry = parseGeometry(value);

  if (geometry.type !== expectedType) {
    throw new Error(
      `Expected ${TYPE_LABELS[expectedType]} geometry, received ${TYPE_LABELS[geometry.type]}`,
    );
  }

  return geometry as TGeometry;
}

export function toFeature<TGeometry extends Geometry, TProperties extends GeoJsonProperties>(
  geometry: TGeometry,
  properties: TProperties,
  id?: string | number,
): Feature<TGeometry, TProperties> {
  return {
    type: 'Feature',
    ...(id === undefined ? {} : { id }),
    geometry,
    properties,
  };
}

export function toFeatureCollection<
  TGeometry extends Geometry,
  TProperties extends GeoJsonProperties,
>(features: Feature<TGeometry, TProperties>[]): FeatureCollection<TGeometry, TProperties> {
  return {
    type: 'FeatureCollection',
    features,
  };
}

export interface FacilityFeatureProperties {
  code: string;
  name: string;
  type: FacilityRow['type'];
  status: FacilityRow['status'];
  address: string | null;
  capacity: number | null;
  distanceMeters?: number;
}

export function serializeFacility(row: FacilityRow): Feature<Point, FacilityFeatureProperties> {
  const geometry = parseGeometryOfType<Point>(row.geometry, 'Point');
  const properties: FacilityFeatureProperties = {
    code: row.code,
    name: row.name,
    type: row.type,
    status: row.status,
    address: row.address,
    capacity: row.capacity,
    ...(typeof row.distanceMeters === 'number'
      ? { distanceMeters: Math.round(row.distanceMeters * 100) / 100 }
      : {}),
  };

  return toFeature(geometry, properties, row.id);
}

export function serializeFacilities(
  rows: FacilityRow[],
): FeatureCollection<Point, FacilityFeatureProperties> {
  return toFeatureCollection(rows.map(serializeFacility));
}

export interface AdministrativeAreaFeatureProperties {
  code: string;
  name: string;
  level: AdministrativeAreaRow['level'];
  parentCode: string | null;
}

export function serializeAdministrativeArea(
  row: AdministrativeAreaRow,
): Feature<MultiPolygon, AdministrativeAreaFeatureProperties> {
  const geometry = parseGeometryOfType<MultiPolygon>(row.geometry, 'MultiPolygon');

  return toFeature(
    geometry,
    {
      code: row.code,
      name: row.name,
      level: row.level,
      parentCode: row.parentCode,
    },
    row.id,
  );
}

export function serializeAdministrativeAreas(
  rows: AdministrativeAreaRow[],
): FeatureCollection<MultiPolygon, AdministrativeAreaFeatureProperties> {
  return toFeatureCollection(rows.map(serializeAdministrativeArea));
}

export interface RiskZoneFeatureProperties {
  code: string;
  name: string;
  hazard: RiskZoneRow['hazard'];
  severity: RiskZoneRow['severity'];
  source: string | null;
  validFrom: string | null;
  validTo: string | null;
}

export function serializeRiskZone(
  row: RiskZoneRow,
): Feature<MultiPolygon, RiskZoneFeatureProperties> {
  const geometry = parseGeometryOfType<MultiPolygon>(row.geometry, 'MultiPolygon');

  return toFeature(
    geometry,
    {
      code: row.code,
      name: row.name,
      hazard: row.hazard,
      severity: row.severity,
      source: row.source,
      validFrom: row.validFrom?.toISOString() ?? null,
      validTo: row.validTo?.toISOString() ?? null,
    },
    row.id,
  );
}

export function serializeRiskZones(
  rows: RiskZoneRow[],
): FeatureCollection<MultiPolygon, RiskZoneFeatureProperties> {
  return toFeatureCollection(rows.map(serializeRiskZone));
}
