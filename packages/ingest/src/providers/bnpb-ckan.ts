import { z } from 'zod';
import { assertHttpSuccess } from '../http.js';
import { parseNumber, pointGeometry } from '../normalize.js';
import type {
  NormalizedStatistic,
  ProviderAdapter,
  ProviderFetchContext,
} from '../types.js';

const envelopeSchema = <T extends z.ZodType>(result: T) =>
  z
    .object({
      success: z.boolean(),
      result: result.optional(),
      error: z.unknown().optional(),
    })
    .passthrough();

const resourceSchema = z
  .object({
    id: z.string(),
    name: z.string().optional(),
    url: z.string().optional(),
    format: z.string().optional(),
    datastore_active: z.boolean().optional(),
  })
  .passthrough();

const packageSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    title: z.string(),
    license_id: z.string().optional(),
    license_title: z.string().optional(),
    resources: z.array(resourceSchema),
  })
  .passthrough();

const recordSchema = z.record(z.string(), z.unknown());

const datastoreSchema = z
  .object({
    resource_id: z.string().optional(),
    total: z.number().optional(),
    records: z.array(recordSchema),
    fields: z.array(z.unknown()).optional(),
  })
  .passthrough();

export interface BnpbCkanAdapterOptions {
  baseUrl?: string;
  packageId?: string;
  resourceId?: string;
  pageSize?: number;
}

export class BnpbCkanAdapter implements ProviderAdapter {
  readonly id = 'bnpb_ckan' as const;
  readonly kind = 'statistic' as const;
  readonly documentationUrl = 'https://data.bnpb.go.id/bantuan';

  private readonly baseUrl: string;
  private readonly packageId: string;
  private readonly resourceId: string;
  private readonly pageSize: number;

  constructor(options: BnpbCkanAdapterOptions = {}) {
    this.baseUrl = (options.baseUrl ?? 'https://data.bnpb.go.id').replace(/\/$/, '');
    this.packageId = options.packageId ?? 'data-bencana-indonesia';
    this.resourceId = options.resourceId ?? '5dfcae7e-acb3-4548-82b5-61d876ea478a';
    this.pageSize = Math.max(1, Math.min(1000, options.pageSize ?? 500));
  }

  isConfigured(): boolean {
    return Boolean(this.packageId && this.resourceId);
  }

  async fetch(context: ProviderFetchContext): Promise<NormalizedStatistic[]> {
    const packageUrl = new URL(`${this.baseUrl}/api/3/action/package_show`);
    packageUrl.searchParams.set('id', this.packageId);

    const packageResponse = await context.http.request({
      url: packageUrl.toString(),
      headers: { accept: 'application/json' },
    });
    assertHttpSuccess(packageResponse);
    const packageEnvelope = envelopeSchema(packageSchema).parse(
      JSON.parse(packageResponse.body),
    );

    if (!packageEnvelope.success || !packageEnvelope.result) {
      throw new Error('BNPB CKAN package_show returned an unsuccessful response');
    }

    const dataset = packageEnvelope.result;
    const resource = dataset.resources.find((item) => item.id === this.resourceId);

    if (!resource) {
      throw new Error(
        `BNPB CKAN package ${dataset.name} does not contain resource ${this.resourceId}`,
      );
    }

    const statistics: NormalizedStatistic[] = [];
    let offset = 0;
    let total = 0;

    for (let page = 0; page < 100; page += 1) {
      const dataUrl = new URL(`${this.baseUrl}/api/3/action/datastore_search`);
      dataUrl.searchParams.set('resource_id', this.resourceId);
      dataUrl.searchParams.set('limit', String(this.pageSize));
      dataUrl.searchParams.set('offset', String(offset));

      const dataResponse = await context.http.request({
        url: dataUrl.toString(),
        headers: { accept: 'application/json' },
      });
      assertHttpSuccess(dataResponse);
      const dataEnvelope = envelopeSchema(datastoreSchema).parse(
        JSON.parse(dataResponse.body),
      );

      if (!dataEnvelope.success || !dataEnvelope.result) {
        throw new Error('BNPB CKAN datastore_search returned an unsuccessful response');
      }

      const result = dataEnvelope.result;
      total = result.total ?? total;

      for (const record of result.records) {
        statistics.push(
          ...normalizeRecord(record, {
            datasetId: dataset.id,
            datasetName: dataset.title,
            resourceId: resource.id,
            resourceName: resource.name ?? resource.id,
            sourceUrl: resource.url,
          }),
        );
      }

      offset += result.records.length;

      if (result.records.length === 0 || offset >= total) {
        break;
      }
    }

    if (statistics.length === 0) {
      throw new Error('BNPB CKAN returned no yearly disaster statistics');
    }

    return statistics;
  }
}

function normalizeRecord(
  record: Record<string, unknown>,
  metadata: {
    datasetId: string;
    datasetName: string;
    resourceId: string;
    resourceName: string;
    sourceUrl?: string;
  },
): NormalizedStatistic[] {
  const regionName = record['Nama Provinsi'];
  const regionCodeValue = record['Kode Wilayah Provinsi'];

  if (typeof regionName !== 'string' || regionName.trim() === '') {
    return [];
  }

  if (typeof regionCodeValue !== 'string' && typeof regionCodeValue !== 'number') {
    return [];
  }

  const regionCode = String(regionCodeValue);
  const latitude = parseNumber(record.Latitude);
  const longitude = parseNumber(record.Longitude);
  const location =
    latitude !== undefined &&
    longitude !== undefined &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
      ? pointGeometry(longitude, latitude)
      : undefined;
  const statistics: NormalizedStatistic[] = [];

  for (const [key, value] of Object.entries(record)) {
    const match = key.match(/^(\d{4})(?:\.0)?$/);

    if (!match) {
      continue;
    }

    const year = Number(match[1]);
    const parsed = parseNumber(value);

    if (!Number.isInteger(year) || parsed === undefined) {
      continue;
    }

    statistics.push({
      kind: 'statistic',
      provider: 'bnpb_ckan',
      externalId: `bnpb_ckan:${metadata.resourceId}:${regionCode}:disaster_count:${year}`,
      ...(metadata.sourceUrl ? { sourceUrl: metadata.sourceUrl } : {}),
      datasetId: metadata.datasetId,
      datasetName: metadata.datasetName,
      resourceId: metadata.resourceId,
      resourceName: metadata.resourceName,
      regionCode,
      regionName,
      metric: 'disaster_count',
      year,
      value: parsed,
      ...(location ? { location } : {}),
      raw: record,
    });
  }

  return statistics;
}
