# Production readiness review

Date: 2026-12-01. Scope: the API, worker, web app, provider ingestion, PostgreSQL/PostGIS
schema, Redis usage, Docker images, Compose topology, Nginx gateway, tests, and
operational documentation.

Method: source review, adversarial query analysis, `EXPLAIN (ANALYZE, BUFFERS)` on a
synthetic dataset, unit and integration tests against PostGIS and Redis, a Compose
stack smoke test, and an OWASP Top 10:2025 pass. Every claim below is tied to a file,
a test, or a measured query plan.

## Result

The stack is production-ready for a **single-region, read-only public deployment**
behind a TLS-terminating load balancer, with three conditions:

1. Use `compose.prod.yaml` so PostgreSQL, Redis, the API, and the worker are not
   published on the host.
2. Run the backup and restore drill in
   [Backup and recovery](backup-recovery.md) before launch and on a schedule.
3. Accept the documented residual risks: no application authentication (the API is
   read-only by design), no metrics/tracing pipeline, no scheduled ingestion, and no
   built-in TLS.

All critical findings in this review are fixed and covered by tests. Items that are
operational rather than code defects remain in the residual-risk table.

## Findings

| ID  | Area                 | Severity | Finding                                                                                                       | Resolution                                                                                                                                             | Evidence                                                                                                   |
| --- | -------------------- | -------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| C1  | Spatial performance  | Critical | Radius analysis cast indexed columns with `::geography`, so PostgreSQL could not use the geometry GiST index. | Added expression GiST indexes on `location::geography` and `boundary::geography`, plus plan regression tests.                                          | `20261201100000_query_performance_indexes`, `disaster.integration.test.ts`, measured 12 ms at 100k events. |
| C2  | Search performance   | Critical | `ILIKE '%term%'` had no supporting index and degraded to a sequential scan.                                   | Enabled `pg_trgm` and added GIN trigram indexes for event title and description; `%` and `_` are escaped so a single wildcard cannot bypass the index. | `20261201100000_query_performance_indexes`, measured 4.3 ms at 100k events.                                |
| C3  | API abuse            | Critical | No request budget. A client could repeatedly request 5000 features, wide radius analysis, or analytics.       | Per-client fixed-window limiter in the API and an Nginx edge limit; health probes are exempt.                                                          | `middleware/rate-limit.ts`, `rate-limit.test.ts`, `nginx.conf`.                                            |
| C4  | Database safety      | Critical | Queries had no server-side deadline and could pin pool connections indefinitely.                              | `DATABASE_STATEMENT_TIMEOUT_MS` is applied to every pool, with a client-side query timeout.                                                            | `postgres.ts`, `schemas.ts`, `pool` wiring in API/worker/CLI.                                              |
| C5  | Recovery             | Critical | No backup or restore procedure existed.                                                                       | Added backup, restore, and verification scripts plus a tested runbook.                                                                                 | `infra/backup/`, `docs/backup-recovery.md`.                                                                |
| C6  | Deployment           | Critical | The default Compose file publishes PostgreSQL, Redis, API, and worker ports, which bypasses the gateway.      | Added `compose.prod.yaml` that removes internal host ports and keeps only Nginx public.                                                                | `compose.prod.yaml`, `docker compose config` validation.                                                   |
| C7  | Provider reliability | Critical | `INGEST_HTTP_TIMEOUT_MS` and `INGEST_USER_AGENT` were validated but ignored by the pipeline HTTP client.      | Pipeline accepts explicit HTTP options and the CLI passes both values.                                                                                 | `pipeline.ts`, `cli.ts`, `http.test.ts`.                                                                   |
| C8  | Memory               | High     | Redis cache had no memory ceiling and containers had no memory/CPU/PID limits.                                | Redis `maxmemory` plus LRU policy; Compose memory, CPU, PID, and tmpfs limits; Node heap caps.                                                         | `compose.yaml`.                                                                                            |
| H1  | API performance      | High     | Large GeoJSON responses were uncompressed at the origin and repeated requests hit PostgreSQL.                 | Nginx gzip and a 15 s micro-cache for API GETs; API sends `Cache-Control` and ETag.                                                                    | `nginx.conf`, `conf.d/default.conf`, route cache headers.                                                  |
| H2  | Error handling       | High     | Malformed JSON and oversized bodies could surface parser internals; error responses were cacheable.           | Structured `invalid_json` and `payload_too_large` codes, safe messages, `Cache-Control: no-store`.                                                     | `middleware/errors.ts`, `app.test.ts`.                                                                     |
| H3  | Security headers     | High     | The gateway set a partial header set and the web app had no CSP.                                              | Added HSTS, Permissions-Policy, COOP, a production CSP with known tile hosts, and repeated headers at the edge.                                        | `next.config.ts`, `nginx` files, E2E header checks.                                                        |
| H4  | Spatial layer        | High     | Facility bbox filtering cast `geography` to `geometry`, which prevented index use.                            | Filter directly on `geography` with an envelope cast.                                                                                                  | `disaster-service.ts`, measured 0.17 ms at 20k facilities.                                                 |
| H5  | Logging              | Medium   | Request IDs existed but provider health writes could lose concurrent failure counts.                          | Health updates are now a single atomic upsert.                                                                                                         | `repository.ts`, two-run failure integration test.                                                         |
| M1  | Rate limit scope     | Medium   | The API limiter is per replica; the effective budget scales with replica count.                               | Nginx applies the edge-wide limit; this is documented and configurable.                                                                                | `docs/operations.md`.                                                                                      |
| M2  | Client payload       | Medium   | The map requests up to 5000 features on first load.                                                           | Bounded by the API maximum, caching, compression, and rate limits. Monitor and add bbox-driven fetching next.                                          | `disaster-api.ts`, residual risks.                                                                         |
| M3  | Ingestion schedule   | Medium   | Ingestion only runs through the CLI; the worker has no job consumer.                                          | Documented as an external scheduler responsibility.                                                                                                    | `docs/ingestion.md`, `docs/operations.md`.                                                                 |
| M4  | Observability        | Medium   | Logs and health endpoints exist, but there are no metrics, traces, or alert rules.                            | Documented SLOs and suggested alerts; metrics are the next architectural step.                                                                         | `docs/operations.md`.                                                                                      |
| M5  | Provider coverage    | Medium   | GDACS reads one page of 100 events and FIRMS requests a one-day window; completeness is provider-bounded.     | Documented in the ingestion guide; revisit when the provider contracts allow reliable paging.                                                          | `providers/gdacs.ts`, `providers/firms.ts`, `docs/ingestion.md`.                                           |
| L1  | Deployment pins      | Low      | Images use floating minor tags and Node instead of digests.                                                   | Documented; pin digests for regulated environments.                                                                                                    | `docs/operations.md`.                                                                                      |

