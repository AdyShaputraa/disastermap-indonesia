# Provider ingestion and normalization

The ingestion package turns external disaster feeds into idempotent, normalized
records. Provider endpoints and response fields were verified against official
documentation before implementation. See [Provider verification](providers.md)
for the source URLs, limits, and response contracts.

## Provider classes

| Provider      | Class     | Output                            |
| ------------- | --------- | --------------------------------- |
| BMKG          | Event     | Earthquake events                 |
| BNPB CKAN     | Statistic | Province-year disaster counts     |
| NASA FIRMS    | Event     | Wildfire detections               |
| USGS          | Event     | Earthquake events                 |
| GDACS         | Event     | Multi-hazard alerts               |
| OpenStreetMap | Facility  | Hospitals, clinics, fire stations |

BNPB CKAN does not publish an event-level feed. The adapter ingests the
documented `disaster_count` statistics instead of inventing event records.

## Pipeline

Each provider run follows the same stages:

1. Resolve the provider runtime and check whether it is configured.
2. Create an `ingestion_runs` row with status `running`.
3. Build an HTTP client stack: Redis cache, retry policy, rate limiter, fetch.
4. Fetch the provider response and validate it with Zod.
5. Normalize provider records into events, statistics, or facilities.
6. Persist records with idempotent SQL upserts.
7. Remove orphaned events when a source moves to a different canonical event.
8. Finish the run with counts, then update `provider_health`.
9. Emit structured logs through pino.

If an adapter is not configured, the pipeline records a `skipped` run, sets
health to `unconfigured`, and makes no external request. This is used by NASA
FIRMS without `FIRMS_MAP_KEY` and by OpenStreetMap while `OSM_ENABLED=false`.

## HTTP resilience

The stack is composed in this order:

```text
Redis cache -> retry/backoff -> rate limiter -> fetch
```

- A cache hit skips retries and rate limiting.
- Only successful 2xx responses are cached.
- Cache keys include the HTTP method, URL, request body, and provider prefix.
- Retries use exponential backoff with jitter.
- HTTP 408, 425, 429, 500, 502, 503, and 504 are retryable.
- `Retry-After` is honoured in seconds or as an HTTP date.
- Network errors are retried up to the configured attempt count.
- The rate limiter is per provider and applies before every attempt.
- Provider requests use `INGEST_USER_AGENT` as a descriptive User-Agent.
- `INGEST_HTTP_TIMEOUT_MS` is applied to every request, including retries.
- A cache or Redis outage is logged and degraded to a direct fetch; it does not
  abort the run.
- Provider health is updated with a single atomic upsert, so concurrent runs do
  not lose consecutive-failure counts.

Defaults:

| Setting         | Default    | Environment variable        |
| --------------- | ---------- | --------------------------- |
| Attempts        | 3          | `INGEST_HTTP_RETRIES`       |
| Base delay      | 500 ms     | `INGEST_HTTP_RETRY_BASE_MS` |
| Maximum delay   | 10 s       | code default                |
| Jitter          | 20 percent | code default                |
| Request timeout | 30 s       | `INGEST_HTTP_TIMEOUT_MS`    |
| Cache enabled   | true       | `INGEST_CACHE_ENABLED`      |
| Cache TTL       | 300 s      | `INGEST_CACHE_TTL_SECONDS`  |

In production, run ingestion from a scheduler with overlap protection. The
pipeline processes providers sequentially and upserts are idempotent, but two
concurrent runs duplicate provider traffic and health updates. A simple lock is a
`flock` around the CLI or a scheduler that allows only one active job.

## Idempotency and deduplication

### Idempotent ingestion

`event_sources` has a unique constraint on `(provider, external_id)`.
Re-running a provider updates the same source row instead of creating another
one. Facilities are unique by `(source, source_id)`. Statistics are unique by
`(provider, resource_id, region_code, metric, year)`.

A second run of the same BMKG batch reports `updated` rather than `inserted`,
and the event and source counts remain unchanged.

### Event deduplication

Each event receives a SHA-256 dedup key built from:

- hazard type;
- a hazard-specific time bucket;
- a hazard-specific spatial cell;
- a magnitude bucket for earthquakes.

| Hazard                                       | Time bucket | Spatial cell | Magnitude aware      |
| -------------------------------------------- | ----------- | ------------ | -------------------- |
| Earthquake                                   | 1 hour      | 0.02 degrees | yes, whole magnitude |
| Wildfire                                     | 6 hours     | 0.02 degrees | no                   |
| Flood, tsunami, landslide, volcanic eruption | 24 hours    | 0.1 degrees  | no                   |
| Drought                                      | 7 days      | 0.25 degrees | no                   |
| Cyclone                                      | 6 hours     | 0.5 degrees  | no                   |
| Other                                        | 24 hours    | 0.1 degrees  | no                   |

`ingested_events.dedup_key` is unique. When two providers describe the same
event, both `event_sources` rows point at one canonical event. The second source
is counted as `skipped`, meaning deduplicated, rather than inserted as a new
event.

This is a heuristic. It merges events in the same hazard, time, and spatial
bucket. It is intentionally documented rather than hidden.

## Storage

| Table                 | Purpose                                                      |
| --------------------- | ------------------------------------------------------------ |
| `ingested_events`     | Canonical normalized events with GeoJSON-compatible geometry |
| `event_sources`       | Provider record, raw payload, and source URL                 |
| `ingestion_runs`      | Run status, counts, error, metadata, timestamps              |
| `provider_health`     | Latest status, latency, failures, last success/error         |
| `disaster_statistics` | BNPB CKAN province-year counts                               |
| `facilities`          | OSM facility upserts plus source metadata                    |

