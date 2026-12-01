import {
  type IngestionStatus as DbIngestionStatus,
  type ProviderHealthStatus as DbProviderHealthStatus,
  type SourceProvider as DbSourceProvider,
  Prisma,
  type PrismaClient,
} from '@disastermap/database/prisma';
import { buildEventDedupKey } from './dedup.js';
import type {
  Hazard,
  NormalizedEvent,
  NormalizedFacility,
  NormalizedSeverity,
  NormalizedStatistic,
  ProviderId,
  ProviderRunCounts,
} from './types.js';

export type SaveOutcome = 'inserted' | 'updated' | 'deduplicated';

export type RunStatus = 'succeeded' | 'partial' | 'failed' | 'skipped';

export type HealthStatus = 'healthy' | 'degraded' | 'unhealthy' | 'unconfigured' | 'unknown';

export interface ProviderHealthView {
  provider: ProviderId;
  status: HealthStatus;
  checkedAt: string | null;
  lastSuccessAt: string | null;
  lastFailureAt: string | null;
  lastError: string | null;
  consecutiveFailures: number;
  latencyMs: number | null;
}

const PROVIDER_DB: Record<ProviderId, DbSourceProvider> = {
  bmkg: 'BMKG',
  bnpb_ckan: 'BNPB_CKAN',
  nasa_firms: 'NASA_FIRMS',
  usgs: 'USGS',
  gdacs: 'GDACS',
  osm: 'OSM',
};

// Raw SQL targets the PostgreSQL enum values, which are mapped to lowercase
// in schema.prisma. Prisma Client maps the uppercase names above.
const PROVIDER_SQL: Record<ProviderId, string> = {
  bmkg: 'bmkg',
  bnpb_ckan: 'bnpb_ckan',
  nasa_firms: 'nasa_firms',
  usgs: 'usgs',
  gdacs: 'gdacs',
  osm: 'osm',
};

const HAZARD_SQL: Record<Hazard, string> = {
  earthquake: 'earthquake',
  flood: 'flood',
  tsunami: 'tsunami',
  landslide: 'landslide',
  volcanic_eruption: 'volcanic_eruption',
  wildfire: 'wildfire',
  drought: 'drought',
  cyclone: 'cyclone',
  other: 'other',
};

const SEVERITY_SQL: Record<NormalizedSeverity, string> = {
  minor: 'minor',
  moderate: 'moderate',
  severe: 'severe',
  extreme: 'extreme',
  unknown: 'unknown',
};

const RUN_STATUS_DB: Record<RunStatus, DbIngestionStatus> = {
  succeeded: 'SUCCEEDED',
  partial: 'PARTIAL',
  failed: 'FAILED',
  skipped: 'SKIPPED',
};

// Raw SQL uses the lowercase enum labels from schema.prisma, not the Prisma
// Client names.
const HEALTH_STATUS_SQL: Record<HealthStatus, string> = {
  healthy: 'healthy',
  degraded: 'degraded',
  unhealthy: 'unhealthy',
  unconfigured: 'unconfigured',
  unknown: 'unknown',
};

const PROVIDER_FROM_DB: Record<DbSourceProvider, ProviderId> = {
  BMKG: 'bmkg',
  BNPB_CKAN: 'bnpb_ckan',
  NASA_FIRMS: 'nasa_firms',
  USGS: 'usgs',
  GDACS: 'gdacs',
  OSM: 'osm',
};

const HEALTH_STATUS_FROM_DB: Record<DbProviderHealthStatus, HealthStatus> = {
  HEALTHY: 'healthy',
  DEGRADED: 'degraded',
  UNHEALTHY: 'unhealthy',
  UNCONFIGURED: 'unconfigured',
  UNKNOWN: 'unknown',
};

export function toDbProvider(provider: ProviderId): DbSourceProvider {
  return PROVIDER_DB[provider];
}

export class IngestionRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async saveEvent(event: NormalizedEvent): Promise<SaveOutcome> {
    const dedupKey = buildEventDedupKey(event);