## OWASP Top 10:2025 coverage

| Category                                   | Coverage | Result                                                                                                                                                  |
| ------------------------------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A01 Broken access control (including SSRF) | Strong   | The API is read-only; no write routes exist; CORS is an explicit allowlist; no provider URL is user-controlled. E2E asserts POST is rejected.           |
| A02 Security misconfiguration              | Strong   | Helmet, CSP, HSTS, nosniff, frame denial, Permissions-Policy, internal ports removed in production, non-root images, read-only API/worker filesystems.  |
| A03 Software supply chain failures         | Partial  | Floating major/minor image tags remain; dependency and image scanning are not wired into CI. Documented as residual risk.                               |
| A04 Cryptographic failures                 | Partial  | No TLS in the repository; TLS terminates at the edge. Database and Redis traffic is unencrypted inside the Compose network.                             |
| A05 Injection                              | Strong   | All SQL is parameterized through `Prisma.sql`; geometry input is validated by Zod and `isGeoJsonGeometry`; there are no shell or template inputs.       |
| A06 Insecure design                        | Strong   | Read-only contract, per-client request budgets, statement timeouts, bounded result sizes, and cached responses.                                         |
| A07 Authentication failures                | N/A      | No authentication exists by design. Add an identity-aware proxy or API keys before exposing write operations.                                           |
| A08 Software/data integrity failures       | Partial  | Provider payloads are schema-validated before storage; there is no signature verification of upstream data.                                             |
| A09 Logging and alerting failures          | Partial  | Structured JSON logs, request IDs, redaction, and health endpoints exist. No alert delivery or log aggregation is configured, so this cannot be proven. |
| A10 Mishandling of exceptional conditions  | Strong   | Request, header, statement, and dependency-check timeouts; safe error mapping; graceful shutdown; health states distinguish liveness from readiness.    |

