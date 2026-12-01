import { Prisma, type PrismaClient } from '@disastermap/database/prisma';
import {
  type AdministrativeLayerResponse,
  type AnalysisResponse,
  type AnalyticsResponse,
  type AnalyticsStatistics,
  DISASTER_HAZARDS,
  type DisasterHazard,
  type DisasterSeverity,
  EVENT_SEVERITIES,
  type EventCollectionResponse,
  type EventDetailResponse,
  type EventFeature,
  type EventFiltersResponse,
  type EventSourceView,
  type EventSummaryResponse,
  type FacilitiesLayerResponse,
  type PointGeometry,
  type ProviderCoverage,
  type ProviderHealthView,
  type RiskZonesLayerResponse,
  SOURCE_PROVIDERS,
  type SourceProvider,
} from '@disastermap/shared';

export interface EventFilters {
  hazards?: DisasterHazard[];
  severities?: DisasterSeverity[];
  providers?: SourceProvider[];
  from?: Date;
  to?: Date;
  bbox?: [number, number, number, number];
  q?: string;
  limit?: number;
  offset?: number;
}

export interface LayerBounds {
  bbox?: [number, number, number, number];
  limit?: number;
}

export interface AnalysisInput {
  lng: number;
  lat: number;
  radiusKm: number;
  hazards?: DisasterHazard[];
  from?: Date;
  to?: Date;
}

interface EventRow {
  id: string;
  hazard: string;
  title: string;
  description: string | null;
  severity: string;
  magnitude: number | null;
  occurredAt: Date;
  firstSeenAt: Date;
  lastSeenAt: Date;
  countryCode: string | null;
  geometry: string;
  sources: unknown;
}

interface CountRow {
  value: string;
  count: number;
}

interface FacilityLayerRow {
  id: string;
  code: string;
  name: string;
  type: string;
  status: string;
  address: string | null;
  capacity: number | null;
  source: string | null;
  sourceUrl: string | null;
  geometry: string;
}

interface RiskZoneLayerRow {
  id: string;
  code: string;
  name: string;
  hazard: string;
  severity: string;
  source: string | null;
  validFrom: Date | null;
  validTo: Date | null;
  geometry: string;
}

interface AdministrativeLayerRow {
  id: string;
  code: string;
  name: string;
  level: string;
  parentCode: string | null;
  geometry: string;
}

interface HealthRow {
  provider: string;
  status: ProviderHealthView['status'];
  checkedAt: Date | null;
  lastSuccessAt: Date | null;
  lastFailureAt: Date | null;
  lastError: string | null;
  consecutiveFailures: number;
  latencyMs: number | null;
}

function inText(values: readonly string[]): Prisma.Sql {
  return Prisma.sql`(${Prisma.join(values.map((value) => Prisma.sql`${value}`))})`;
}

