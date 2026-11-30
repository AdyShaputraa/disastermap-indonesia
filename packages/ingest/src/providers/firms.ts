import { parse } from 'csv-parse/sync';
import { z } from 'zod';
import { assertHttpSuccess } from '../http.js';
import { parseNumber, pointGeometry, roundTo } from '../normalize.js';
import type { BoundingBox } from '../normalize.js';
import type {
  NormalizedEvent,
  NormalizedSeverity,
  ProviderAdapter,
  ProviderFetchContext,
} from '../types.js';

const rowSchema = z
  .object({
    latitude: z.string().min(1),
    longitude: z.string().min(1),
    acq_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    acq_time: z.string().min(3),
    satellite: z.string().optional(),
    instrument: z.string().optional(),
    confidence: z.string().optional(),
    frp: z.string().optional(),
    daynight: z.string().optional(),
  })
  .passthrough();

export interface FirmsAdapterOptions {
  mapKey?: string;
  source?: string;
  bbox?: BoundingBox;
  dayRange?: number;
  date?: string;
  baseUrl?: string;
}

export class FirmsAdapter implements ProviderAdapter {
  readonly id = 'nasa_firms' as const;
  readonly kind = 'event' as const;
  readonly documentationUrl = 'https://firms.modaps.eosdis.nasa.gov/api/area/';

  private readonly mapKey?: string;
  private readonly source: string;
  private readonly bbox: BoundingBox;
  private readonly dayRange: number;
  private readonly date?: string;
  private readonly baseUrl: string;

  constructor(options: FirmsAdapterOptions = {}) {
    this.mapKey = options.mapKey;
    this.source = options.source ?? 'VIIRS_NOAA20_NRT';
    this.bbox = options.bbox ?? { west: 95, south: -11, east: 141, north: 6 };
    this.dayRange = Math.min(5, Math.max(1, options.dayRange ?? 1));
    this.date = options.date;
    this.baseUrl = (
      options.baseUrl ?? 'https://firms.modaps.eosdis.nasa.gov/api/area/csv'
    ).replace(/\/$/, '');
  }

  isConfigured(): boolean {
    return Boolean(this.mapKey?.trim());
  }

  async fetch(context: ProviderFetchContext): Promise<NormalizedEvent[]> {
    if (!this.mapKey) {
      throw new Error('FIRMS_MAP_KEY is required for NASA FIRMS ingestion');
    }

    const area = `${this.bbox.west},${this.bbox.south},${this.bbox.east},${this.bbox.north}`;
    const url = `${this.baseUrl}/${encodeURIComponent(this.mapKey)}/${encodeURIComponent(
      this.source,
    )}/${area}/${this.dayRange}${this.date ? `/${this.date}` : ''}`;
    const response = await context.http.request({
      url,
      headers: { accept: 'text/csv' },
    });
    assertHttpSuccess(response);

    const rows = z
      .array(rowSchema)
      .parse(
        parse(response.body, {
          columns: true,
          skip_empty_lines: true,
          trim: true,
          relax_column_count: true,
        }),
      );

    return rows.map((row) => normalizeRow(row, this.source));
  }
}

function normalizeRow(row: z.infer<typeof rowSchema>, source: string): NormalizedEvent {
  const latitude = parseNumber(row.latitude);
  const longitude = parseNumber(row.longitude);

  if (
    latitude === undefined ||
    longitude === undefined ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new Error(`FIRMS returned invalid coordinates: ${row.latitude},${row.longitude}`);
  }

  const time = row.acq_time.padStart(4, '0');
  const occurredAt = new Date(
    `${row.acq_date}T${time.slice(0, 2)}:${time.slice(2, 4)}:00.000Z`,
  );

  if (Number.isNaN(occurredAt.getTime())) {
    throw new Error(`FIRMS returned an invalid acquisition time: ${row.acq_time}`);
  }

  const frp = parseNumber(row.frp);
  const satellite = row.satellite ?? source;
  const roundedLatitude = roundTo(latitude, 4);
  const roundedLongitude = roundTo(longitude, 4);

  return {
    kind: 'event',
    provider: 'nasa_firms',
    externalId: `firms:${source}:${row.acq_date}:${time}:${satellite}:${roundedLatitude}:${roundedLongitude}`,
    sourceUrl: 'https://firms.modaps.eosdis.nasa.gov/map/',
    hazard: 'wildfire',
    title: `Fire detection ${satellite} ${row.acq_date} ${time}Z`.slice(0, 300),
    description: [
      frp === undefined ? 'FRP unavailable' : `FRP ${frp} MW`,
      row.confidence ? `confidence ${row.confidence}` : undefined,
      row.daynight ? `day/night ${row.daynight}` : undefined,
    ]
      .filter((part): part is string => Boolean(part))
      .join(', '),
    severity: severityFromFrp(frp),
    occurredAt,
    countryCode: 'IDN',
    geometry: pointGeometry(roundedLongitude, roundedLatitude),
    raw: row,
  };
}

function severityFromFrp(frp: number | undefined): NormalizedSeverity {
  if (frp === undefined) {
    return 'unknown';
  }
  if (frp < 10) {
    return 'minor';
  }
  if (frp < 50) {
    return 'moderate';
  }
  if (frp < 200) {
    return 'severe';
  }
  return 'extreme';
}
