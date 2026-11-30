import { describe, expect, it } from 'vitest';
import { buildEventDedupKey, dedupPolicyFor } from './dedup.js';
import type { NormalizedEvent } from './types.js';

function event(overrides: Partial<NormalizedEvent> = {}): Pick<
  NormalizedEvent,
  'hazard' | 'occurredAt' | 'geometry' | 'magnitude'
> {
  return {
    hazard: 'earthquake',
    occurredAt: new Date('2026-11-30T12:20:00.000Z'),
    geometry: { type: 'Point', coordinates: [106.8272, -6.1754] },
    magnitude: 5.4,
    ...overrides,
  };
}

describe('buildEventDedupKey', () => {
  it('is stable for the same event', () => {
    expect(buildEventDedupKey(event())).toBe(buildEventDedupKey(event()));
  });

  it('merges sources within the same hour, cell, and magnitude bucket', () => {
    const bmkg = event({
      occurredAt: new Date('2026-11-30T12:05:00.000Z'),
      magnitude: 5.1,
      geometry: { type: 'Point', coordinates: [106.8272, -6.1754] },
    });
    const usgs = event({
      occurredAt: new Date('2026-11-30T12:45:00.000Z'),
      magnitude: 5.4,
      geometry: { type: 'Point', coordinates: [106.8274, -6.1756] },
    });

    expect(buildEventDedupKey(bmkg)).toBe(buildEventDedupKey(usgs));
  });

  it('separates events in a different magnitude bucket', () => {
    expect(buildEventDedupKey(event({ magnitude: 5.9 }))).not.toBe(
      buildEventDedupKey(event({ magnitude: 6.1 })),
    );
  });

  it('separates events in a different time bucket', () => {
    expect(buildEventDedupKey(event())).not.toBe(
      buildEventDedupKey(
        event({ occurredAt: new Date('2026-11-30T14:05:00.000Z') }),
      ),
    );
  });

  it('separates events in a different spatial cell', () => {
    expect(buildEventDedupKey(event())).not.toBe(
      buildEventDedupKey(
        event({ geometry: { type: 'Point', coordinates: [106.95, -6.1754] } }),
      ),
    );
  });

  it('uses the bounding box centre for polygon geometries', () => {
    const polygonKey = buildEventDedupKey(
      event({
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [106.82, -6.18],
              [106.83, -6.18],
              [106.83, -6.17],
              [106.82, -6.17],
              [106.82, -6.18],
            ],
          ],
        },
      }),
    );
    const pointKey = buildEventDedupKey(
      event({ geometry: { type: 'Point', coordinates: [106.825, -6.175] } }),
    );

    expect(polygonKey).toBe(pointKey);
  });

  it('does not include magnitude for non-earthquake hazards', () => {
    expect(
      buildEventDedupKey(event({ hazard: 'flood', magnitude: 1 })),
    ).toBe(buildEventDedupKey(event({ hazard: 'flood', magnitude: 9 })));
  });

  it('exposes the documented policy', () => {
    expect(dedupPolicyFor('earthquake')).toMatchObject({
      timeWindowMs: 60 * 60 * 1000,
      cellSizeDegrees: 0.02,
      magnitudeAware: true,
    });
  });

  it('rejects a geometry with no coordinates', () => {
    expect(() =>
      buildEventDedupKey(
        event({
          geometry: { type: 'GeometryCollection', geometries: [] },
        }),
      ),
    ).toThrow('without geometry coordinates');
  });
});
