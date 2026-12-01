import type { EventCollectionResponse, EventFeature } from '@disastermap/shared';
import { describe, expect, it } from 'vitest';
import { circlePolygon, toMapEvents, topHazardCounts } from './map-data';

const feature: EventFeature = {
  type: 'Feature',
  id: 'event-1',
  geometry: { type: 'Point', coordinates: [106.8272, -6.1754] },
  properties: {
    id: 'event-1',
    title: 'M 5.6 Jakarta earthquake',
    description: null,
    hazard: 'earthquake',
    severity: 'severe',
    magnitude: 5.6,
    occurredAt: '2026-11-30T10:00:00.000Z',
    firstSeenAt: '2026-11-30T10:01:00.000Z',
    lastSeenAt: '2026-11-30T10:02:00.000Z',
    countryCode: 'IDN',
    sourceCount: 1,
    sources: [],
  },
};

const collection: EventCollectionResponse['data'] = {
  type: 'FeatureCollection',
  features: [feature],
};

describe('map data', () => {
  it('decorates events with family, severity weight, and theme color', () => {
    const dark = toMapEvents(collection, 'dark');
    const light = toMapEvents(collection, 'light');

    expect(dark.features[0]?.properties).toMatchObject({
      id: 'event-1',
      family: expect.any(String),
      severityWeight: 3,
      markerColor: expect.any(String),
    });
    expect(dark.features[0]?.properties.markerColor).not.toBe(
      light.features[0]?.properties.markerColor,
    );
    expect(dark.features[0]?.geometry).toEqual(feature.geometry);
  });

  it('returns an empty collection when the API has no data', () => {
    expect(toMapEvents(undefined, 'dark')).toEqual({ type: 'FeatureCollection', features: [] });
  });

  it('builds a closed circle polygon around a point', () => {
    const polygon = circlePolygon([106.8272, -6.1754], 25, 16);
    const ring = polygon.coordinates[0];

    expect(ring).toHaveLength(17);
    expect(ring?.[0]).toEqual(ring?.at(-1));
    expect(polygon.type).toBe('Polygon');
  });

  it('sorts, filters, and limits hazard counts', () => {
    const result = topHazardCounts(
      [
        { value: 'flood', count: 2 },
        { value: 'earthquake', count: 9 },
        { value: 'wildfire', count: 0 },
        { value: 'tsunami', count: 4 },
      ],
      2,
    );

    expect(result).toEqual([
      { value: 'earthquake', count: 9 },
      { value: 'tsunami', count: 4 },
    ]);
  });
});