function iso(value: Date | string | null | undefined): string | null {
  if (!value) {
    return null;
  }

  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function num(value: number | bigint | string | null | undefined): number {
  return Number(value ?? 0);
}

function likePattern(value: string): string {
  // Treat %, _, and the escape character as literals. Without this, a single
  // "%" would match every row and defeat the trigram index.
  return `%${value.replace(/[!%_]/g, '!$&')}%`;
}

function parseGeometry(value: string): PointGeometry {
  const geometry = JSON.parse(value) as PointGeometry;

  if (
    geometry.type !== 'Point' ||
    !Array.isArray(geometry.coordinates) ||
    geometry.coordinates.length !== 2 ||
    geometry.coordinates.some((coordinate) => typeof coordinate !== 'number')
  ) {
    throw new Error('Event geometry is not a valid point');
  }

  return geometry;
}

function parseSources(value: unknown): EventSourceView[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.map((item) => {
    const source = item as Record<string, unknown>;

    return {
      provider: String(source.provider) as SourceProvider,
      externalId: String(source.externalId),
      sourceUrl: typeof source.sourceUrl === 'string' ? source.sourceUrl : null,
      fetchedAt: String(source.fetchedAt),
      lastSeenAt: String(source.lastSeenAt),
    };
  });
}

function toEventFeature(row: EventRow): EventFeature {
  const sources = parseSources(row.sources);

  return {
    type: 'Feature',
    id: row.id,
    geometry: parseGeometry(row.geometry),
    properties: {
      id: row.id,
      title: row.title,
      description: row.description,
      hazard: row.hazard as DisasterHazard,
      severity: row.severity as DisasterSeverity,
      magnitude: row.magnitude,
      occurredAt: row.occurredAt.toISOString(),
      firstSeenAt: row.firstSeenAt.toISOString(),
      lastSeenAt: row.lastSeenAt.toISOString(),
      countryCode: row.countryCode,
      sourceCount: sources.length,
      sources,
    },
  };
}

function mergeLastSeen(...values: Array<string | null>): string | null {
  const present = values.filter((value): value is string => Boolean(value)).sort();

  return present.at(-1) ?? null;
}

export class DisasterService {
  constructor(private readonly prisma: PrismaClient) {}

  private eventWhere(filters: EventFilters): Prisma.Sql {
    const conditions: Prisma.Sql[] = [];

    if (filters.from) {
      conditions.push(Prisma.sql`e.occurred_at >= ${filters.from}`);
    }

    if (filters.to) {
      conditions.push(Prisma.sql`e.occurred_at <= ${filters.to}`);
    }

    if (filters.hazards?.length) {
      conditions.push(Prisma.sql`e.hazard::text IN ${inText(filters.hazards)}`);
    }

    if (filters.severities?.length) {
      conditions.push(Prisma.sql`e.severity::text IN ${inText(filters.severities)}`);
    }

    if (filters.providers?.length) {
      conditions.push(Prisma.sql`
        EXISTS (
          SELECT 1
          FROM event_sources provider_source
          WHERE provider_source.event_id = e.id
            AND provider_source.provider::text IN ${inText(filters.providers)}
        )
      `);
    }

    if (filters.q) {
      const pattern = likePattern(filters.q);
      conditions.push(
        Prisma.sql`(e.title ILIKE ${pattern} ESCAPE '!' OR e.description ILIKE ${pattern} ESCAPE '!')`,
      );
    }

    if (filters.bbox) {
      const [west, south, east, north] = filters.bbox;
      conditions.push(
        Prisma.sql`ST_Intersects(
          e.location,
          ST_MakeEnvelope(${west}, ${south}, ${east}, ${north}, 4326)
        )`,
      );
    }

    return conditions.length > 0
      ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}`
      : Prisma.empty;
  }

  async listEvents(filters: EventFilters): Promise<EventCollectionResponse> {
    const limit = filters.limit ?? 3000;
    const offset = filters.offset ?? 0;
    const where = this.eventWhere(filters);

    const [rows, totalRows] = await Promise.all([
      this.prisma.$queryRaw<EventRow[]>(Prisma.sql`
        SELECT
          e.id::text AS id,
          e.hazard::text AS hazard,
          e.title,
          e.description,
          e.severity::text AS severity,
          e.magnitude,
          e.occurred_at AS "occurredAt",
          e.first_seen_at AS "firstSeenAt",
          e.last_seen_at AS "lastSeenAt",
          e.country_code AS "countryCode",
          ST_AsGeoJSON(e.location) AS geometry,
          COALESCE(
            (
              SELECT json_agg(
                json_build_object(
                  'provider', s.provider::text,
                  'externalId', s.external_id,
                  'sourceUrl', s.source_url,
                  'fetchedAt', to_char(s.fetched_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                  'lastSeenAt', to_char(s.last_seen_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
                )
                ORDER BY s.fetched_at DESC
              )
              FROM event_sources s
              WHERE s.event_id = e.id
            ),
            '[]'::json
          ) AS sources
        FROM ingested_events e
        ${where}
        ORDER BY e.occurred_at DESC, e.id DESC
        LIMIT ${limit}
        OFFSET ${offset}
      `),
      this.prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`
        SELECT count(*)::int AS total
        FROM ingested_events e
        ${where}
      `),
    ]);

    const features = rows.map(toEventFeature);

    return {
      data: { type: 'FeatureCollection', features },
      meta: {
        total: num(totalRows[0]?.total),
        returned: features.length,
        limit,
        offset,
        from: iso(filters.from),
        to: iso(filters.to),
        generatedAt: new Date().toISOString(),
      },
    };
  }

  async getEvent(id: string): Promise<EventDetailResponse | null> {
    const rows = await this.prisma.$queryRaw<EventRow[]>(Prisma.sql`
      SELECT
        e.id::text AS id,
        e.hazard::text AS hazard,
        e.title,
        e.description,
        e.severity::text AS severity,
        e.magnitude,
        e.occurred_at AS "occurredAt",
        e.first_seen_at AS "firstSeenAt",
        e.last_seen_at AS "lastSeenAt",
        e.country_code AS "countryCode",
        ST_AsGeoJSON(e.location) AS geometry,
        COALESCE(
          (
            SELECT json_agg(
              json_build_object(
                'provider', s.provider::text,
                'externalId', s.external_id,
                'sourceUrl', s.source_url,
                'fetchedAt', to_char(s.fetched_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                'lastSeenAt', to_char(s.last_seen_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
              )
              ORDER BY s.fetched_at DESC
            )
            FROM event_sources s
            WHERE s.event_id = e.id
          ),
          '[]'::json
        ) AS sources
      FROM ingested_events e
      WHERE e.id = ${id}::uuid
      LIMIT 1
    `);

    const row = rows[0];

    return row ? { data: toEventFeature(row), generatedAt: new Date().toISOString() } : null;
  }

  async getFilters(range: { from?: Date; to?: Date } = {}): Promise<EventFiltersResponse> {
    const conditions: Prisma.Sql[] = [];

    if (range.from) {
      conditions.push(Prisma.sql`e.occurred_at >= ${range.from}`);
    }

    if (range.to) {
      conditions.push(Prisma.sql`e.occurred_at <= ${range.to}`);
    }

    const where =
      conditions.length > 0 ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}` : Prisma.empty;

    const [hazardRows, severityRows, providerRows, rangeRows] = await Promise.all([
      this.prisma.$queryRaw<CountRow[]>(Prisma.sql`
        SELECT e.hazard::text AS value, count(*)::int AS count
        FROM ingested_events e
        ${where}
        GROUP BY e.hazard
      `),
      this.prisma.$queryRaw<CountRow[]>(Prisma.sql`
        SELECT e.severity::text AS value, count(*)::int AS count
        FROM ingested_events e
        ${where}
        GROUP BY e.severity
      `),
      this.prisma.$queryRaw<Array<{ value: string; count: number; lastSeenAt: Date | null }>>(
        Prisma.sql`
          SELECT
            s.provider::text AS value,
            count(DISTINCT e.id)::int AS count,
            max(s.last_seen_at) AS "lastSeenAt"
          FROM event_sources s
          JOIN ingested_events e ON e.id = s.event_id
          ${where}
          GROUP BY s.provider
        `,
      ),
      this.prisma.$queryRaw<Array<{ total: number; earliest: Date | null; latest: Date | null }>>(
        Prisma.sql`
          SELECT
            count(*)::int AS total,
            min(occurred_at) AS earliest,
            max(occurred_at) AS latest
          FROM ingested_events
        `,
      ),
    ]);

    const hazardCounts = new Map(hazardRows.map((row) => [row.value, num(row.count)]));
    const severityCounts = new Map(severityRows.map((row) => [row.value, num(row.count)]));
    const providerCounts = new Map(providerRows.map((row) => [row.value, row]));
    const rangeRow = rangeRows[0];

    return {
      hazards: DISASTER_HAZARDS.map((hazard) => ({
        value: hazard,
        count: hazardCounts.get(hazard) ?? 0,
      })),
      severities: EVENT_SEVERITIES.map((severity) => ({
        value: severity,
        count: severityCounts.get(severity) ?? 0,
      })),
      providers: SOURCE_PROVIDERS.map((provider) => ({
        value: provider,
        count: num(providerCounts.get(provider)?.count),
        lastSeenAt: iso(providerCounts.get(provider)?.lastSeenAt ?? null),
      })),
      range: {
        earliest: iso(rangeRow?.earliest ?? null),
        latest: iso(rangeRow?.latest ?? null),
        total: num(rangeRow?.total),
      },
      generatedAt: new Date().toISOString(),
    };
  }

  async getSummary(filters: EventFilters = {}): Promise<EventSummaryResponse> {
    const where = this.eventWhere(filters);

    const [summaryRows, hazardRows, severityRows, providerRows, dailyRows] = await Promise.all([
      this.prisma.$queryRaw<Array<{ total: number; earliest: Date | null; latest: Date | null }>>(
        Prisma.sql`
          SELECT
            count(*)::int AS total,
            min(e.occurred_at) AS earliest,
            max(e.occurred_at) AS latest
          FROM ingested_events e
          ${where}
        `,
      ),
      this.prisma.$queryRaw<CountRow[]>(Prisma.sql`
        SELECT e.hazard::text AS value, count(*)::int AS count
        FROM ingested_events e
        ${where}
        GROUP BY e.hazard
      `),
      this.prisma.$queryRaw<CountRow[]>(Prisma.sql`
        SELECT e.severity::text AS value, count(*)::int AS count
        FROM ingested_events e
        ${where}
        GROUP BY e.severity
      `),
      this.prisma.$queryRaw<CountRow[]>(Prisma.sql`
        SELECT s.provider::text AS value, count(DISTINCT e.id)::int AS count
        FROM ingested_events e
        JOIN event_sources s ON s.event_id = e.id
        ${where}
        GROUP BY s.provider
      `),
      this.prisma.$queryRaw<Array<{ date: string; count: number }>>(Prisma.sql`
        SELECT
          to_char(date_trunc('day', e.occurred_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS date,
          count(*)::int AS count
        FROM ingested_events e
        ${where}
        GROUP BY 1
        ORDER BY 1 ASC
      `),
    ]);

    const summary = summaryRows[0];
    const hazardCounts = new Map(hazardRows.map((row) => [row.value, num(row.count)]));
    const severityCounts = new Map(severityRows.map((row) => [row.value, num(row.count)]));
    const providerCounts = new Map(providerRows.map((row) => [row.value, num(row.count)]));

    return {
      total: num(summary?.total),
      hazards: DISASTER_HAZARDS.map((hazard) => ({
        value: hazard,
        count: hazardCounts.get(hazard) ?? 0,
      })),
      severities: EVENT_SEVERITIES.map((severity) => ({
        value: severity,
        count: severityCounts.get(severity) ?? 0,
      })),
      providers: SOURCE_PROVIDERS.map((provider) => ({
        value: provider,
        count: providerCounts.get(provider) ?? 0,
      })),
      daily: dailyRows.map((row) => ({ date: row.date, count: num(row.count) })),
      earliest: iso(summary?.earliest ?? null),
      latest: iso(summary?.latest ?? null),
      filtered: {
        from: iso(filters.from),
        to: iso(filters.to),
      },
      generatedAt: new Date().toISOString(),
    };
  }

  private async getStatistics(): Promise<AnalyticsStatistics> {
    const [years, latestYearRows, sourceRows] = await Promise.all([
      this.prisma.$queryRaw<Array<{ year: number; total: number; regions: number }>>(Prisma.sql`
        SELECT
          year,
          count(DISTINCT region_code)::int AS regions,
          sum(value)::float8 AS total
        FROM disaster_statistics
        WHERE metric = 'disaster_count'
        GROUP BY year
        ORDER BY year ASC
      `),
      this.prisma.$queryRaw<Array<{ year: number | null }>>(Prisma.sql`
        SELECT max(year)::int AS year
        FROM disaster_statistics
        WHERE metric = 'disaster_count'
      `),
      this.prisma.$queryRaw<
        Array<{
          provider: string;
          datasetName: string;
          resourceName: string;
          sourceUrl: string | null;
          fetchedAt: Date | null;
          rows: number;
        }>
      >(Prisma.sql`
        SELECT
          provider::text AS provider,
          dataset_name AS "datasetName",
          resource_name AS "resourceName",
          source_url AS "sourceUrl",
          max(fetched_at) AS "fetchedAt",
          count(*)::int AS rows
        FROM disaster_statistics
        WHERE metric = 'disaster_count'
        GROUP BY provider, dataset_name, resource_name, source_url
        ORDER BY rows DESC
        LIMIT 1
      `),
    ]);

    const latestYear = latestYearRows[0]?.year ?? null;
    const topProvinces = latestYear
      ? await this.prisma.$queryRaw<
          Array<{ regionCode: string; regionName: string; value: number; year: number }>
        >(Prisma.sql`
          SELECT
            region_code AS "regionCode",
            region_name AS "regionName",
            value::float8 AS value,
            year
          FROM disaster_statistics
          WHERE metric = 'disaster_count'
            AND year = ${latestYear}
          ORDER BY value DESC, region_name ASC
          LIMIT 8
        `)
      : [];

    const source = sourceRows[0];

    return {
      metric: 'disaster_count',
      years: years.map((row) => ({
        year: row.year,
        total: Number(row.total),
        regions: num(row.regions),
      })),
      latestYear,
      topProvinces: topProvinces.map((row) => ({
        regionCode: row.regionCode,
        regionName: row.regionName,
        value: Number(row.value),
        year: row.year,
      })),
      source: source
        ? {
            provider: source.provider as SourceProvider,
            datasetName: source.datasetName,
            resourceName: source.resourceName,
            sourceUrl: source.sourceUrl,
            fetchedAt: iso(source.fetchedAt) ?? '',
            rows: num(source.rows),
          }
        : null,
    };
  }

  private async getProviderCoverage(): Promise<ProviderCoverage[]> {
    const [healthRows, eventRows, statisticRows, facilityRows] = await Promise.all([
      this.prisma.$queryRaw<HealthRow[]>(Prisma.sql`
        SELECT
          provider::text AS provider,
          status::text AS status,
          checked_at AS "checkedAt",
          last_success_at AS "lastSuccessAt",
          last_failure_at AS "lastFailureAt",
          last_error AS "lastError",
          consecutive_failures AS "consecutiveFailures",
          latency_ms AS "latencyMs"
        FROM provider_health
      `),
      this.prisma.$queryRaw<Array<{ provider: string; count: number; lastSeenAt: Date | null }>>(
        Prisma.sql`
          SELECT
            provider::text AS provider,
            count(DISTINCT event_id)::int AS count,
            max(last_seen_at) AS "lastSeenAt"
          FROM event_sources
          GROUP BY provider
        `,
      ),
      this.prisma.$queryRaw<Array<{ provider: string; count: number; lastSeenAt: Date | null }>>(
        Prisma.sql`
          SELECT
            provider::text AS provider,
            count(*)::int AS count,
            max(fetched_at) AS "lastSeenAt"
          FROM disaster_statistics
          GROUP BY provider
        `,
      ),
      this.prisma.$queryRaw<Array<{ provider: string; count: number; lastSeenAt: Date | null }>>(
        Prisma.sql`
          SELECT
            source::text AS provider,
            count(*)::int AS count,
            max(last_synced_at) AS "lastSeenAt"
          FROM facilities
          WHERE source IS NOT NULL
          GROUP BY source
        `,
      ),
    ]);

    const health = new Map(healthRows.map((row) => [row.provider, row]));
    const events = new Map(eventRows.map((row) => [row.provider, row]));
    const statistics = new Map(statisticRows.map((row) => [row.provider, row]));
    const facilities = new Map(facilityRows.map((row) => [row.provider, row]));

    return SOURCE_PROVIDERS.map((provider) => {
      const healthRow = health.get(provider);
      const eventRow = events.get(provider);
      const statisticRow = statistics.get(provider);
      const facilityRow = facilities.get(provider);

      return {
        provider,
        events: num(eventRow?.count),
        statistics: num(statisticRow?.count),
        facilities: num(facilityRow?.count),
        lastSeenAt: mergeLastSeen(
          iso(eventRow?.lastSeenAt ?? null),
          iso(statisticRow?.lastSeenAt ?? null),
          iso(facilityRow?.lastSeenAt ?? null),
        ),
        health: healthRow
          ? {
              provider,
              status: healthRow.status,
              checkedAt: iso(healthRow.checkedAt),
              lastSuccessAt: iso(healthRow.lastSuccessAt),
              lastFailureAt: iso(healthRow.lastFailureAt),
              lastError: healthRow.lastError,
              consecutiveFailures: healthRow.consecutiveFailures,
              latencyMs: healthRow.latencyMs,
            }
          : null,
      };
    });
  }

  async getAnalytics(filters: EventFilters = {}): Promise<AnalyticsResponse> {
    const [events, statistics, providers] = await Promise.all([
      this.getSummary(filters),
      this.getStatistics(),
      this.getProviderCoverage(),
    ]);

    return {
      events,
      statistics,
      providers,
      generatedAt: new Date().toISOString(),
    };
  }

  async getFacilitiesLayer(
    input: LayerBounds & { types?: string[] } = {},
  ): Promise<FacilitiesLayerResponse> {
    const conditions: Prisma.Sql[] = [Prisma.sql`f.status = 'active'`];

    if (input.bbox) {
      const [west, south, east, north] = input.bbox;
      conditions.push(
        Prisma.sql`ST_Intersects(
          f.location,
          ST_MakeEnvelope(${west}, ${south}, ${east}, ${north}, 4326)::geography
        )`,
      );
    }

    if (input.types?.length) {
      conditions.push(Prisma.sql`f.type::text IN ${inText(input.types)}`);
    }

    const where = Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}`;
    const limit = input.limit ?? 2500;

    const [rows, totalRows] = await Promise.all([
      this.prisma.$queryRaw<FacilityLayerRow[]>(Prisma.sql`
        SELECT
          f.id::text AS id,
          f.code,
          f.name,
          f.type::text AS type,
          f.status::text AS status,
          f.address,
          f.capacity,
          f.source::text AS source,
          f.source_url AS "sourceUrl",
          ST_AsGeoJSON(f.location::geometry) AS geometry
        FROM facilities f
        ${where}
        ORDER BY f.name ASC
        LIMIT ${limit}
      `),
      this.prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`
        SELECT count(*)::int AS total
        FROM facilities f
        ${where}
      `),
    ]);

    return {
      data: {
        type: 'FeatureCollection',
        features: rows.map((row) => ({
          type: 'Feature',
          id: row.id,
          geometry: parseGeometry(row.geometry),
          properties: {
            code: row.code,
            name: row.name,
            type: row.type,
            status: row.status,
            address: row.address,
            capacity: row.capacity,
            source: row.source as SourceProvider | null,
            sourceUrl: row.sourceUrl,
          },
        })),
      },
      meta: {
        total: num(totalRows[0]?.total),
        returned: rows.length,
        generatedAt: new Date().toISOString(),
      },
    };
  }

  async getRiskZonesLayer(
    input: LayerBounds & { hazard?: string; severity?: string } = {},
  ): Promise<RiskZonesLayerResponse> {
    const conditions: Prisma.Sql[] = [];

    if (input.bbox) {
      const [west, south, east, north] = input.bbox;
      conditions.push(
        Prisma.sql`ST_Intersects(
          r.boundary,
          ST_MakeEnvelope(${west}, ${south}, ${east}, ${north}, 4326)
        )`,
      );
    }

    if (input.hazard) {
      conditions.push(Prisma.sql`r.hazard::text = ${input.hazard}`);
    }

    if (input.severity) {
      conditions.push(Prisma.sql`r.severity::text = ${input.severity}`);
    }

    const where =
      conditions.length > 0 ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}` : Prisma.empty;
    const limit = input.limit ?? 1000;

    const [rows, totalRows] = await Promise.all([
      this.prisma.$queryRaw<RiskZoneLayerRow[]>(Prisma.sql`
        SELECT
          r.id::text AS id,
          r.code,
          r.name,
          r.hazard::text AS hazard,
          r.severity::text AS severity,
          r.source,
          r.valid_from AS "validFrom",
          r.valid_to AS "validTo",
          ST_AsGeoJSON(r.boundary) AS geometry
        FROM risk_zones r
        ${where}
        ORDER BY r.severity DESC, r.name ASC
        LIMIT ${limit}
      `),
      this.prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`
        SELECT count(*)::int AS total
        FROM risk_zones r
        ${where}
      `),
    ]);

    return {
      data: {
        type: 'FeatureCollection',
        features: rows.map((row) => ({
          type: 'Feature',
          id: row.id,
          geometry: JSON.parse(row.geometry) as {
            type: 'MultiPolygon';
            coordinates: number[][][][];
          },
          properties: {
            code: row.code,
            name: row.name,
            hazard: row.hazard,
            severity: row.severity,
            source: row.source,
            validFrom: iso(row.validFrom),
            validTo: iso(row.validTo),
          },
        })),
      },
      meta: {
        total: num(totalRows[0]?.total),
        returned: rows.length,
        generatedAt: new Date().toISOString(),
      },
    };
  }

  async getAdministrativeLayer(
    input: LayerBounds & { level?: string } = {},
  ): Promise<AdministrativeLayerResponse> {
    const conditions: Prisma.Sql[] = [];

    if (input.bbox) {
      const [west, south, east, north] = input.bbox;
      conditions.push(
        Prisma.sql`ST_Intersects(
          a.boundary,
          ST_MakeEnvelope(${west}, ${south}, ${east}, ${north}, 4326)
        )`,
      );
    }

    if (input.level) {
      conditions.push(Prisma.sql`a.level::text = ${input.level}`);
    }

    const where =
      conditions.length > 0 ? Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}` : Prisma.empty;
    const limit = input.limit ?? 500;

    const [rows, totalRows] = await Promise.all([
      this.prisma.$queryRaw<AdministrativeLayerRow[]>(Prisma.sql`
        SELECT
          a.id::text AS id,
          a.code,
          a.name,
          a.level::text AS level,
          a.parent_code AS "parentCode",
          ST_AsGeoJSON(a.boundary) AS geometry
        FROM administrative_areas a
        ${where}
        ORDER BY a.level DESC, a.name ASC
        LIMIT ${limit}
      `),
      this.prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`
        SELECT count(*)::int AS total
        FROM administrative_areas a
        ${where}
      `),
    ]);

    return {
      data: {
        type: 'FeatureCollection',
        features: rows.map((row) => ({
          type: 'Feature',
          id: row.id,
          geometry: JSON.parse(row.geometry) as {
            type: 'MultiPolygon';
            coordinates: number[][][][];
          },
          properties: {
            code: row.code,
            name: row.name,
            level: row.level,
            parentCode: row.parentCode,
          },
        })),
      },
      meta: {
        total: num(totalRows[0]?.total),
        returned: rows.length,
        generatedAt: new Date().toISOString(),
      },
    };
  }

  async analyzeRadius(input: AnalysisInput): Promise<AnalysisResponse> {
    const point = Prisma.sql`ST_SetSRID(ST_MakePoint(${input.lng}, ${input.lat}), 4326)::geography`;
    const radiusMeters = input.radiusKm * 1000;
    const conditions: Prisma.Sql[] = [
      Prisma.sql`ST_DWithin(e.location::geography, ${point}, ${radiusMeters})`,
    ];

    if (input.from) {
      conditions.push(Prisma.sql`e.occurred_at >= ${input.from}`);
    }

    if (input.to) {
      conditions.push(Prisma.sql`e.occurred_at <= ${input.to}`);
    }

    if (input.hazards?.length) {
      conditions.push(Prisma.sql`e.hazard::text IN ${inText(input.hazards)}`);
    }

    const eventWhere = Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}`;

    const [
      eventSummaryRows,
      hazardRows,
      severityRows,
      nearestRows,
      facilityTotalRows,
      facilityRows,
      riskTotalRows,
      riskRows,
      areaRows,
    ] = await Promise.all([
      this.prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`
        SELECT count(*)::int AS total
        FROM ingested_events e
        ${eventWhere}
      `),
      this.prisma.$queryRaw<CountRow[]>(Prisma.sql`
        SELECT e.hazard::text AS value, count(*)::int AS count
        FROM ingested_events e
        ${eventWhere}
        GROUP BY e.hazard
      `),
      this.prisma.$queryRaw<CountRow[]>(Prisma.sql`
        SELECT e.severity::text AS value, count(*)::int AS count
        FROM ingested_events e
        ${eventWhere}
        GROUP BY e.severity
      `),
      this.prisma.$queryRaw<
        Array<{
          id: string;
          title: string;
          hazard: string;
          severity: string;
          magnitude: number | null;
          occurredAt: Date;
          distanceKm: number;
          geometry: string;
        }>
      >(Prisma.sql`
        SELECT
          e.id::text AS id,
          e.title,
          e.hazard::text AS hazard,
          e.severity::text AS severity,
          e.magnitude,
          e.occurred_at AS "occurredAt",
          (ST_Distance(e.location::geography, ${point}) / 1000.0)::float8 AS "distanceKm",
          ST_AsGeoJSON(e.location) AS geometry
        FROM ingested_events e
        ${eventWhere}
        ORDER BY "distanceKm" ASC
        LIMIT 12
      `),
      this.prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`
        SELECT count(*)::int AS total
        FROM facilities f
        WHERE f.status = 'active'
          AND ST_DWithin(f.location, ${point}, ${radiusMeters})
      `),
      this.prisma.$queryRaw<
        Array<{
          id: string;
          name: string;
          type: string;
          address: string | null;
          capacity: number | null;
          distanceKm: number;
          geometry: string;
        }>
      >(Prisma.sql`
        SELECT
          f.id::text AS id,
          f.name,
          f.type::text AS type,
          f.address,
          f.capacity,
          (ST_Distance(f.location, ${point}) / 1000.0)::float8 AS "distanceKm",
          ST_AsGeoJSON(f.location::geometry) AS geometry
        FROM facilities f
        WHERE f.status = 'active'
          AND ST_DWithin(f.location, ${point}, ${radiusMeters})
        ORDER BY f.location <-> ${point}
        LIMIT 10
      `),
      this.prisma.$queryRaw<Array<{ total: number }>>(Prisma.sql`
        SELECT count(*)::int AS total
        FROM risk_zones r
        WHERE ST_DWithin(r.boundary::geography, ${point}, ${radiusMeters})
      `),
      this.prisma.$queryRaw<
        Array<{ id: string; name: string; hazard: string; severity: string; source: string | null }>
      >(Prisma.sql`
        SELECT
          r.id::text AS id,
          r.name,
          r.hazard::text AS hazard,
          r.severity::text AS severity,
          r.source
        FROM risk_zones r
        WHERE ST_DWithin(r.boundary::geography, ${point}, ${radiusMeters})
        ORDER BY r.severity DESC, r.name ASC
        LIMIT 5
      `),
      this.prisma.$queryRaw<Array<{ id: string; name: string; level: string }>>(Prisma.sql`
        SELECT
          a.id::text AS id,
          a.name,
          a.level::text AS level
        FROM administrative_areas a
        WHERE ST_DWithin(a.boundary::geography, ${point}, ${radiusMeters})
        ORDER BY a.level DESC, a.name ASC
        LIMIT 5
      `),
    ]);

    const hazardCounts = new Map(hazardRows.map((row) => [row.value, num(row.count)]));
    const severityCounts = new Map(severityRows.map((row) => [row.value, num(row.count)]));

    return {
      center: [input.lng, input.lat],
      radiusKm: input.radiusKm,
      events: {
        total: num(eventSummaryRows[0]?.total),
        hazards: DISASTER_HAZARDS.map((hazard) => ({
          value: hazard,
          count: hazardCounts.get(hazard) ?? 0,
        })).filter((row) => row.count > 0),
        severities: EVENT_SEVERITIES.map((severity) => ({
          value: severity,
          count: severityCounts.get(severity) ?? 0,
        })).filter((row) => row.count > 0),
        nearest: nearestRows.map((row) => ({
          id: row.id,
          title: row.title,
          hazard: row.hazard as DisasterHazard,
          severity: row.severity as DisasterSeverity,
          magnitude: row.magnitude,
          occurredAt: row.occurredAt.toISOString(),
          distanceKm: Math.round(Number(row.distanceKm) * 10) / 10,
          geometry: parseGeometry(row.geometry),
        })),
      },
      facilities: {
        total: num(facilityTotalRows[0]?.total),
        items: facilityRows.map((row) => ({
          id: row.id,
          name: row.name,
          type: row.type,
          address: row.address,
          capacity: row.capacity,
          distanceKm: Math.round(Number(row.distanceKm) * 10) / 10,
          geometry: parseGeometry(row.geometry),
        })),
      },
      riskZones: {
        total: num(riskTotalRows[0]?.total),
        items: riskRows.map((row) => ({
          id: row.id,
          name: row.name,
          hazard: row.hazard,
          severity: row.severity,
          source: row.source,
        })),
      },
      administrativeAreas: areaRows.map((row) => ({
        id: row.id,
        name: row.name,
        level: row.level,
      })),
      generatedAt: new Date().toISOString(),
    };
  }
}
