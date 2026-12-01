import { describe, expect, it } from 'vitest';
import {
  eventListQuerySchema,
  eventSummaryQuerySchema,
  facilitiesLayerQuerySchema,
  radiusAnalysisQuerySchema,
  toServiceFilters,
} from './schemas.js';

describe('disaster route schemas', () => {
  it('parses comma-separated enums, dates, bbox, and limits', () => {
    const parsed = eventListQuerySchema.parse({
      hazard: 'earthquake, flood',
      severity: 'severe,extreme',
      provider: 'usgs,bmkg',
      from: '2026-11-01',
      to: '2026-11-30T23:59:59.999Z',
      bbox: '95,-11,141,6',
      q: 'tanggamus',
      limit: '50',
      offset: '10',
    });

    expect(parsed.hazard).toEqual(['earthquake', 'flood']);
    expect(parsed.severity).toEqual(['severe', 'extreme']);
    expect(parsed.provider).toEqual(['usgs', 'bmkg']);
    expect(parsed.from).toBeInstanceOf(Date);
    expect(parsed.to).toBeInstanceOf(Date);
    expect(parsed.bbox).toEqual([95, -11, 141, 6]);
    expect(parsed.limit).toBe(50);
    expect(parsed.offset).toBe(10);
  });

  it('applies defaults for an unfiltered event query', () => {
    const parsed = eventListQuerySchema.parse({});

    expect(parsed.limit).toBe(3000);
    expect(parsed.offset).toBe(0);
    expect(parsed.hazard).toBeUndefined();
  });

  it('rejects invalid bounding boxes and unknown enums', () => {
    expect(() => eventListQuerySchema.parse({ bbox: '141,-11,95,6' })).toThrow();
    expect(() => eventListQuerySchema.parse({ bbox: '95,-11,141' })).toThrow();
    expect(() => eventListQuerySchema.parse({ hazard: 'meteor' })).toThrow();
    expect(() => eventSummaryQuerySchema.parse({ severity: 'catastrophic' })).toThrow();
  });

  it('parses layer and radius query shapes', () => {
    const facilities = facilitiesLayerQuerySchema.parse({
      types: 'hospital,clinic',
      limit: '10',
    });
    const radius = radiusAnalysisQuerySchema.parse({
      lng: '104.59',
      lat: '-5.34',
    });

    expect(facilities.types).toEqual(['hospital', 'clinic']);
    expect(facilities.limit).toBe(10);
    expect(radius.lng).toBe(104.59);
    expect(radius.radiusKm).toBe(50);
  });

  it('maps parsed event filters to the service input', () => {
    const query = eventSummaryQuerySchema.parse({
      hazard: 'flood',
      severity: 'moderate',
      provider: 'gdacs',
      from: '2026-11-01',
    });
    const filters = toServiceFilters(query);

    expect(filters).toMatchObject({
      hazards: ['flood'],
      severities: ['moderate'],
      providers: ['gdacs'],
    });
    expect(filters.from).toBeInstanceOf(Date);
    expect(filters.bbox).toBeUndefined();
  });
});
