import { createHash } from 'node:crypto';
import type { Geometry } from 'geojson';
import type { Hazard, NormalizedEvent } from './types.js';

interface CoordinatePoint {
  longitude: number;
  latitude: number;
}

function collectCoordinates(value: unknown, output: CoordinatePoint[]): void {
  if (!Array.isArray(value)) {
    return;
  }

  if (
    value.length >= 2 &&
    typeof value[0] === 'number' &&
    typeof value[1] === 'number' &&
    Number.isFinite(value[0]) &&
    Number.isFinite(value[1])
  ) {
    output.push({ longitude: value[0], latitude: value[1] });
    return;
  }

  for (const child of value) {
    collectCoordinates(child, output);
  }
}

function collectGeometryCoordinates(geometry: Geometry, output: CoordinatePoint[]): void {
  if (geometry.type === 'GeometryCollection') {
    for (const child of geometry.geometries) {
      collectGeometryCoordinates(child, output);
    }
    return;
  }

  collectCoordinates(geometry.coordinates, output);
}

function geometryCenter(geometry: Geometry): CoordinatePoint {
  const coordinates: CoordinatePoint[] = [];
  collectGeometryCoordinates(geometry, coordinates);

  if (coordinates.length === 0) {
    throw new Error('Cannot build a deduplication key without geometry coordinates');
  }

  let minLongitude = Number.POSITIVE_INFINITY;
  let minLatitude = Number.POSITIVE_INFINITY;
  let maxLongitude = Number.NEGATIVE_INFINITY;
  let maxLatitude = Number.NEGATIVE_INFINITY;

  for (const coordinate of coordinates) {
    minLongitude = Math.min(minLongitude, coordinate.longitude);
    maxLongitude = Math.max(maxLongitude, coordinate.longitude);
    minLatitude = Math.min(minLatitude, coordinate.latitude);
    maxLatitude = Math.max(maxLatitude, coordinate.latitude);
  }

  return {
    longitude: (minLongitude + maxLongitude) / 2,
    latitude: (minLatitude + maxLatitude) / 2,
  };
}

const DEDUP_POLICY: Record<
  Hazard,
  { timeWindowMs: number; cellSizeDegrees: number; magnitudeAware: boolean }
> = {
  earthquake: {
    timeWindowMs: 60 * 60 * 1000,
    cellSizeDegrees: 0.02,
    magnitudeAware: true,
  },
  wildfire: {
    timeWindowMs: 6 * 60 * 60 * 1000,
    cellSizeDegrees: 0.02,
    magnitudeAware: false,
  },
  flood: {
    timeWindowMs: 24 * 60 * 60 * 1000,
    cellSizeDegrees: 0.1,
    magnitudeAware: false,
  },
  tsunami: {
    timeWindowMs: 24 * 60 * 60 * 1000,
    cellSizeDegrees: 0.1,
    magnitudeAware: false,
  },
  landslide: {
    timeWindowMs: 24 * 60 * 60 * 1000,
    cellSizeDegrees: 0.1,
    magnitudeAware: false,
  },
  volcanic_eruption: {
    timeWindowMs: 24 * 60 * 60 * 1000,
    cellSizeDegrees: 0.1,
    magnitudeAware: false,
  },
  drought: {
    timeWindowMs: 7 * 24 * 60 * 60 * 1000,
    cellSizeDegrees: 0.25,
    magnitudeAware: false,
  },
  cyclone: {
    timeWindowMs: 6 * 60 * 60 * 1000,
    cellSizeDegrees: 0.5,
    magnitudeAware: false,
  },
  other: {
    timeWindowMs: 24 * 60 * 60 * 1000,
    cellSizeDegrees: 0.1,
    magnitudeAware: false,
  },
};

export function buildEventDedupKey(
  event: Pick<NormalizedEvent, 'hazard' | 'occurredAt' | 'geometry' | 'magnitude'>,
): string {
  const policy = DEDUP_POLICY[event.hazard];
  const center = geometryCenter(event.geometry);
  const longitudeCell = Math.round(center.longitude / policy.cellSizeDegrees);
  const latitudeCell = Math.round(center.latitude / policy.cellSizeDegrees);
  const timeBucket = Math.floor(event.occurredAt.getTime() / policy.timeWindowMs);
  const magnitudeBucket =
    policy.magnitudeAware && event.magnitude !== undefined
      ? Math.floor(event.magnitude)
      : undefined;

  return createHash('sha256')
    .update(
      [
        event.hazard,
        timeBucket,
        longitudeCell,
        latitudeCell,
        magnitudeBucket ?? '',
      ].join('|'),
    )
    .digest('hex');
}

export function dedupPolicyFor(hazard: Hazard): {
  timeWindowMs: number;
  cellSizeDegrees: number;
  magnitudeAware: boolean;
} {
  return DEDUP_POLICY[hazard];
}
