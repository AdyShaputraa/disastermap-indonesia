import type { PrismaClient } from '@disastermap/database/prisma';
import { type CacheStore, createHttpClientStack } from './cache.js';
import { FetchHttpClient, type HttpClient } from './http.js';
import type { ProviderRuntimes } from './registry.js';
import { IngestionRepository, type RunStatus } from './repository.js';
import type { RetryPolicy } from './retry.js';
import type { NormalizedRecord, ProviderId, ProviderLogger, ProviderRunCounts } from './types.js';

export interface IngestionPipelineOptions {
  prisma: PrismaClient;
  runtimes: ProviderRuntimes;
  logger: ProviderLogger;
  cache?: CacheStore;
  baseHttpClient?: HttpClient;
  http?: {
    timeoutMs?: number;
    userAgent?: string;
  };
  retry?: RetryPolicy;
  onCacheError?: (error: Error) => void;
}

export interface ProviderRunResult {
  provider: ProviderId;
  runId: string;
  status: RunStatus;
  counts: ProviderRunCounts;
  durationMs: number;
  error?: string;
}

const EMPTY_COUNTS: ProviderRunCounts = {
  fetched: 0,
  normalized: 0,
  inserted: 0,
  updated: 0,
  skipped: 0,
  failed: 0,
};

function totalSuccessful(counts: ProviderRunCounts): number {
  return counts.inserted + counts.updated + counts.skipped;
}

export class IngestionPipeline {
  private readonly repository: IngestionRepository;
  private readonly baseHttpClient: HttpClient;
  private readonly cache?: CacheStore;
  private readonly retry?: RetryPolicy;
  private readonly onCacheError?: (error: Error) => void;

  constructor(private readonly options: IngestionPipelineOptions) {
    this.repository = new IngestionRepository(options.prisma);
    this.baseHttpClient =
      options.baseHttpClient ??
      new FetchHttpClient({
        userAgent:
          options.http?.userAgent ??
          'DisasterMap-Indonesia/0.1 (+https://github.com/AdyShaputraa/disastermap-indonesia)',
        ...(options.http?.timeoutMs === undefined ? {} : { timeoutMs: options.http.timeoutMs }),
      });
    this.cache = options.cache;
    this.retry = options.retry;
    this.onCacheError = options.onCacheError;
  }

  async run(provider: ProviderId, options: { since?: Date } = {}): Promise<ProviderRunResult> {
    const runtime = this.options.runtimes[provider];
    const startedAt = Date.now();

    if (!runtime.adapter.isConfigured()) {
      const runId = await this.repository.createRun(provider, {
        kind: runtime.adapter.kind,
        documentationUrl: runtime.adapter.documentationUrl,
        reason: 'unconfigured',
      });
      const counts = { ...EMPTY_COUNTS };
      const error = 'Provider is not configured';

      await this.repository.finishRun(runId, {
        status: 'skipped',
        counts,
        errorMessage: error,
      });
      await this.repository.updateHealth({
        provider,
        status: 'unconfigured',
        latencyMs: 0,
        errorMessage: error,
      });
      this.options.logger.warn({ provider }, 'ingestion skipped because provider is unconfigured');

      return {
        provider,
        runId,
        status: 'skipped',
        counts,
        durationMs: Date.now() - startedAt,
        error,
      };
    }

    const runId = await this.repository.createRun(provider, {
      kind: runtime.adapter.kind,
      documentationUrl: runtime.adapter.documentationUrl,
      since: options.since?.toISOString() ?? null,
    });
    const counts = { ...EMPTY_COUNTS };

    try {
      const http = createHttpClientStack({
        base: this.baseHttpClient,
        ...(this.cache ? { cache: this.cache } : {}),
        cacheTtlSeconds: runtime.cacheTtlSeconds,
        cacheKeyPrefix: `ingest:http:${provider}`,
        ...(this.retry ? { retry: this.retry } : {}),
        rateLimit: { minIntervalMs: runtime.rateLimitMs },
        ...(this.onCacheError ? { onCacheError: this.onCacheError } : {}),
      });
      const records = await runtime.adapter.fetch({
        http,
        logger: this.options.logger,
        ...(options.since ? { since: options.since } : {}),
      });

      counts.fetched = records.length;
      counts.normalized = records.length;

      for (const record of records) {
        try {
          const outcome = await this.saveRecord(record);
          if (outcome === 'inserted') {
            counts.inserted += 1;
          } else if (outcome === 'deduplicated') {
            counts.skipped += 1;
          } else {
            counts.updated += 1;
          }
        } catch (error) {
          counts.failed += 1;
          this.options.logger.error(
            {
              err: error,
              provider,
              externalId: record.externalId,
              kind: record.kind,
            },
            'ingestion record failed',
          );
        }
      }

      if (records.some((record) => record.kind === 'event')) {
        const orphans = await this.repository.deleteOrphanedEvents();

        if (orphans > 0) {
          this.options.logger.info({ provider, orphans }, 'removed orphaned events');
        }
      }

      const status: RunStatus =
        counts.failed === 0 ? 'succeeded' : totalSuccessful(counts) > 0 ? 'partial' : 'failed';
      const errorMessage = counts.failed === 0 ? undefined : `${counts.failed} records failed`;
      const durationMs = Date.now() - startedAt;

      await this.repository.finishRun(runId, {
        status,
        counts,
        ...(errorMessage ? { errorMessage } : {}),
      });
      await this.repository.updateHealth({
        provider,
        status:
          status === 'succeeded' ? 'healthy' : status === 'partial' ? 'degraded' : 'unhealthy',
        latencyMs: durationMs,
        ...(errorMessage ? { errorMessage } : {}),
      });
      this.options.logger.info({ provider, status, counts, durationMs }, 'ingestion run finished');

      return {
        provider,
        runId,
        status,
        counts,
        durationMs,
        ...(errorMessage ? { error: errorMessage } : {}),
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const durationMs = Date.now() - startedAt;

      await this.repository.finishRun(runId, {
        status: 'failed',
        counts,
        errorMessage: message,
      });
      await this.repository.updateHealth({
        provider,
        status: 'unhealthy',
        latencyMs: durationMs,
        errorMessage: message,
      });
      this.options.logger.error({ err: error, provider, durationMs }, 'ingestion run failed');

      return {
        provider,
        runId,
        status: 'failed',
        counts,
        durationMs,
        error: message,
      };
    }
  }

  async runAll(
    providers: ProviderId[],
    options: { since?: Date } = {},
  ): Promise<ProviderRunResult[]> {
    const results: ProviderRunResult[] = [];

    for (const provider of providers) {
      results.push(await this.run(provider, options));
    }

    return results;
  }

  private async saveRecord(
    record: NormalizedRecord,
  ): Promise<'inserted' | 'updated' | 'deduplicated'> {
    if (record.kind === 'event') {
      return this.repository.saveEvent(record);
    }
    if (record.kind === 'facility') {
      return this.repository.saveFacility(record);
    }
    return this.repository.saveStatistic(record);
  }
}
