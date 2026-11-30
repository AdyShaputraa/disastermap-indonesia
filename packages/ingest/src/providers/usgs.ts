import { z } from 'zod';
import { assertHttpSuccess } from '../http.js';
import { parseNumber, severityFromAlert, severityFromMagnitude } from '../normalize.js';
import type { BoundingBox } from '../normalize.js';
import type {
  NormalizedEvent,
  ProviderAdapter,
  ProviderFetchContext,
} from '../types.js';

const featureSchema = z
  .object({
    type: z.literal('Feature'),
    id: z.string(),
    properties: z
      .object({
        mag: z.number().nullable().optional(),
        place: z.string().nullable().optional(),
        time: z.number(),
        url: z.string().optional(),
        alert: z.string().nullable().optional(),
        tsunami: z.number().optional(),
        title: z.string().optional(),
        type: z.string().optional(),
      })
      .passthrough(),
    geometry: z
      .object({
        type: z.literal('Point'),
        coordinates: z.array(z.number()).min(2),
      })
      .passthrough(),
  })
  .passthrough();

const responseSchema = z
  .object({
    type: z.literal('FeatureCollection'),
    features: z.array(featureSchema),
  })
  .passthrough();

export interface UsgsAdapterOptions {
  baseUrl?: string;
  bbox?: BoundingBox;
  minMagnitude?: number;
  lookbackHours?: number;
  limit?: number;
  now?: () => Date;
}

export class UsgsAdapter implements ProviderAdapter {
  readonly id = 'usgs' as const;
  readonly kind = 'event' as const;
  readonly documentationUrl = 'https://earthquake.usgs.gov/fdsnws/event/1/';

  private readonly baseUrl: string;
  private readonly bbox: BoundingBox;
  private readonly minMagnitude: number;
  private readonly lookbackHours: number;
  private readonly limit: number;
  private readonly now: () => Date;

  constructor(options: UsgsAdapterOptions = {}) {
    this.baseUrl = (
      options.baseUrl ?? 'https://earthquake.usgs.gov/fdsnws/event/1/query'
    );
    this.bbox = options.bbox ?? { west: 95, south: -11, east: 141, north: 6 };
    this.minMagnitude = options.minMagnitude ?? 4.5;
    this.lookbackHours = options.lookbackHours ?? 24;
    this.limit = options.limit ?? 500;
    this.now = options.now ?? (() => new Date());
  }

  isConfigured(): boolean {
    return true;
  }

  async fetch(context: ProviderFetchContext): Promise<NormalizedEvent[]> {
    const end = this.now();
    const start =
      context.since ??
      new Date(end.getTime() - this.lookbackHours * 60 * 60 * 1000);
    const url = new URL(this.baseUrl);

    url.searchParams.set('format', 'geojson');
    url.searchParams.set('starttime', start.toISOString());
    url.searchParams.set('endtime', end.toISOString());
    url.searchParams.set('minlatitude', String(this.bbox.south));
    url.searchParams.set('maxlatitude', String(this.bbox.north));
    url.searchParams.set('minlongitude', String(this.bbox.west));
    url.searchParams.set('maxlongitude', String(this.bbox.east));
    url.searchParams.set('minmagnitude', String(this.minMagnitude));
    url.searchParams.set('orderby', 'time');
    url.searchParams.set('limit', String(this.limit));

    const response = await context.http.request({
      url: url.toString(),
      headers: { accept: 'application/geo+json' },
    });
    assertHttpSuccess(response);
    const collection = responseSchema.parse(JSON.parse(response.body));
    const events: NormalizedEvent[] = [];

    for (const feature of collection.features) {
      const properties = feature.properties;

      if (properties.type && properties.type !== 'earthquake') {
        continue;
      }

      const longitude = feature.geometry.coordinates[0];
      const latitude = feature.geometry.coordinates[1];

      if (longitude === undefined || latitude === undefined) {
        continue;
      }

      const magnitude = parseNumber(properties.mag) ?? undefined;
      const severity =
        severityFromAlert(properties.alert) === 'unknown'
          ? severityFromMagnitude(magnitude)
          : severityFromAlert(properties.alert);
      const title =
        properties.title ??
        `M${magnitude ?? '?'} - ${properties.place ?? 'Unknown location'}`;

      events.push({
        kind: 'event',
        provider: 'usgs',
        externalId: `usgs:${feature.id}`,
        ...(properties.url ? { sourceUrl: properties.url } : {}),
        hazard: 'earthquake',
        title: title.slice(0, 300),
        description: properties.place ?? undefined,
        severity,
        ...(magnitude === undefined ? {} : { magnitude }),
        occurredAt: new Date(properties.time),
        countryCode: 'IDN',
        geometry: { type: 'Point', coordinates: [longitude, latitude] },
        raw: feature,
      });
    }

    return events;
  }
}