`ingested_events.location` has a GiST index. `disaster_statistics.location` also
has a GiST index when a region centroid is available.

## Provider behavior

### BMKG

- Two GET requests: latest earthquake and the recent M5.0+ list.
- Cache TTL: 60 seconds.
- Minimum request interval: 1 second.
- Parses `DateTime`, `Coordinates`, `Magnitude`, and `Kedalaman` from the
  documented string fields.
- Merges duplicate latest/recent bullets before persistence.

### BNPB CKAN

- `package_show` for dataset and resource metadata.
- Paginated `datastore_search` for the configured resource.
- Default resource: province disaster counts for 2010-2024.
- Cache TTL: at least 1 hour.
- One statistic per region and year.

### NASA FIRMS

- Requires `FIRMS_MAP_KEY`.
- Default source: `VIIRS_NOAA20_NRT`.
- Default bounding box: `95,-11,141,6`.
- Parses the documented CSV columns.
- Requests a one-day window. The adapter supports up to five days per request,
  but the default keeps payload size and duplicate volume bounded.
- Cache TTL: 300 seconds.
- Without a key, the provider is reported as unconfigured and no request is
  made.

### USGS

- FDSN GeoJSON query for the Indonesia bounding box.
- Default minimum magnitude: 4.5, configurable with `USGS_MIN_MAGNITUDE`.
- Lookback window: `INGEST_LOOKBACK_DAYS` (default 30 days).
- Ignores non-earthquake event types.
- Cache TTL: 300 seconds.

### GDACS

- Searches `EQ,TC,FL,VO,DR,WF` and filters to `iso3=IDN`.
- Uses the first 100 results, which is the API maximum per page.
- Maps event types to normalized hazards.
- Cache TTL: 300 seconds.

### OpenStreetMap

- Disabled by default.
- One Overpass query for hospitals, clinics, and fire stations.
- Minimum request interval: 60 seconds.
- Cache TTL: 24 hours.
- Requires a unique User-Agent, caching, and low request volume under the
  public instance policy.
- Each facility links back to its OSM element and is governed by ODbL
  attribution.

## Running ingestion

```bash
pnpm ingest:run              # all providers, unconfigured providers skipped
pnpm ingest:run bmkg         # one provider
pnpm ingest:run usgs
pnpm ingest:health           # print persisted provider health
```

The CLI reads the workspace root `.env`, creates the pg pool, Prisma Client,
Redis client, and provider runtimes, runs providers sequentially, prints a JSON
summary, and exits with code 1 if any provider run failed.

The worker exposes persisted health at:

- `http://localhost:3002/providers` directly;
- `http://localhost:8080/providers` through Nginx.

Example:

```json
{
  "providers": [
    {
      "provider": "bmkg",
      "status": "healthy",
      "checkedAt": "2026-11-30T16:07:20.348Z",
      "lastSuccessAt": "2026-11-30T16:07:20.348Z",
      "lastFailureAt": null,
      "lastError": null,
      "consecutiveFailures": 0,
      "latencyMs": 370
    }
  ]
}
```

## Configuration

See `.env.example` for the full set. Important variables:

| Variable                    | Purpose                        |
| --------------------------- | ------------------------------ |
| `FIRMS_MAP_KEY`             | Required to enable NASA FIRMS  |
| `FIRMS_SOURCE`              | FIRMS source product           |
| `FIRMS_BBOX`                | FIRMS bounding box             |
| `BNPB_CKAN_PACKAGE_ID`      | BNPB dataset                   |
| `BNPB_CKAN_RESOURCE_ID`     | BNPB datastore resource        |
| `OSM_ENABLED`               | Enables the Overpass adapter   |
| `OSM_BBOX`                  | Overpass bounding box          |
| `INGEST_CACHE_ENABLED`      | Enables Redis response caching |
| `INGEST_CACHE_TTL_SECONDS`  | Default cache TTL              |
| `INGEST_LOOKBACK_DAYS`      | Event provider lookback window |
| `INGEST_HTTP_RETRIES`       | Retry attempt count            |
| `INGEST_HTTP_RETRY_BASE_MS` | Backoff base delay             |
| `INGEST_HTTP_TIMEOUT_MS`    | Request timeout                |
| `USGS_MIN_MAGNITUDE`        | USGS minimum magnitude         |

## Tests

Unit tests cover each adapter against synthetic fixtures with documented field
names, plus retry, backoff, rate limiting, Redis cache behavior, normalization,
config validation, and dedup keys.

Integration tests use:

- a real PostGIS test database;
- a real Redis database index, `15`;
- a fake HTTP transport.

They verify idempotent inserts, Redis cache hits, cross-provider event
deduplication, facility and statistic upserts, ingestion run logs, provider
health updates, failure handling, and unconfigured providers. External
providers are never called from CI.

A manual live verification on 2026-11-30 produced:

- BMKG: 16 events on first run, 16 updated on the second run;
- BNPB CKAN: 570 statistics on first run, 570 updated on the second run;
- GDACS: 6 Indonesia events on first run, 6 updated on the second run;
- USGS: 115 events in a 30-day window at minimum magnitude 4.0 on the local
  verification run;
- NASA FIRMS and OpenStreetMap: skipped as unconfigured.

## Not implemented

- A scheduler or queue for periodic ingestion. Use an external scheduler or a
  future worker job. The CLI is the current runner.
- HTTP endpoints to trigger ingestion.
- Backfill jobs or historical pagination beyond the documented windows.
- A UI for provider health.
- Authentication on the provider health endpoint.
