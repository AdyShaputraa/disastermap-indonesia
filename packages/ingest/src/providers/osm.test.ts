import { describe, expect, it, vi } from 'vitest';
import { FakeHttpClient, jsonResponse } from '../../test/http-helpers.js';
import type { ProviderFetchContext, ProviderLogger } from '../types.js';
import { OsmAdapter } from './osm.js';

const logger: ProviderLogger = {
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
};

function context(http: FakeHttpClient): ProviderFetchContext {
  return { http, logger };
}

// Synthetic Overpass response using the documented element and center fields.
const overpassResponse = {
  version: 0.6,
  generator: 'Overpass API',
  osm3s: {
    timestamp_osm_base: '2026-11-30T00:00:00Z',
    copyright: 'The data included in this document is from www.openstreetmap.org.',
  },
  elements: [
    {
      type: 'node',
      id: 1001,
      lat: -6.1754,
      lon: 106.8272,
      tags: {
        amenity: 'hospital',
        name: 'Rumah Sakit Contoh',
        'addr:street': 'Jalan Contoh',
        'addr:city': 'Jakarta',
        capacity: '250',
      },
    },
    {
      type: 'way',
      id: 2002,
      center: { lat: -6.2, lon: 106.85 },
      tags: {
        amenity: 'clinic',
        name: 'Klinik Contoh',
        beds: '12',
      },
    },
    {
      type: 'relation',
      id: 3003,
      center: { lat: -6.3, lon: 106.9 },
      tags: {
        amenity: 'fire_station',
        name: 'Pos Pemadam Contoh',
      },
    },
    {
      type: 'node',
      id: 4004,
      lat: -6.1,
      lon: 106.8,
      tags: { amenity: 'hospital' },
    },
    {
      type: 'node',
      id: 5005,
      lat: -6.1,
      lon: 106.8,
      tags: { amenity: 'cafe', name: 'Not a facility' },
    },
  ],
};

describe('OSM adapter', () => {
  it('is disabled by default', () => {
    expect(new OsmAdapter().isConfigured()).toBe(false);
  });

  it('normalises named health and fire facilities', async () => {
    const http = new FakeHttpClient(() => jsonResponse(overpassResponse));
    const adapter = new OsmAdapter({
      enabled: true,
      bbox: { west: 95, south: -11, east: 141, north: 6 },
    });

    const facilities = await adapter.fetch(context(http));

    expect(facilities).toHaveLength(3);
    expect(facilities[0]).toMatchObject({
      kind: 'facility',
      provider: 'osm',
      externalId: 'osm:node/1001',
      facilityType: 'hospital',
      capacity: 250,
      address: 'Jalan Contoh, Jakarta',
      geometry: { type: 'Point', coordinates: [106.8272, -6.1754] },
    });
    expect(facilities[1]).toMatchObject({
      externalId: 'osm:way/2002',
      facilityType: 'clinic',
      capacity: 12,
    });
    expect(facilities[2]).toMatchObject({
      externalId: 'osm:relation/3003',
      facilityType: 'fire_station',
    });

    const body = http.calls[0]?.body ?? '';
    expect(body).toContain('amenity');
    expect(decodeURIComponent(body)).toContain('nwr["amenity"="hospital"](-11,95,6,141)');
  });

  it('refuses to call the public endpoint while disabled', async () => {
    const http = new FakeHttpClient(() => jsonResponse(overpassResponse));
    const adapter = new OsmAdapter();

    await expect(adapter.fetch(context(http))).rejects.toThrow('disabled');
    expect(http.calls).toHaveLength(0);
  });
});