## Performance measurements

Dataset: 100,000 synthetic events, 100,000 sources, 20,000 facilities, and 510
BNPB province-year statistics in the PostGIS 17 test container. Measurements are
from `EXPLAIN (ANALYZE, BUFFERS)` on the review machine and are indicative, not a
capacity guarantee.

| Query                                | Plan                                    | Execution |
| ------------------------------------ | --------------------------------------- | --------- |
| Event list, newest 3000, no filter   | Index scan + incremental sort           | 2.2 ms    |
| Event list, Jakarta bbox, 3000 limit | GiST bitmap scan                        | 0.24 ms   |
| Event list, provider filter          | Hash semi-join plus primary-key lookups | 82.5 ms   |
| Free-text event search               | Two trigram GIN bitmap scans            | 4.3 ms    |
| Radius analysis count, 50 km         | Geography expression GiST bitmap scan   | 12.0 ms   |
| Daily analytics series, all events   | Sequential scan + sort                  | 72.1 ms   |
| BNPB annual statistics               | Sequential scan on 510 rows             | 0.5 ms    |
| Facility bbox layer, 2500 limit      | Geography GiST bitmap scan              | 0.17 ms   |

The full `getSummary` call runs several aggregates concurrently; expect roughly
80 to 120 ms for a 100k-event dataset, dominated by the daily series. The provider
filter is the slowest single-event-list cost because a quarter of the synthetic
sources matched the filter. It is acceptable at 100k and should be revisited with
a partial index or a provider summary table at multi-million-row scale.

## Tests and verification

- Unit suite: 108 tests across config, shared, logger, redis, database, ingest,
  API, worker, and the web data/format helpers.
- Integration suite: 34 tests against real PostGIS and Redis, including 12 API
  contract tests, 5 ingestion pipeline tests, and 17 spatial/database tests.
- E2E suite: 14 checks against a running Compose stack through Nginx.
- `pnpm typecheck`, `pnpm lint`, and `pnpm build` pass.
- Index plans assert `ingested_events_location_geography_gist`,
  `risk_zones_boundary_geography_gist`, and `ingested_events_title_trgm_idx` are
  chosen for their predicates.
- `docker compose -f compose.yaml -f compose.prod.yaml config --quiet` passes.

## Residual risks and next steps

1. **TLS and secret management.** Terminate TLS before Nginx and inject secrets from
   a secret manager rather than a checked-out `.env`.
2. **Metrics, traces, and alerting.** Add Prometheus/OpenTelemetry, request and
   database latency histograms, cache hit ratio, provider failure counters, and
   alerts on readiness, error rate, and backup age.
3. **Scheduled ingestion.** Run `pnpm ingest:run` from a scheduler with overlap
   protection, or add a worker queue consumer.
4. **Large map payloads.** Move the map to viewport-bbox requests or server-side
   cluster aggregation when the dataset exceeds roughly 50k events.
5. **Provider coverage.** Add risk-zone and administrative-boundary importers; those
   layers currently return honest empty collections. GDACS is limited to one page
   of 100 events and FIRMS to a one-day window; widen those if the provider APIs
   and usage policies allow it.
6. **Supply chain.** Pin image digests, run `pnpm audit` and image scanning in CI,
   and generate an SBOM.
7. **Restore drills.** Schedule the verification restore monthly and a full restore
   quarterly. A backup is not verified until it has been restored.
8. **PostgreSQL tuning.** Use managed Postgres or tune `shared_buffers`,
   `work_mem`, and autovacuum for the production data volume.
9. **PITR.** Daily logical dumps meet a 24-hour RPO. Add WAL archiving if a
   five-minute RPO is required.
10. **A09.** Log aggregation and alert delivery need platform work outside this
    repository before the logging category can be called fully assessed.

The execution plan for these items, including phase gates and estimates, is in
[Production-grade roadmap](production-grade-plan.md).
