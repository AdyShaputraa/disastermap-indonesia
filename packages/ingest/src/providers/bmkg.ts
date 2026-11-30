import { z } from 'zod';
import { assertHttpSuccess } from '../http.js';
import {
  parseDepthKm,
  parseNumber,
  parseUtcDate,
  pointGeometry,
  severityFromMagnitude,
} from '../normalize.js';
import type {
  NormalizedEvent,
  ProviderAdapter,
  ProviderFetchContext,
} from '../types.js';

const gempaSchema = z
  .object({
    Tanggal: z.string(),
    Jam: z.string(),
    DateTime: z.string(),
    Coordinates: z.string(),
    Lintang: z.string(),
    Bujur: z.string(),
    Magnitude: z.string(),
    Kedalaman: z.string(),
    Wilayah: z.string(),
    Potensi: z.string(),
    Dirasakan: z.string().optional(),
    Shakemap: z.string().optional(),
  })
  .passthrough();

const responseSchema = z
  .object({
    Infogempa: z.object({
      gempa: z.union([gempaSchema, z.array(gempaSchema)]),
    }),
  })
  .passthrough();

export interface BmkgAdapterOptions {
  baseUrl?: string;
}

export class BmkgAdapter implements ProviderAdapter {
  readonly id = 'bmkg' as const;
  readonly kind = 'event' as const;
  readonly documentationUrl = 'https://data.bmkg.go.id/gempabumi/';

  private readonly baseUrl: string;

  constructor(options: BmkgAdapterOptions = {}) {
    this.baseUrl = (options.baseUrl ?? 'https://data.bmkg.go.id/DataMKG/TEWS').replace(
      /\/$/,
      '',
    );
  }

  isConfigured(): boolean {
    return true;
  }

  async fetch(context: ProviderFetchContext): Promise<NormalizedEvent[]> {
    const urls = [`${this.baseUrl}/autogempa.json`, `${this.baseUrl}/gempaterkini.json`];
    const responses = await Promise.all(
      urls.map(async (url) => {
        const response = await context.http.request({
          url,
          headers: { accept: 'application/json' },
        });
        assertHttpSuccess(response);
        return responseSchema.parse(JSON.parse(response.body));
      }),
    );

    const events = new Map<string, NormalizedEvent>();

    for (const response of responses) {
      const entries = Array.isArray(response.Infogempa.gempa)
        ? response.Infogempa.gempa
        : [response.Infogempa.gempa];

      for (const entry of entries) {
        const event = normalizeEntry(entry);
        events.set(event.externalId, event);
      }
    }

    return [...events.values()];
  }
}

function normalizeEntry(entry: z.infer<typeof gempaSchema>): NormalizedEvent {
  const magnitude = parseNumber(entry.Magnitude);

  if (magnitude === undefined) {
    throw new Error(`BMKG returned an invalid magnitude: ${entry.Magnitude}`);
  }

  const coordinateParts = entry.Coordinates.split(',').map((part) => Number(part.trim()));
  const latitude = coordinateParts[0];
  const longitude = coordinateParts[1];

  if (
    coordinateParts.length !== 2 ||
    latitude === undefined ||
    longitude === undefined ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude)
  ) {
    throw new Error(`BMKG returned invalid coordinates: ${entry.Coordinates}`);
  }

  const occurredAt = parseUtcDate(entry.DateTime);
  const depthKm = parseDepthKm(entry.Kedalaman);
  const felt = entry.Dirasakan ? ` Dirasakan: ${entry.Dirasakan}.` : '';
  const title = `M${magnitude.toFixed(1)} ${entry.Wilayah}`.slice(0, 300);

  return {
    kind: 'event',
    provider: 'bmkg',
    externalId: `bmkg:${entry.DateTime}:${entry.Coordinates}`,
    sourceUrl: 'https://data.bmkg.go.id/gempabumi/',
    hazard: 'earthquake',
    title,
    description: `${entry.Potensi}.${felt}${
      depthKm === undefined ? '' : ` Kedalaman ${depthKm} km.`
    }`,
    severity: severityFromMagnitude(magnitude),
    magnitude,
    occurredAt,
    countryCode: 'IDN',
    geometry: pointGeometry(longitude, latitude),
    raw: entry,
  };
}
