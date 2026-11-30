import { z } from 'zod';
import { assertHttpSuccess } from '../http.js';
import {
  parseNumber,
  parseUtcDate,
  severityFromAlert,
  severityFromMagnitude,
} from '../normalize.js';
import type { Hazard, NormalizedEvent, ProviderAdapter, ProviderFetchContext } from '../types.js';

const featureSchema = z
  .object({
    type: z.literal('Feature'),
    geometry: z
      .object({
        type: z.literal('Point'),
        coordinates: z.array(z.number()).min(2),
      })
      .passthrough()
      .nullable()
      .optional(),
    properties: z
      .object({
        eventtype: z.string(),
        eventid: z.number(),
        episodeid: z.number().optional(),
        name: z.string().optional(),
        description: z.string().optional(),
        htmldescription: z.string().optional(),
        alertlevel: z.string().optional(),
        country: z.string().optional(),
        iso3: z.string().optional(),
        fromdate: z.string(),
        todate: z.string().optional(),
        datemodified: z.string().optional(),
        url: z
          .object({
            report: z.string().optional(),
            details: z.string().optional(),
          })
          .optional(),
        severitydata: z
          .object({
            severity: z.number().optional(),
            severitytext: z.string().optional(),
            severityunit: z.string().optional(),
          })
          .optional(),
        affectedcountries: z
          .array(z.object({ iso3: z.string() }).passthrough())
          .optional(),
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

const HAZARD_BY_EVENT_TYPE: Record<string, Hazard> = {
  EQ: 'earthquake',
  TC: 'cyclone',
  FL: 'flood',
  VO: 'volcanic_eruption',
  WF: 'wildfire',
  DR: 'drought',
  TS: 'tsunami',
};

export interface GdacsAdapterOptions {
  baseUrl?: string;
  countryIso3?: string;
  eventTypes?: string[];
  pageSize?: number;
  now?: () => Date;
}

export class GdacsAdapter implements ProviderAdapter {
  readonly id = 'gdacs' as const;
  readonly kind = 'event' as const;
  readonly documentationUrl = 'https://www.gdacs.org/gdacsapi/swagger/index.html';

  private readonly baseUrl: string;
  private readonly countryIso3: string;
  private readonly eventTypes: string[];
  private readonly pageSize: number;
  private readonly now: () => Date;

  constructor(options: GdacsAdapterOptions = {}) {
    this.baseUrl = (
      options.baseUrl ?? 'https://www.gdacs.org/gdacsapi/api/Events/geteventlist/search'
    );
    this.countryIso3 = options.countryIso3 ?? 'IDN';
    this.eventTypes = options.eventTypes ?? ['EQ', 'TC', 'FL', 'VO', 'DR', 'WF'];
    this.pageSize = Math.min(100, Math.max(1, options.pageSize ?? 100));
    this.now = options.now ?? (() => new Date());
  }

  isConfigured(): boolean {
    return true;
  }

  async fetch(context: ProviderFetchContext): Promise<NormalizedEvent[]> {
    const url = new URL(this.baseUrl);
    url.searchParams.set('eventlist', this.eventTypes.join(','));
    url.searchParams.set('pageSize', String(this.pageSize));
    url.searchParams.set('pageNumber', '1');

    if (context.since) {
      url.searchParams.set('fromDate', context.since.toISOString());
      url.searchParams.set('toDate', this.now().toISOString());
    }

    const response = await context.http.request({
      url: url.toString(),
      headers: { accept: 'application/geo+json' },
    });
    assertHttpSuccess(response);
    const collection = responseSchema.parse(JSON.parse(response.body));
    const events: NormalizedEvent[] = [];

    for (const feature of collection.features) {
      const properties = feature.properties;
      const affected = properties.affectedcountries?.some(
        (country) => country.iso3 === this.countryIso3,
      );

      if (properties.iso3 !== this.countryIso3 && !affected) {
        continue;
      }

      if (!feature.geometry) {
        context.logger.warn(
          { eventtype: properties.eventtype, eventid: properties.eventid },
          'GDACS event has no geometry',
        );
        continue;
      }

      const longitude = feature.geometry.coordinates[0];
      const latitude = feature.geometry.coordinates[1];

      if (longitude === undefined || latitude === undefined) {
        continue;
      }

      const magnitude =
        properties.severitydata?.severityunit === 'M' || properties.eventtype === 'EQ'
          ? parseNumber(properties.severitydata?.severity)
          : undefined;
      const alertSeverity = severityFromAlert(properties.alertlevel);
      const severity =
        alertSeverity === 'unknown' ? severityFromMagnitude(magnitude) : alertSeverity;
      const title = (
        properties.name ||
        properties.description ||
        properties.htmldescription ||
        `GDACS ${properties.eventtype} ${properties.eventid}`
      ).slice(0, 300);
      const sourceUrl = properties.url?.report ?? properties.url?.details;

      events.push({
        kind: 'event',
        provider: 'gdacs',
        externalId: `gdacs:${properties.eventtype}:${properties.eventid}:${
          properties.episodeid ?? ''
        }`,
        ...(sourceUrl ? { sourceUrl } : {}),
        hazard: HAZARD_BY_EVENT_TYPE[properties.eventtype] ?? 'other',
        title,
        description: properties.htmldescription ?? properties.description,
        severity,
        ...(magnitude === undefined ? {} : { magnitude }),
        occurredAt: parseUtcDate(properties.fromdate),
        countryCode: this.countryIso3,
        geometry: { type: 'Point', coordinates: [longitude, latitude] },
        raw: feature,
      });
    }

    return events;
  }
}
