import { describe, expect, it, vi } from 'vitest';
import { FakeHttpClient, textResponse } from '../../test/http-helpers.js';
import type { ProviderFetchContext, ProviderLogger } from '../types.js';
import { FirmsAdapter } from './firms.js';

const logger: ProviderLogger = {
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
};

// Synthetic fixture using the documented VIIRS NRT columns. Values are not a
// live FIRMS response.
const viirsCsv = [
  'latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,instrument,confidence,version,bright_ti5,frp,daynight',
  '-6.1754,106.8272,331.2,0.4,0.4,2026-11-30,0530,N20,VIIRS,n,2.0NRT,290.1,12.5,D',
  '-6.1800,106.8300,340.1,0.4,0.4,2026-11-30,0545,N20,VIIRS,h,2.0NRT,295.2,250.0,D',
].join('\n');

function context(http: FakeHttpClient): ProviderFetchContext {
  return { http, logger };
}

describe('FIRMS adapter', () => {
  it('is unconfigured without a MAP_KEY', () => {
    expect(new FirmsAdapter().isConfigured()).toBe(false);
  });

  it('requests the documented area CSV and normalises VIIRS detections', async () => {
    const http = new FakeHttpClient(() => textResponse(viirsCsv));
    const adapter = new FirmsAdapter({ mapKey: 'test-key' });

    const events = await adapter.fetch(context(http));

    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({
      provider: 'nasa_firms',
      hazard: 'wildfire',
      severity: 'moderate',
      occurredAt: new Date('2026-11-30T05:30:00.000Z'),
      countryCode: 'IDN',
      geometry: { type: 'Point', coordinates: [106.8272, -6.1754] },
    });
    expect(events[1]?.severity).toBe('extreme');
    expect(events[0]?.externalId).toContain('VIIRS_NOAA20_NRT');
    expect(http.calls[0]?.url).toContain(
      '/api/area/csv/test-key/VIIRS_NOAA20_NRT/95,-11,141,6/1',
    );
  });

  it('accepts MODIS brightness column variants', async () => {
    const modisCsv = [
      'latitude,longitude,brightness,scan,track,acq_date,acq_time,satellite,instrument,confidence,version,bright_t31,frp,daynight',
      '-2.5000,118.0000,320.1,1.0,1.0,2026-11-30,0610,T,MODIS,80,6.1NRT,290.0,8.0,D',
    ].join('\n');
    const http = new FakeHttpClient(() => textResponse(modisCsv));
    const adapter = new FirmsAdapter({ mapKey: 'test-key', source: 'MODIS_NRT' });

    const events = await adapter.fetch(context(http));

    expect(events).toHaveLength(1);
    expect(events[0]?.severity).toBe('minor');
    expect(http.calls[0]?.url).toContain('/MODIS_NRT/');
  });

  it('rejects invalid coordinates instead of inventing a location', async () => {
    const invalidCsv = [
      'latitude,longitude,acq_date,acq_time',
      'not-a-number,106.8,2026-11-30,0530',
    ].join('\n');
    const http = new FakeHttpClient(() => textResponse(invalidCsv));
    const adapter = new FirmsAdapter({ mapKey: 'test-key' });

    await expect(adapter.fetch(context(http))).rejects.toThrow('invalid coordinates');
  });
});
