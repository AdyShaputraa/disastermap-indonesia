import { describe, expect, it, vi } from 'vitest';
import { FakeHttpClient, jsonResponse } from '../../test/http-helpers.js';
import type { ProviderFetchContext, ProviderLogger } from '../types.js';
import { BnpbCkanAdapter } from './bnpb-ckan.js';

const logger: ProviderLogger = {
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
};

function context(http: FakeHttpClient): ProviderFetchContext {
  return { http, logger };
}

// Synthetic fixture using the documented CKAN Action API and the fields from
// the BNPB data-bencana-indonesia province resource. It is not a live capture.
const packageResponse = {
  help: 'https://data.bnpb.go.id/api/3/action/help_show?name=package_show',
  success: true,
  result: {
    id: 'f61d78e5-04c6-4ce8-9acf-e425dadc1f4d',
    name: 'data-bencana-indonesia',
    title: 'Kompilasi Data Kejadian dan Dampak Bencana',
    license_id: 'odc-by',
    resources: [
      {
        id: '5dfcae7e-acb3-4548-82b5-61d876ea478a',
        name: 'Jumlah Kejadian Bencana Menurut Provinsi Tahun 2010-2024',
        url: 'https://data.bnpb.go.id/dataset/example/resource/province/download/data.xlsx',
        format: 'XLSX',
        datastore_active: true,
      },
    ],
  },
};

const datastoreResponse = {
  success: true,
  result: {
    resource_id: '5dfcae7e-acb3-4548-82b5-61d876ea478a',
    total: 2,
    records: [
      {
        _id: 1,
        'Kode Wilayah Provinsi': 11,
        'Nama Provinsi': 'ACEH',
        Latitude: 4.6951,
        Longitude: 96.9103,
        '2023.0': 236,
        '2024.0': 99,
      },
      {
        _id: 2,
        'Kode Wilayah Provinsi': 12,
        'Nama Provinsi': 'SUMATERA UTARA',
        Latitude: 2.1154,
        Longitude: 99.8213,
        '2023.0': 217,
        '2024.0': 350,
      },
    ],
  },
};

describe('BNPB CKAN adapter', () => {
  it('normalises province-year disaster counts as statistics', async () => {
    const http = new FakeHttpClient((request) =>
      request.url.includes('package_show')
        ? jsonResponse(packageResponse)
        : jsonResponse(datastoreResponse),
    );
    const adapter = new BnpbCkanAdapter({
      baseUrl: 'https://data.bnpb.test',
      pageSize: 500,
    });

    const records = await adapter.fetch(context(http));

    expect(records).toHaveLength(4);
    expect(records[0]).toMatchObject({
      kind: 'statistic',
      provider: 'bnpb_ckan',
      datasetId: 'f61d78e5-04c6-4ce8-9acf-e425dadc1f4d',
      resourceId: '5dfcae7e-acb3-4548-82b5-61d876ea478a',
      regionCode: '11',
      regionName: 'ACEH',
      metric: 'disaster_count',
      year: 2023,
      value: 236,
      location: { type: 'Point', coordinates: [96.9103, 4.6951] },
    });
    expect(records[0]?.sourceUrl).toContain('data.bnpb.go.id');
    expect(http.calls).toHaveLength(2);
    expect(http.calls[1]?.url).toContain('datastore_search');
    expect(http.calls[1]?.url).toContain('resource_id=5dfcae7e');
  });

  it('fails when CKAN reports success false', async () => {
    const http = new FakeHttpClient(() =>
      jsonResponse({ success: false, error: { message: 'Access denied' } }),
    );
    const adapter = new BnpbCkanAdapter({ baseUrl: 'https://data.bnpb.test' });

    await expect(adapter.fetch(context(http))).rejects.toThrow(
      'unsuccessful response',
    );
  });

  it('fails when records contain no yearly values', async () => {
    const http = new FakeHttpClient((request) =>
      request.url.includes('package_show')
        ? jsonResponse(packageResponse)
        : jsonResponse({
            success: true,
            result: {
              total: 1,
              records: [{ 'Kode Wilayah Provinsi': 11, 'Nama Provinsi': 'ACEH' }],
            },
          }),
    );
    const adapter = new BnpbCkanAdapter({ baseUrl: 'https://data.bnpb.test' });

    await expect(adapter.fetch(context(http))).rejects.toThrow(
      'no yearly disaster statistics',
    );
  });
});
