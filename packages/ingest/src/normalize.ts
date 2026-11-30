import type { Point } from 'geojson';
import type { NormalizedSeverity } from './types.js';

export interface BoundingBox {
  west: number;
  south: number;
  east: number;
  north: number;
}

export function parseBbox(value: string): BoundingBox {
  const parts = value.split(',').map((part) => Number(part.trim()));

  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part))) {
    throw new Error('Bounding box must contain four numeric values');
  }

  const [west, south, east, north] = parts as [number, number, number, number];

  if (west < -180 || east > 180 || south < -90 || north > 90) {
    throw new Error('Bounding box is outside valid longitude or latitude ranges');
  }

  if (west >= east || south >= north) {
    throw new Error('Bounding box must satisfy west < east and south < north');
  }

  return { west, south, east, north };
}

export function parseUtcDate(value: string): Date {
  const trimmed = value.trim();
  const withZone = /[zZ]|[+-]\d{2}:?\d{2}$/.test(trimmed) ? trimmed : `${trimmed}Z`;
  const date = new Date(withZone);

  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid date: ${value}`);
  }

  return date;
}

export function parseNumber(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : undefined;
  }

  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }

  return undefined;
}

export function parseDepthKm(value: string): number | undefined {
  const match = value.match(/-?\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : undefined;
}

export function pointGeometry(lng: number, lat: number): Point {
  return { type: 'Point', coordinates: [lng, lat] };
}

export function severityFromMagnitude(magnitude: number | undefined): NormalizedSeverity {
  if (magnitude === undefined) {
    return 'unknown';
  }
  if (magnitude < 5) {
    return 'minor';
  }
  if (magnitude < 6) {
    return 'moderate';
  }
  if (magnitude < 7) {
    return 'severe';
  }
  return 'extreme';
}

export function severityFromAlert(alert: string | null | undefined): NormalizedSeverity {
  switch (alert?.toLowerCase()) {
    case 'green':
      return 'minor';
    case 'yellow':
      return 'moderate';
    case 'orange':
      return 'severe';
    case 'red':
      return 'extreme';
    default:
      return 'unknown';
  }
}

export function roundTo(value: number, decimals = 4): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}
