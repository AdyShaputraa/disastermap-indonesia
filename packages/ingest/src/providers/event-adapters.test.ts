import { describe, expect, it, vi } from 'vitest';
import { FakeHttpClient, jsonResponse } from '../../test/http-helpers.js';
import type { ProviderFetchContext, ProviderLogger } from '../types.js';
import { BmkgAdapter } from './bmkg.js';
import { GdacsAdapter } from './gdacs.js';
import { UsgsAdapter } from './usgs.js';

const logger: ProviderLogger = {
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
};

function context(http: FakeHttpClient): ProviderFetchContext {
  return { http, logger };
}

describe('BMKG adapter', () => {
  const latest = {
    Infogempa: {
      gempa: {
        Tanggal: '30 Nov 2026',
        Jam: '19:28:04 WIB',
        DateTime: '2026-11-30T12:28:04+00:00',
        Coordinates: '-5.34,104.59',
        Lintang: '5.34 LS',
        Bujur: '104.59 BT',
        Magnitude: '4.1',
        Kedalaman: '4 km',
        Wilayah: 'Pusat gempa berada di darat 19 km barat laut Tanggamus',
        Potensi: 'Gempa ini dirasakan untuk diteruskan pada masyarakat',
        Dirasakan: 'II - III Tanggamus',
        Shakemap: '20261130192804.mmi.jpg',
      },
    },
  };

  const recent = {
    Infogempa: {
      gempa: [
        {
          Tanggal: '29 Nov 2026',
          Jam: '22:18:57 WIB',
          DateTime: '2026-11-29T15:18:57+00:00',
          Coordinates: '0.10,124.09',
          Lintang: '0.10 LU',
          Bujur: '124.09 BT',
          Magnitude: '5.1',
          Kedalaman: '10 km',
          Wilayah: '32 km Tenggara BOLAANGUKI',
          Potensi: 'Tidak berpotensi tsunami',
        },
      ],
    },
  };

  it('normalises latest and recent earthquake bulletins', async () => {
    const http = new FakeHttpClient((request) =>
      request.url.endsWith('autogempa.json') ? jsonResponse(latest) : jsonResponse(recent),
    );
    const adapter = new BmkgAdapter({ baseUrl: 'https://bmkg.test/DataMKG/TEWS' });

    const events = await adapter.fetch(context(http));

    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      kind: 'event',
      provider: 'bmkg',
      hazard: 'earthquake',
      magnitude: 4.1,
      severity: 'minor',
      occurredAt: new Date('2026-11-30T12:28:04.000Z'),
      geometry: { type: 'Point', coordinates: [104.59, -5.34] },
      countryCode: 'IDN',
    });
    expect(events[0]?.title).toContain('M4.1');
    expect(events[0]?.description).toContain('Kedalaman 4 km');
    expect(http.calls).toHaveLength(2);
  });

  it('rejects malformed provider data', async () => {
    const http = new FakeHttpClient(() => jsonResponse({ unexpected: true }));
    const adapter = new BmkgAdapter({ baseUrl: 'https://bmkg.test/DataMKG/TEWS' });

    await expect(adapter.fetch(context(http))).rejects.toThrow();
  });
});

describe('USGS adapter', () => {
  const fixture = {
    type: 'FeatureCollection',
    metadata: { generated: 1796052911000, url: 'https://example.test', title: 'USGS' },
    features: [
      {
        type: 'Feature',
        id: 'us6000uebr',
        properties: {
          mag: 4.5,
          place: '70 km WSW of Modisi, Indonesia',
          time: 1795965542767,
          updated: 1795966432040,
          url: 'https://earthquake.usgs.gov/earthquakes/eventpage/us6000uebr',
          alert: 'green',
          tsunami: 0,
          title: 'M 4.5 - 70 km WSW of Modisi, Indonesia',
          type: 'earthquake',
        },
        geometry: { type: 'Point', coordinates: [123.8897, 0.1226, 168.059] },
      },
      {
        type: 'Feature',
        id: 'us-quarry',
        properties: {
          mag: 2.1,
          place: 'Quarry blast',
          time: 1795965542767,
          type: 'quarry blast',
        },
        geometry: { type: 'Point', coordinates: [100, -1, 0] },
      },
    ],
  };

  it('normalises earthquakes and ignores non-earthquake event types', async () => {
    const http = new FakeHttpClient(() => jsonResponse(fixture));
    const adapter = new UsgsAdapter({
      now: () => new Date('2026-11-30T16:00:00.000Z'),
    });

    const events = await adapter.fetch(context(http));

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      provider: 'usgs',
      externalId: 'usgs:us6000uebr',
      hazard: 'earthquake',
      severity: 'minor',
      magnitude: 4.5,
      occurredAt: new Date(1795965542767),
      geometry: { type: 'Point', coordinates: [123.8897, 0.1226] },
    });
    expect(events[0]?.sourceUrl).toContain('us6000uebr');
    const requestUrl = new URL(http.calls[0]?.url ?? '');
    expect(requestUrl.searchParams.get('format')).toBe('geojson');
    expect(requestUrl.searchParams.get('minlatitude')).toBe('-11');
    expect(requestUrl.searchParams.get('maxlongitude')).toBe('141');
  });
});

describe('GDACS adapter', () => {
  const fixture = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [121.3517, -8.3101] },
        properties: {
          eventtype: 'EQ',
          eventid: 1558059,
          episodeid: 1725109,
          name: 'Earthquake in Indonesia',
          htmldescription: 'Red M 7.7 Earthquake in Indonesia',
          alertlevel: 'Red',
          country: 'Indonesia',
          iso3: 'IDN',
          fromdate: '2026-08-14T21:58:21',
          url: { report: 'https://www.gdacs.org/report.aspx?eventid=1558059' },
          severitydata: { severity: 7.7, severityunit: 'M' },
        },
      },
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [80, 15] },
        properties: {
          eventtype: 'TC',
          eventid: 1,
          name: 'Cyclone in India',
          alertlevel: 'Orange',
          country: 'India',
          iso3: 'IND',
          fromdate: '2026-11-28T00:00:00',
        },
      },
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [110, -7] },
        properties: {
          eventtype: 'FL',
          eventid: 2,
          name: 'Flood affecting Indonesia',
          alertlevel: 'Orange',
          country: 'Indonesia',
          iso3: 'IDN',
          fromdate: '2026-11-28T00:00:00',
          affectedcountries: [{ iso3: 'IDN' }],
        },
      },
    ],
  };

  it('filters to Indonesia and maps GDACS event types', async () => {
    const http = new FakeHttpClient(() => jsonResponse(fixture));
    const adapter = new GdacsAdapter();

    const events = await adapter.fetch(context(http));

    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      provider: 'gdacs',
      hazard: 'earthquake',
      severity: 'extreme',
      magnitude: 7.7,
      occurredAt: new Date('2026-08-14T21:58:21.000Z'),
      countryCode: 'IDN',
    });
    expect(events[1]).toMatchObject({
      hazard: 'flood',
      severity: 'severe',
    });
    expect(events[0]?.sourceUrl).toContain('gdacs.org/report');
    const requestUrl = new URL(http.calls[0]?.url ?? '');
    expect(requestUrl.searchParams.get('eventlist')).toBe('EQ,TC,FL,VO,DR,WF');
    expect(requestUrl.searchParams.get('pageSize')).toBe('100');
  });
});
