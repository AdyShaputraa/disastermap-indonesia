# Testing

The repository uses three layers:

| Layer       | Tooling                      | Needs Docker | What it proves                                                              |
| ----------- | ---------------------------- | ------------ | --------------------------------------------------------------------------- |
| Unit        | Vitest                       | No           | Pure logic, validation, rate limiting, mapping, HTTP retry/timeout behavior |
| Integration | Vitest + PostGIS + Redis     | Yes          | SQL, spatial predicates, migrations, indexes, ingestion idempotency         |
| E2E         | Node `fetch` against Compose | Yes          | Gateway routing, contracts, headers, caching, page rendering                |

## Commands

```bash
# Unit tests only. Fast and safe on a laptop.
pnpm test

# Integration tests. Starts no services; point it at running PostGIS and Redis.
docker compose up -d postgres redis
pnpm db:deploy
pnpm test:integration

# Full stack contract test. Requires a running Compose stack.
./infra/scripts/wait-for-stack.sh --build
pnpm test:e2e
```

`pnpm test` builds the shared packages first because apps resolve package output
through `dist`. The API's default Vitest config excludes `*.integration.test.ts`.
The integration script runs the database, ingestion, and API suites in that order.

## What is covered

### Unit

- `packages/config`: environment defaults, coercion, multi-error reporting, URL
  validation, new database/API limits.
- `packages/shared`: health report construction, HTTP status mapping, dependency
  check timeouts.
- `packages/database`: GeoJSON serializers, spatial input validation, pool helpers.
- `packages/ingest`: provider normalizers, deduplication keys, retry/backoff,
  rate limiting, cache behavior, HTTP timeout and user-agent propagation.
- `apps/api`: app wiring, routing, request IDs, security headers, cache headers,
  malformed JSON, read-only contract, rate limiter windows and per-IP keys.
- `apps/worker`: liveness, readiness, provider health, method rejection, 404s.
- `apps/web`: map data decoration, circle geometry, hazard ranking, number/date/
  coordinate formatting.

### Integration

`packages/database`:

- PostGIS and `pg_trgm` extension presence.
- GiST indexes on spatial columns and geography expression indexes for radius
  predicates.
- Radius search, nearest facility, administrative intersection, risk-zone
  intersection, validity windows, empty results, and GeoJSON shape.

`packages/ingest`:

- BMKG ingestion is idempotent and repeat requests hit the Redis cache.
- Cross-provider deduplication merges USGS and BMKG sources into one event.
- OSM facilities and BNPB statistics upsert without duplicates.
- Provider failures persist an unhealthy status and increment consecutive
  failures atomically.
- Unconfigured providers are skipped without an HTTP request.

`apps/api`:

- Event filters (hazard, severity, provider, text, bbox, date), pagination,
  ordering, and source metadata.
- Single-event lookup with UUID validation and 404 behavior.
- Filter facets, summary counts, daily series, analytics, and provider coverage.
- Facility, risk-zone, and administrative layers.
- Radius analysis across events, facilities, risk zones, and areas.
- `EXPLAIN` assertions that the geography and trigram indexes are chosen for hot
  predicates.

### E2E

`tests/e2e/stack.e2e.mjs` runs against `E2E_BASE_URL` (default
`http://127.0.0.1:8080`) and checks:

- gateway, API readiness, web liveness, worker provider health;
- API metadata, event GeoJSON contract, structured 400s and 404s;
- read-only behavior, request ID echo, security headers;
- gzip compression, page rendering, and edge cache hits.

It never ingests data or writes to the database.

## Configuration for tests

| Variable            | Default                                         | Purpose                        |
| ------------------- | ----------------------------------------------- | ------------------------------ |
| `TEST_DATABASE_URL` | `DATABASE_URL` with database `disastermap_test` | Integration database           |
| `TEST_REDIS_URL`    | `redis://127.0.0.1:6379/15`                     | Isolated Redis database        |
| `DATABASE_URL`      | `.env` value                                    | Base for the test database URL |
| `E2E_BASE_URL`      | `http://127.0.0.1:8080`                         | Running stack under test       |
| `E2E_TIMEOUT_MS`    | `15000`                                         | Per-request timeout            |

The integration global setup creates `disastermap_test` when the user has
`CREATEDB`, applies Prisma migrations, and then truncates the application tables
before each test. Never point `TEST_DATABASE_URL` at a database with real data.

## Adding tests

1. **Unit test next to the code** (`.test.ts`). Keep it free of network and
   database access.
2. **Integration test** in `src/**/*.integration.test.ts` for the owning package.
   Use the package's `vitest.integration.config.ts`. Truncate only the tables you
   own, or use the existing `TRUNCATE ... CASCADE` pattern.
3. **E2E check** in `tests/e2e/stack.e2e.mjs` for a contract that crosses the
   gateway. Prefer read-only assertions and unique URLs.
4. Run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`, and,
   for stack changes, `pnpm test:e2e`.

For a performance-sensitive change, add an `EXPLAIN` assertion in the API or
database integration suite. Assert the index name, not an exact cost; costs vary
with statistics and PostgreSQL version.

## CI

`.github/workflows/ci.yml`:

1. **Quality** runs lint, typecheck, unit tests, and a full build.
2. **Integration** starts PostGIS and Redis services, then runs
   `pnpm test:integration` (database, ingestion, API).
3. **Stack** builds the images, starts Compose with `--wait`, probes the gateway,
   and runs `pnpm test:e2e`.

The stack job prints logs on failure and tears the stack down with `down -v`.
No secrets are required.

## Known gaps

- No browser-driven UI test. The E2E suite checks rendered HTML and contracts, not
  MapLibre canvas interaction. Add Playwright if visual regressions become a
  recurring problem.
- No load test in CI. The review benchmark is documented in
  [Production readiness](production-readiness.md); add k6 or autocannon before a
  capacity-sensitive launch.
- No automated backup restore in CI. Run the drill in staging on a schedule.
- No mutation or contract-testing framework. The shared TypeScript types and API
  integration tests cover the current read surface.
- No coverage percentage gate. The suites cover the read path and ingestion
  pipeline by behavior; add `@vitest/coverage-v8` and a threshold if the team
  wants a line-coverage budget.