    return this.prisma.$transaction(async (tx) => {
      const events = await tx.$queryRaw<Array<{ id: string; inserted: boolean }>>(Prisma.sql`
        INSERT INTO ingested_events
          (id, dedup_key, hazard, title, description, severity, magnitude,
           occurred_at, country_code, location, first_seen_at, last_seen_at, updated_at)
        VALUES
          (gen_random_uuid(), ${dedupKey}, ${HAZARD_SQL[event.hazard]}::hazard_type,
           ${event.title}, ${event.description ?? null},
           ${SEVERITY_SQL[event.severity]}::event_severity, ${event.magnitude ?? null},
           ${event.occurredAt}, ${event.countryCode ?? null},
           ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(event.geometry)}), 4326),
           now(), now(), now())
        ON CONFLICT (dedup_key) DO UPDATE SET
          title = EXCLUDED.title,
          description = COALESCE(EXCLUDED.description, ingested_events.description),
          severity = EXCLUDED.severity,
          magnitude = COALESCE(EXCLUDED.magnitude, ingested_events.magnitude),
          occurred_at = LEAST(ingested_events.occurred_at, EXCLUDED.occurred_at),
          last_seen_at = now(),
          updated_at = now()
        RETURNING id::text AS id, (xmax = 0) AS inserted
      `);

      const canonical = events[0];

      if (!canonical) {
        throw new Error('Event upsert returned no row');
      }

      const sources = await tx.$queryRaw<Array<{ inserted: boolean }>>(Prisma.sql`
        INSERT INTO event_sources
          (id, event_id, provider, external_id, source_url, raw_payload, fetched_at, last_seen_at)
        VALUES
          (gen_random_uuid(), ${canonical.id}::uuid,
           ${PROVIDER_SQL[event.provider]}::source_provider, ${event.externalId},
           ${event.sourceUrl ?? null}, ${JSON.stringify(event.raw)}::jsonb, now(), now())
        ON CONFLICT (provider, external_id) DO UPDATE SET
          event_id = EXCLUDED.event_id,
          source_url = EXCLUDED.source_url,
          raw_payload = EXCLUDED.raw_payload,
          last_seen_at = now()
        RETURNING (xmax = 0) AS inserted
      `);

      if (canonical.inserted) {
        return 'inserted';
      }

      return sources[0]?.inserted ? 'deduplicated' : 'updated';
    });
  }

  async saveFacility(facility: NormalizedFacility): Promise<SaveOutcome> {
    const code = facility.externalId.replace(/[:/]+/g, '-').slice(0, 64);
    const rows = await this.prisma.$queryRaw<Array<{ inserted: boolean }>>(Prisma.sql`
      INSERT INTO facilities
        (id, code, name, type, status, address, capacity, source, source_id,
         source_url, raw_payload, last_synced_at, location, updated_at)
      VALUES
        (gen_random_uuid(), ${code}, ${facility.name},
         ${facility.facilityType}::facility_type, 'active'::facility_status,
         ${facility.address ?? null}, ${facility.capacity ?? null},
         ${PROVIDER_SQL[facility.provider]}::source_provider, ${facility.externalId},
         ${facility.sourceUrl ?? null}, ${JSON.stringify(facility.raw)}::jsonb, now(),
         ST_SetSRID(ST_MakePoint(${facility.geometry.coordinates[0]}, ${facility.geometry.coordinates[1]}), 4326)::geography,
         now())
      ON CONFLICT (source, source_id) DO UPDATE SET
        name = EXCLUDED.name,
        type = EXCLUDED.type,
        status = EXCLUDED.status,
        address = EXCLUDED.address,
        capacity = EXCLUDED.capacity,
        source_url = EXCLUDED.source_url,
        raw_payload = EXCLUDED.raw_payload,
        last_synced_at = now(),
        location = EXCLUDED.location,
        updated_at = now()
      RETURNING (xmax = 0) AS inserted
    `);

    return rows[0]?.inserted ? 'inserted' : 'updated';
  }

  async saveStatistic(statistic: NormalizedStatistic): Promise<SaveOutcome> {
    const location = statistic.location
      ? Prisma.sql`ST_SetSRID(ST_MakePoint(${statistic.location.coordinates[0]}, ${statistic.location.coordinates[1]}), 4326)`
      : Prisma.sql`NULL::geometry`;
    const rows = await this.prisma.$queryRaw<Array<{ inserted: boolean }>>(Prisma.sql`
      INSERT INTO disaster_statistics
        (id, provider, dataset_id, dataset_name, resource_id, resource_name,
         region_code, region_name, metric, year, value, location, source_url,
         raw_payload, fetched_at, updated_at)
      VALUES
        (gen_random_uuid(), ${PROVIDER_SQL[statistic.provider]}::source_provider,
         ${statistic.datasetId}, ${statistic.datasetName}, ${statistic.resourceId},
         ${statistic.resourceName}, ${statistic.regionCode}, ${statistic.regionName},
         ${statistic.metric}, ${statistic.year}, ${statistic.value},
         ${location}, ${statistic.sourceUrl ?? null},
         ${JSON.stringify(statistic.raw)}::jsonb, now(), now())
      ON CONFLICT (provider, resource_id, region_code, metric, year) DO UPDATE SET
        dataset_id = EXCLUDED.dataset_id,
        dataset_name = EXCLUDED.dataset_name,
        resource_name = EXCLUDED.resource_name,
        region_name = EXCLUDED.region_name,
        value = EXCLUDED.value,
        location = EXCLUDED.location,
        source_url = EXCLUDED.source_url,
        raw_payload = EXCLUDED.raw_payload,
        fetched_at = now(),
        updated_at = now()
      RETURNING (xmax = 0) AS inserted
    `);

    return rows[0]?.inserted ? 'inserted' : 'updated';
  }

  async deleteOrphanedEvents(): Promise<number> {
    const rows = await this.prisma.$queryRaw<Array<{ count: bigint }>>(Prisma.sql`
      WITH deleted AS (
        DELETE FROM ingested_events e
        WHERE NOT EXISTS (
          SELECT 1 FROM event_sources s WHERE s.event_id = e.id
        )
        RETURNING 1
      )
      SELECT count(*)::bigint AS count FROM deleted
    `);

    return Number(rows[0]?.count ?? 0);
  }

  async createRun(provider: ProviderId, metadata: Record<string, unknown>): Promise<string> {
    const run = await this.prisma.ingestionRun.create({
      data: {
        provider: PROVIDER_DB[provider],
        status: 'RUNNING',
        metadata: metadata as Prisma.InputJsonValue,
      },
      select: { id: true },
    });

    return run.id;
  }

  async finishRun(
    runId: string,
    input: {
      status: RunStatus;
      counts: ProviderRunCounts;
      errorMessage?: string;
      metadata?: Record<string, unknown>;
    },
  ): Promise<void> {
    await this.prisma.ingestionRun.update({
      where: { id: runId },
      data: {
        status: RUN_STATUS_DB[input.status],
        finishedAt: new Date(),
        fetched: input.counts.fetched,
        normalized: input.counts.normalized,
        inserted: input.counts.inserted,
        updated: input.counts.updated,
        skipped: input.counts.skipped,
        failed: input.counts.failed,
        errorMessage: input.errorMessage ?? null,
        ...(input.metadata ? { metadata: input.metadata as Prisma.InputJsonValue } : {}),
      },
    });
  }

  async updateHealth(input: {
    provider: ProviderId;
    status: HealthStatus;
    latencyMs: number;
    errorMessage?: string;
  }): Promise<void> {
    const provider = PROVIDER_SQL[input.provider];
    const now = new Date();
    const isFailure = input.status === 'unhealthy' || input.status === 'degraded';
    const resetsFailures = input.status === 'healthy' || input.status === 'unconfigured';

    // Single-statement upsert so two concurrent provider runs cannot lose
    // consecutive-failure increments through a read-then-write cycle.
    await this.prisma.$executeRaw(Prisma.sql`
      INSERT INTO provider_health
        (provider, status, checked_at, last_success_at, last_failure_at, last_error,
         consecutive_failures, latency_ms, updated_at)
      VALUES
        (${provider}::source_provider,
         ${HEALTH_STATUS_SQL[input.status]}::provider_health_status,
         ${now},
         ${input.status === 'healthy' ? now : null},
         ${isFailure ? now : null},
         ${input.errorMessage ?? null},
         ${resetsFailures ? 0 : 1},
         ${input.latencyMs},
         ${now})
      ON CONFLICT (provider) DO UPDATE SET
        status = EXCLUDED.status,
        checked_at = EXCLUDED.checked_at,
        last_success_at = COALESCE(EXCLUDED.last_success_at, provider_health.last_success_at),
        last_failure_at = COALESCE(EXCLUDED.last_failure_at, provider_health.last_failure_at),
        last_error = EXCLUDED.last_error,
        consecutive_failures = CASE
          WHEN EXCLUDED.status IN ('healthy', 'unconfigured') THEN 0
          ELSE provider_health.consecutive_failures + 1
        END,
        latency_ms = EXCLUDED.latency_ms,
        updated_at = EXCLUDED.updated_at
    `);
  }

  async listHealth(): Promise<ProviderHealthView[]> {
    const rows = await this.prisma.providerHealth.findMany({
      orderBy: { provider: 'asc' },
    });

    return rows.map((row) => {
      const provider = PROVIDER_FROM_DB[row.provider];
      const status = HEALTH_STATUS_FROM_DB[row.status];

      if (!provider || !status) {
        throw new Error(`Unsupported provider health row: ${row.provider}/${row.status}`);
      }

      return {
        provider,
        status,
        checkedAt: row.checkedAt.toISOString(),
        lastSuccessAt: row.lastSuccessAt?.toISOString() ?? null,
        lastFailureAt: row.lastFailureAt?.toISOString() ?? null,
        lastError: row.lastError,
        consecutiveFailures: row.consecutiveFailures,
        latencyMs: row.latencyMs,
      };
    });
  }
}
