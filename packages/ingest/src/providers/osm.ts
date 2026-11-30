import { z } from 'zod';
import { assertHttpSuccess } from '../http.js';
import { parseNumber, pointGeometry } from '../normalize.js';
import type { BoundingBox } from '../normalize.js';
import type {
  NormalizedFacility,
  NormalizedFacilityKind,
  ProviderAdapter,
  ProviderFetchContext,
} from '../types.js';

const elementSchema = z
  .object({
    type: z.enum(['node', 'way', 'relation']),
    id: z.number().int(),
    lat: z.number().optional(),
    lon: z.number().optional(),
    center: z.object({ lat: z.number(), lon: z.number() }).optional(),
    tags: z.record(z.string(), z.string()).optional(),
  })
  .passthrough();

const responseSchema = z
  .object({
    elements: z.array(elementSchema),
  })
  .passthrough();

const FACILITY_TYPE_BY_AMENITY: Record<string, NormalizedFacilityKind> = {
  hospital: 'hospital',
  clinic: 'clinic',
  fire_station: 'fire_station',
};

export interface OsmAdapterOptions {
  enabled?: boolean;
  bbox?: BoundingBox;
  baseUrl?: string;
}

export class OsmAdapter implements ProviderAdapter {
  readonly id = 'osm' as const;
  readonly kind = 'facility' as const;
  readonly documentationUrl = 'https://wiki.openstreetmap.org/wiki/Overpass_API';

  private readonly enabled: boolean;
  private readonly bbox: BoundingBox;
  private readonly baseUrl: string;

  constructor(options: OsmAdapterOptions = {}) {
    this.enabled = options.enabled ?? false;
    this.bbox = options.bbox ?? { west: 94.9, south: -11.1, east: 141.1, north: 6.2 };
    this.baseUrl = options.baseUrl ?? 'https://overpass-api.de/api/interpreter';
  }

  isConfigured(): boolean {
    return this.enabled;
  }

  async fetch(context: ProviderFetchContext): Promise<NormalizedFacility[]> {
    if (!this.enabled) {
      throw new Error('OSM ingestion is disabled');
    }

    const bbox = `${this.bbox.south},${this.bbox.west},${this.bbox.north},${this.bbox.east}`;
    const query = [
      '[out:json][timeout:60];',
      '(',
      `nwr["amenity"="hospital"](${bbox});`,
      `nwr["amenity"="clinic"](${bbox});`,
      `nwr["amenity"="fire_station"](${bbox});`,
      ');',
      'out center tags;',
    ].join('\n');
    const body = new URLSearchParams({ data: query }).toString();
    const response = await context.http.request({
      url: this.baseUrl,
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/x-www-form-urlencoded',
      },
      body,
    });
    assertHttpSuccess(response);
    const payload = responseSchema.parse(JSON.parse(response.body));
    const facilities: NormalizedFacility[] = [];

    for (const element of payload.elements) {
      const amenity = element.tags?.amenity;
      const facilityType = amenity ? FACILITY_TYPE_BY_AMENITY[amenity] : undefined;

      if (!facilityType) {
        continue;
      }

      const name = element.tags?.name?.trim();

      if (!name) {
        continue;
      }

      const latitude = element.lat ?? element.center?.lat;
      const longitude = element.lon ?? element.center?.lon;

      if (latitude === undefined || longitude === undefined) {
        continue;
      }

      if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
        continue;
      }

      const capacity = Math.max(
        0,
        Math.trunc(parseNumber(element.tags?.capacity ?? element.tags?.beds) ?? 0),
      );
      const address = buildAddress(element.tags);

      facilities.push({
        kind: 'facility',
        provider: 'osm',
        externalId: `osm:${element.type}/${element.id}`,
        sourceUrl: `https://www.openstreetmap.org/${element.type}/${element.id}`,
        name,
        facilityType,
        ...(address ? { address } : {}),
        ...(capacity > 0 ? { capacity } : {}),
        geometry: pointGeometry(longitude, latitude),
        raw: element,
      });
    }

    return facilities;
  }
}

function buildAddress(tags: Record<string, string> | undefined): string | undefined {
  if (!tags) {
    return undefined;
  }

  const full = tags['addr:full']?.trim();

  if (full) {
    return full;
  }

  const parts = [tags['addr:street'], tags['addr:city']]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part));

  return parts.length > 0 ? parts.join(', ') : undefined;
}
