import type { IngestEnv } from './config.js';
import { parseBbox } from './normalize.js';
import { BmkgAdapter } from './providers/bmkg.js';
import { BnpbCkanAdapter } from './providers/bnpb-ckan.js';
import { FirmsAdapter } from './providers/firms.js';
import { GdacsAdapter } from './providers/gdacs.js';
import { OsmAdapter } from './providers/osm.js';
import { UsgsAdapter } from './providers/usgs.js';
import type { ProviderAdapter, ProviderId } from './types.js';

export interface ProviderRuntime {
  adapter: ProviderAdapter;
  rateLimitMs: number;
  cacheTtlSeconds: number;
}

export type ProviderRuntimes = Record<ProviderId, ProviderRuntime>;

export function createProviderRuntimes(env: IngestEnv): ProviderRuntimes {
  const globalCacheTtl = env.INGEST_CACHE_TTL_SECONDS;

  return {
    bmkg: {
      adapter: new BmkgAdapter(),
      rateLimitMs: 1000,
      cacheTtlSeconds: 60,
    },
    bnpb_ckan: {
      adapter: new BnpbCkanAdapter({
        baseUrl: env.BNPB_CKAN_BASE_URL,
        packageId: env.BNPB_CKAN_PACKAGE_ID,
        resourceId: env.BNPB_CKAN_RESOURCE_ID,
      }),
      rateLimitMs: 1000,
      cacheTtlSeconds: Math.max(globalCacheTtl, 3600),
    },
    nasa_firms: {
      adapter: new FirmsAdapter({
        mapKey: env.FIRMS_MAP_KEY,
        source: env.FIRMS_SOURCE,
        bbox: parseBbox(env.FIRMS_BBOX),
      }),
      rateLimitMs: 1000,
      cacheTtlSeconds: globalCacheTtl,
    },
    usgs: {
      adapter: new UsgsAdapter({ minMagnitude: env.USGS_MIN_MAGNITUDE }),
      rateLimitMs: 1000,
      cacheTtlSeconds: globalCacheTtl,
    },
    gdacs: {
      adapter: new GdacsAdapter(),
      rateLimitMs: 1000,
      cacheTtlSeconds: globalCacheTtl,
    },
    osm: {
      adapter: new OsmAdapter({
        enabled: env.OSM_ENABLED,
        bbox: parseBbox(env.OSM_BBOX),
      }),
      rateLimitMs: 60_000,
      cacheTtlSeconds: 86_400,
    },
  };
}
