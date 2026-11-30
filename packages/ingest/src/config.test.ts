import { describe, expect, it } from 'vitest';
import { parseIngestEnv } from './config.js';
import {
  parseBbox,
  parseDepthKm,
  parseUtcDate,
  severityFromAlert,
  severityFromMagnitude,
} from './normalize.js';

const baseEnv = {
  DATABASE_URL: 'postgresql://disastermap:secret@127.0.0.1:5432/disastermap',
  REDIS_URL: 'redis://127.0.0.1:6379',
};

describe('ingest environment', () => {
  it('applies safe defaults', () => {
    const env = parseIngestEnv(baseEnv);

    expect(env.FIRMS_MAP_KEY).toBeUndefined();
    expect(env.FIRMS_SOURCE).toBe('VIIRS_NOAA20_NRT');
    expect(env.OSM_ENABLED).toBe(false);
    expect(env.INGEST_HTTP_RETRIES).toBe(3);
    expect(env.INGEST_CACHE_ENABLED).toBe(true);
    expect(env.BNPB_CKAN_RESOURCE_ID).toBe(
      '5dfcae7e-acb3-4548-82b5-61d876ea478a',
    );
  });

  it('parses booleans and numbers', () => {
    const env = parseIngestEnv({
      ...baseEnv,
      OSM_ENABLED: 'true',
      INGEST_CACHE_ENABLED: 'false',
      INGEST_HTTP_RETRIES: '5',
    });

    expect(env.OSM_ENABLED).toBe(true);
    expect(env.INGEST_CACHE_ENABLED).toBe(false);
    expect(env.INGEST_HTTP_RETRIES).toBe(5);
  });

  it('rejects an invalid bounding box', () => {
    expect(() => parseIngestEnv({ ...baseEnv, FIRMS_BBOX: '1,2,3' })).toThrowError(
      /FIRMS_BBOX/,
    );
  });
});

describe('normalisation helpers', () => {
  it('parses bounding boxes', () => {
    expect(parseBbox('95,-11,141,6')).toEqual({ west: 95, south: -11, east: 141, north: 6 });
  });

  it('rejects reversed bounding boxes', () => {
    expect(() => parseBbox('141,-11,95,6')).toThrow('west < east');
  });

  it('treats a timestamp without a zone as UTC', () => {
    expect(parseUtcDate('2026-11-30T12:28:04').toISOString()).toBe(
      '2026-11-30T12:28:04.000Z',
    );
    expect(parseUtcDate('2026-11-30T12:28:04+00:00').toISOString()).toBe(
      '2026-11-30T12:28:04.000Z',
    );
  });

  it('parses depth strings and magnitude severity', () => {
    expect(parseDepthKm('141 km')).toBe(141);
    expect(severityFromMagnitude(4.9)).toBe('minor');
    expect(severityFromMagnitude(5.5)).toBe('moderate');
    expect(severityFromMagnitude(6.5)).toBe('severe');
    expect(severityFromMagnitude(7.1)).toBe('extreme');
    expect(severityFromMagnitude(undefined)).toBe('unknown');
  });

  it('maps alert colours to severity', () => {
    expect(severityFromAlert('Green')).toBe('minor');
    expect(severityFromAlert('yellow')).toBe('moderate');
    expect(severityFromAlert('Orange')).toBe('severe');
    expect(severityFromAlert('RED')).toBe('extreme');
    expect(severityFromAlert(null)).toBe('unknown');
  });
});
