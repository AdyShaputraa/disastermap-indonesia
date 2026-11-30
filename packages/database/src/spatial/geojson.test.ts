import { describe, expect, it } from 'vitest';
import type { AdministrativeAreaRow, FacilityRow, RiskZoneRow } from './domain.js';
import {
  parseGeometryOfType,
  serializeAdministrativeAreas,
  serializeFacilities,
  serializeRiskZones,
} from './geojson.js';

const point = JSON.stringify({ type: 'Point', coordinates: [106.8456, -6.2088] });
const polygon = JSON.stringify({
  type: 'MultiPolygon',
  coordinates: [
    [
      [
        [106.8, -6.25],
        [106.9, -6.25],
        [106.9, -6.15],
        [106.8, -6.15],
        [106.8, -6.25],
      ],
    ],
  ],
});

const facility: FacilityRow = {
  id: 'facility-1',
  code: 'FAC-001',
  name: 'Jakarta Central Hospital',
  type: 'hospital',
  status: 'active',
  address: 'Jl. Sudirman',
  capacity: 500,
  distanceMeters: 123.456,
  geometry: point,
};

const administrativeArea: AdministrativeAreaRow = {
  id: 'area-1',
  code: '31',
  name: 'DKI Jakarta',
  level: 'province',
  parentCode: null,
  geometry: polygon,
};

const riskZone: RiskZoneRow = {
  id: 'risk-1',
  code: 'RISK-001',
  name: 'Jakarta Flood Zone',
  hazard: 'flood',
  severity: 'high',
  source: 'BNPB',
  validFrom: new Date('2026-01-01T00:00:00.000Z'),
  validTo: null,
  geometry: polygon,
};

describe('GeoJSON serializers', () => {
  it('serializes a facility feature with distance rounded to centimeters', () => {
    const feature = serializeFacilities([facility]).features[0];

    expect(feature).toMatchObject({
      type: 'Feature',
      id: 'facility-1',
      geometry: { type: 'Point', coordinates: [106.8456, -6.2088] },
      properties: {
        code: 'FAC-001',
        name: 'Jakarta Central Hospital',
        type: 'hospital',
        status: 'active',
        capacity: 500,
        distanceMeters: 123.46,
      },
    });
  });

  it('omits distance when a row does not provide one', () => {
    const feature = serializeFacilities([{ ...facility, distanceMeters: null }]).features[0];

    expect(feature?.properties).not.toHaveProperty('distanceMeters');
  });

  it('serializes administrative areas as a feature collection', () => {
    const collection = serializeAdministrativeAreas([administrativeArea]);

    expect(collection.type).toBe('FeatureCollection');
    expect(collection.features[0]).toMatchObject({
      id: 'area-1',
      geometry: { type: 'MultiPolygon' },
      properties: { code: '31', name: 'DKI Jakarta', level: 'province', parentCode: null },
    });
  });

  it('serializes risk zone validity as ISO strings', () => {
    const feature = serializeRiskZones([riskZone]).features[0];

    expect(feature?.properties).toMatchObject({
      hazard: 'flood',
      severity: 'high',
      validFrom: '2026-01-01T00:00:00.000Z',
      validTo: null,
    });
  });

  it('rejects a geometry of the wrong type', () => {
    expect(() => parseGeometryOfType(point, 'MultiPolygon')).toThrow(
      'Expected multipolygon geometry, received point',
    );
  });

  it('rejects malformed GeoJSON', () => {
    expect(() => serializeFacilities([{ ...facility, geometry: 'not-json' }])).toThrow(
      'invalid GeoJSON',
    );
    expect(() => serializeFacilities([{ ...facility, geometry: '{}' }])).toThrow(
      'unsupported GeoJSON geometry',
    );
  });

  it('rejects a missing geometry', () => {
    expect(() => serializeFacilities([{ ...facility, geometry: null as unknown as string }])).toThrow(
      'missing a GeoJSON geometry',
    );
  });
});
