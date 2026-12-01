import {
  DISASTER_HAZARDS,
  type DisasterHazard,
  type DisasterSeverity,
  EVENT_SEVERITIES,
  SOURCE_PROVIDERS,
  type SourceProvider,
} from '@disastermap/shared';
import { z } from 'zod';

function splitCsv(value: unknown): unknown {
  if (typeof value === 'string') {
    return value
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean);
  }

  return value;
}

const hazardList = z.preprocess(splitCsv, z.array(z.enum(DISASTER_HAZARDS)).optional());
const severityList = z.preprocess(splitCsv, z.array(z.enum(EVENT_SEVERITIES)).optional());
const providerList = z.preprocess(splitCsv, z.array(z.enum(SOURCE_PROVIDERS)).optional());

const dateValue = z
  .string()
  .trim()
  .min(1)
  .refine((value) => !Number.isNaN(Date.parse(value)), 'must be an ISO date or timestamp')
  .transform((value) => new Date(value));

const bboxValue = z.string().transform((value, context) => {
  const parts = value.split(',').map((part) => Number(part.trim()));

  if (parts.length !== 4 || parts.some((part) => !Number.isFinite(part))) {
    context.addIssue({
      code: 'custom',
      message: 'must be west,south,east,north',
    });
    return z.NEVER;
  }

  const [west, south, east, north] = parts as [number, number, number, number];

  if (west < -180 || east > 180 || south < -90 || north > 90 || west >= east || south >= north) {
    context.addIssue({
      code: 'custom',
      message: 'must satisfy -180 <= west < east <= 180 and -90 <= south < north <= 90',
    });
    return z.NEVER;
  }

  return [west, south, east, north] as [number, number, number, number];
});

const eventFiltersShape = {
  hazard: hazardList,
  severity: severityList,
  provider: providerList,
  from: dateValue.optional(),
  to: dateValue.optional(),
  bbox: bboxValue.optional(),
};

export const eventListQuerySchema = z.object({
  ...eventFiltersShape,
  q: z.string().trim().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(5000).default(3000),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

export const eventSummaryQuerySchema = z.object(eventFiltersShape);

export const eventFilterMetaQuerySchema = z.object({
  from: dateValue.optional(),
  to: dateValue.optional(),
});

export const analyticsQuerySchema = z.object({
  from: dateValue.optional(),
  to: dateValue.optional(),
  hazard: hazardList,
  severity: severityList,
  provider: providerList,
});

const facilityTypes = [
  'hospital',
  'clinic',
  'shelter',
  'evacuation_point',
  'fire_station',
  'warehouse',
] as const;
const administrativeLevels = ['province', 'regency', 'district', 'village'] as const;
const riskSeverities = ['low', 'moderate', 'high', 'critical'] as const;

export const facilitiesLayerQuerySchema = z.object({
  bbox: bboxValue.optional(),
  types: z.preprocess(splitCsv, z.array(z.enum(facilityTypes)).optional()),
  limit: z.coerce.number().int().min(1).max(5000).default(2500),
});

export const riskZonesLayerQuerySchema = z.object({
  bbox: bboxValue.optional(),
  hazard: z.enum(DISASTER_HAZARDS).optional(),
  severity: z.enum(riskSeverities).optional(),
  limit: z.coerce.number().int().min(1).max(2000).default(1000),
});

export const administrativeLayerQuerySchema = z.object({
  bbox: bboxValue.optional(),
  level: z.enum(administrativeLevels).optional(),
  limit: z.coerce.number().int().min(1).max(1000).default(500),
});

export const radiusAnalysisQuerySchema = z.object({
  lng: z.coerce.number().finite().min(-180).max(180),
  lat: z.coerce.number().finite().min(-90).max(90),
  radiusKm: z.coerce.number().finite().min(1).max(500).default(50),
  hazard: hazardList,
  from: dateValue.optional(),
  to: dateValue.optional(),
});

export const eventIdSchema = z.string().uuid();

export function toServiceFilters(
  query: z.infer<typeof eventListQuerySchema> | z.infer<typeof eventSummaryQuerySchema>,
) {
  return {
    hazards: query.hazard as DisasterHazard[] | undefined,
    severities: query.severity as DisasterSeverity[] | undefined,
    providers: query.provider as SourceProvider[] | undefined,
    from: query.from,
    to: query.to,
    bbox: query.bbox,
    ...('q' in query ? { q: query.q } : {}),
    ...('limit' in query ? { limit: query.limit } : {}),
    ...('offset' in query ? { offset: query.offset } : {}),
  };
}
