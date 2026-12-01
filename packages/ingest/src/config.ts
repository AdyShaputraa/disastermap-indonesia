import { parseEnv } from '@disastermap/config/validate';
import { z } from 'zod';
import { parseBbox } from './normalize.js';

export const FIRMS_SOURCES = [
  'LANDSAT_NRT',
  'MODIS_NRT',
  'MODIS_SP',
  'VIIRS_NOAA20_NRT',
  'VIIRS_NOAA20_SP',
  'VIIRS_NOAA21_NRT',
  'VIIRS_NOAA21_SP',
  'VIIRS_SNPP_NRT',
  'VIIRS_SNPP_SP',
] as const;

const bbox = z.string().refine(
  (value) => {
    try {
      parseBbox(value);
      return true;
    } catch {
      return false;
    }
  },
  { message: 'must be west,south,east,north' },
);

const postgresUrl = z
  .string()
  .min(1, 'DATABASE_URL is required')
  .refine((value) => /^postgres(ql)?:\/\/.+/.test(value), 'must be a PostgreSQL URL');

const redisUrl = z
  .string()
  .min(1, 'REDIS_URL is required')
  .refine((value) => /^redis(s)?:\/\/.+/.test(value), 'must be a Redis URL');

export const ingestEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  DATABASE_URL: postgresUrl,
  DATABASE_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(15_000),
  REDIS_URL: redisUrl,
  INGEST_USER_AGENT: z
    .string()
    .min(1)
    .default('DisasterMap-Indonesia/0.1 (+https://github.com/AdyShaputraa/disastermap-indonesia)'),
  INGEST_HTTP_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(30_000),
  INGEST_HTTP_RETRIES: z.coerce.number().int().min(1).max(10).default(3),
  INGEST_HTTP_RETRY_BASE_MS: z.coerce.number().int().min(50).max(10_000).default(500),
  INGEST_CACHE_ENABLED: z
    .enum(['true', 'false'])
    .default('true')
    .transform((value) => value === 'true'),
  INGEST_CACHE_TTL_SECONDS: z.coerce.number().int().min(0).max(86_400).default(300),
  INGEST_LOOKBACK_DAYS: z.coerce.number().int().min(1).max(365).default(30),

  FIRMS_MAP_KEY: z.string().min(1).optional(),
  FIRMS_SOURCE: z.enum(FIRMS_SOURCES).default('VIIRS_NOAA20_NRT'),
  FIRMS_BBOX: bbox.default('95,-11,141,6'),

  USGS_MIN_MAGNITUDE: z.coerce.number().min(0).max(9.5).default(4.5),

  BNPB_CKAN_BASE_URL: z.url().default('https://data.bnpb.go.id'),
  BNPB_CKAN_PACKAGE_ID: z.string().min(1).default('data-bencana-indonesia'),
  BNPB_CKAN_RESOURCE_ID: z.string().min(1).default('5dfcae7e-acb3-4548-82b5-61d876ea478a'),

  OSM_ENABLED: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  OSM_BBOX: bbox.default('94.9,-11.1,141.1,6.2'),
});

export type IngestEnv = z.infer<typeof ingestEnvSchema>;

export function parseIngestEnv(
  source: Record<string, string | undefined> = process.env,
): IngestEnv {
  return parseEnv(ingestEnvSchema, source);
}
