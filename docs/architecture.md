# Architecture

This document describes the runtime foundation, PostGIS database layer, disaster
read API, and map frontend for DisasterMap Indonesia. It covers the service
topology, package boundaries, request flow, health model, environment
validation, spatial schema, and current constraints.

## Goals and non-goals

Goals of this platform:

- one install command and one lockfile for all JavaScript and TypeScript code;
- independently deployable web, API, and worker processes;
- shared contracts and infrastructure clients without copy and paste;
- a local stack that is close to the container topology used in CI;
- fail-fast configuration and machine-readable health endpoints;
- a PostGIS schema, migrations, GeoJSON serializers, and spatial query services;
- read API and map frontend for events, analytics, layers, and radius analysis;
- integration tests that run against real PostGIS;
- a CI pipeline that proves the stack starts, not only that it compiles.

Non-goals for this stage:

- write endpoints and authentication;
- risk-zone and administrative-boundary import providers;
- scheduled ingestion or worker job consumers;
- built-in TLS, metrics/tracing, and autoscaling.

Production isolation, rate limiting, query timeouts, backups, and restore drills
are covered in [Operations and deployment](operations.md) and
[Backup and recovery](backup-recovery.md).

## Container topology

```mermaid
flowchart LR
  browser[Browser] -->|HTTP :8080| nginx[Nginx gateway]

  nginx -->|"/"| web["Next.js web\n:3000"]
  nginx -->|"/api/*"| api["Express API\n:3001"]
  nginx -->|"/health/*"| api
  nginx -->|"/providers"| worker["Worker\n:3002 health"]

  web -->|"server-side readiness fetch"| api

  migrate["Prisma migrate\none-shot"] --> postgres[("PostgreSQL 17\n+ PostGIS 3.6")]
  api --> postgres
  api --> redis[("Redis 8")]
  worker --> postgres
  worker --> redis
  ingest["Ingestion CLI\nprovider adapters"] --> postgres
  ingest --> redis
  ingest --> external["External providers"]
```

All services share the Compose network `disastermap`. Only Nginx, the web
container, the API container, the worker health port, Postgres, and Redis are
published to the host. The API and web containers talk to each other by service
name.

## Services

| Service    | Responsibility                                             | Runtime              | Container port | Host port |
| ---------- | ---------------------------------------------------------- | -------------------- | -------------- | --------- |
| `nginx`    | Browser entry point, routing, gateway headers, request IDs | nginx 1.30           | 80             | 8080      |
| `web`      | National map and analytics frontend                        | Next.js 16, React 19 | 3000           | 3000      |
| `api`      | HTTP API, readiness aggregation, request logging           | Express 5, Node 24   | 3001           | 3001      |
| `worker`   | Health server and persisted provider health                | Node 24              | 3002           | 3002      |
| `migrate`  | One-shot Prisma migration runner                           | Node 24, Prisma 7    | none           | none      |
| `postgres` | Relational store with PostGIS                              | PostgreSQL 17        | 5432           | 5432      |
| `redis`    | Cache and future job backend                               | Redis 8              | 6379           | 6379      |

Host ports are configurable in `.env`. Container ports are fixed in Compose so
that host-side port changes cannot make a container listen on the wrong port.

## Package graph

```text
@disastermap/shared
  ├── @disastermap/database
  ├── @disastermap/redis
  ├── @disastermap/api
  ├── @disastermap/worker
  └── @disastermap/web

@disastermap/logger
  ├── @disastermap/api
  └── @disastermap/worker

@disastermap/ingest
  ├── @disastermap/config
  ├── @disastermap/database
  ├── @disastermap/logger
  └── @disastermap/redis

@disastermap/config
  ├── @disastermap/api
  ├── @disastermap/worker
  └── @disastermap/web
       via /schemas and /validate subpaths
```

Packages are compiled to `dist` with TypeScript and consumed through their
package exports. No app imports another app. No app imports package source
files directly.

`@disastermap/config` has two entry points on purpose:

- `/schemas` contains only Zod schemas.
- `/validate` contains the generic `parseEnv` helper and imports Zod types only.
- The root entry also exports `loadEnvFile` and `findWorkspaceRoot`, which use
  `node:fs` and `dotenv`.

The web app imports `/schemas` and `/validate`. That keeps filesystem code out
of the Next server bundle. Importing the root entry from a server component
made Turbopack trace the entire repository, which would have inflated the
standalone image.

`@disastermap/database` also exposes subpaths:

- `/spatial` contains GeoJSON serializers and `SpatialQueryService`.
- `/prisma` creates a Prisma Client on the shared pg pool.
- The root entry remains the pool and health-check layer.

The API imports the root entry, `/prisma`, and `/spatial`. The worker imports the
root entry and `/prisma` for provider health.

## Request flow

### Map and analytics through the gateway

1. The browser requests `/` or `/analytics` from Nginx on port 8080.
2. Nginx proxies the page request to `web:3000`.
3. The client components call `/api/v1/events`, `/api/v1/events/filters`,
   `/api/v1/analytics`, `/api/v1/layers/*`, and `/api/v1/analysis/radius`.
4. Nginx proxies those requests to `api:3001`; the API validates query strings
   and runs parameterized PostGIS and Prisma queries.
5. The browser renders the map, filters, inspector, and analytics from the
   responses. Loading, empty, and error states are part of the interface.
6. The web liveness endpoint remains `/healthz`; the API readiness endpoint
   remains `/health/ready` and is still used by health probes.

### API through the gateway

1. Nginx matches `/api/` and proxies to `api:3001` without rewriting the path.
2. Nginx supplies `X-Request-Id` using `$request_id`.
3. The API accepts the header if it matches the allowed request ID pattern, or
   generates a UUID when called directly.
4. pino-http logs the request with method, URL, status, and response time.
5. The API returns JSON. Errors use a consistent envelope with `code`,
   `message`, and `requestId`.

Nginx generates its own request ID at the edge and forwards it. A client-supplied
`X-Request-Id` is intentionally not trusted at the edge. Direct calls to the API
can supply one, which is useful for local debugging.

### Nginx routing

| Location        | Upstream      | Notes                                 |
| --------------- | ------------- | ------------------------------------- |
| `/nginx-health` | none          | Local 200 response                    |
| `/api/`         | `api:3001`    | Preserves the full path               |
| `/health/`      | `api:3001`    | Readiness and liveness                |
| `= /health`     | `api:3001`    | Readiness alias                       |
| `= /providers`  | `worker:3002` | Persisted provider health             |
| `/`             | `web:3000`    | Includes `/healthz` and static assets |

Nginx uses `resolver 127.0.0.11` and variables in `proxy_pass`. Service names
are resolved at request time, so restarting or replacing a container does not
require reloading Nginx. This only works inside Docker. The Nginx configuration
is not intended to run on a bare host without adjusting the resolver and
upstream names.

## Health model

| Endpoint               | Checks                           | Failure response            |
| ---------------------- | -------------------------------- | --------------------------- |
| API `/health/live`     | Process is serving requests      | Never fails while listening |
| API `/health/ready`    | PostgreSQL, PostGIS, Redis       | `503` with per-check status |
| API `/health`          | Alias for readiness              | `503` with per-check status |
| Worker `/health/live`  | Process is serving requests      | Never fails while listening |
| Worker `/health/ready` | PostgreSQL, PostGIS, Redis       | `503` with per-check status |
| Web `/healthz`         | Process is serving requests      | Never fails while listening |
| Nginx `/nginx-health`  | Nginx worker is serving requests | Connection failure          |

Each dependency check is wrapped by `runCheck` in `@disastermap/shared`. A
check reports `status`, `latencyMs`, an optional `detail`, and an optional
`error`. Checks time out after 2 seconds by default. The API runs them in
parallel, so readiness latency is bounded by the slowest check rather than the
sum.

The response contract:

```json
{
  "status": "ok",
  "service": "disastermap-api",
  "version": "0.1.0",
  "timestamp": "2026-11-30T14:28:16.582Z",
  "uptimeSeconds": 28,
  "checks": {
    "database": {
      "status": "up",
      "latencyMs": 1,
      "detail": "PostgreSQL 17.11"
    },
    "postgis": {
      "status": "up",
      "latencyMs": 1,
      "detail": "PostGIS 3.6 USE_GEOS=1 USE_PROJ=1 USE_STATS=1"
    },
    "redis": {
      "status": "up",
      "latencyMs": 1,
      "detail": "PING PONG"
    }
  }
}
```

Compose uses readiness for the API and worker healthchecks. The web healthcheck
uses liveness so that an API outage does not restart a healthy web container.
Nginx starts only after the API and web are healthy.

## Startup and shutdown

Compose startup order:

1. Postgres and Redis start and pass their native healthchecks.
2. The one-shot `migrate` service applies Prisma migrations and must exit
   successfully.
3. API and worker start after migrations complete, bind their health servers,
   and begin reporting readiness. Neither process blocks startup on a database
   connection.
4. The web container starts after the API is healthy.
5. Nginx starts after the API and web are healthy.

API and worker handle `SIGTERM` and `SIGINT`. They stop accepting connections,
close the Postgres pool and Redis client, and exit. A 10 second timer forces
exit if a client does not close cleanly. Compose uses `init: true` so that
signal forwarding and child reaping are handled by a small init process.

If Postgres or Redis is unavailable, the API and worker still start. Readiness
returns `503`, and Compose keeps the stack in a starting state until the
dependency recovers. This is deliberate: the processes expose their own
failure state instead of crash-looping and hiding it.

## Environment validation

Configuration is validated at process boundaries:

| Process | Validation point                                  | Behaviour on failure            |
| ------- | ------------------------------------------------- | ------------------------------- |
| API     | `src/index.ts` before app creation                | Logs a readable error and exits |
| Worker  | `src/index.ts` before health server               | Logs a readable error and exits |
| Web     | `instrumentation.ts` and first `getWebEnv()` call | Startup error or error boundary |

API and worker load the workspace root `.env` if present. Variables already set
in the process environment take precedence. Compose supplies variables
explicitly, so container configuration does not depend on a mounted `.env`.

Zod schemas infer the TypeScript types. Adding an environment variable means
changing one schema, adding it to `.env.example`, and, if Compose needs a
different value inside the network, adding it to `compose.yaml`.

## Data stores

Postgres uses the `postgis/postgis:17-3.6-alpine` image. The init directory is
mounted at `/docker-entrypoint-initdb.d`, and `001-extensions.sql` enables
PostGIS and pgcrypto. Init scripts run only when the data volume is empty.

Prisma owns the application schema and migration history. Three models are
defined:

- `facilities`, with a `geography(Point,4326)` location for meter-based radius
  and nearest searches;
- `administrative_areas`, with a `geometry(MultiPolygon,4326)` boundary;
- `risk_zones`, with a `geometry(MultiPolygon,4326)` boundary and validity
  dates.

Every spatial column has a GiST index. Migrations also enable PostGIS and
pgcrypto, so a fresh database does not depend on the init script alone.

The one-shot Compose `migrate` service runs `prisma migrate deploy` before the
API and worker. It uses a dedicated image containing the Prisma CLI, schema,
and migrations. On the host, run `pnpm db:deploy` after starting Postgres.

Do not rely on `docker-entrypoint-initdb.d` for schema changes; it will not
rerun on an existing volume. Add new migrations under
`packages/database/prisma/migrations` and apply them through Prisma.

Ingestion adds normalized event and provider-operations tables:

- `ingested_events` stores canonical events with a unique dedup key and a GiST
  index on geometry;
- `event_sources` stores provider records, raw payloads, and source URLs, unique
  by provider and external ID;
- `ingestion_runs` stores per-run status, counts, errors, and metadata;
- `provider_health` stores the latest health, latency, and failure state;
- `disaster_statistics` stores BNPB CKAN aggregate counts;
- `facilities` gains source, source ID, raw payload, and last-sync columns for
  OSM idempotency.

A second provider run updates existing rows. Cross-provider duplicates share
one canonical event through the dedup key.

Redis serves the ingestion response cache. Provider responses are cached by
method, URL, body, and provider prefix. Redis remains the future job backend.

Redis is an ephemeral cache with a 256 MB `maxmemory` and an `allkeys-lru`
policy. Because every entry is regenerable ingestion cache data, eviction and
loss on restart are safe, so AOF and RDB persistence are disabled. When a queue
is added, use a separate Redis instance or re-enable persistence with a memory
limit that leaves room for the AOF rewrite fork. There is no password or TLS in
local Compose. Both Postgres and Redis are published to the host for developer
convenience; `compose.prod.yaml` removes those mappings.

## Security posture

Implemented:

- custom images run as the unprivileged `node` user; the API and worker use a
  read-only root filesystem with a writable `/tmp`;
- the API disables `X-Powered-By` and applies Helmet;
- CORS is an explicit allowlist and is not needed for the browser-to-gateway
  path because Nginx serves the web app and API on the same origin;
- the API and gateway rate limit requests per client, with health probes exempt;
- database statements have a server-side timeout and the pg pool has a client-side
  query timeout;
- the web app emits a production CSP, HSTS, COOP, and Permissions-Policy; Nginx
  sets one canonical header set at the edge;
- Nginx hides its version with `server_tokens off`, caches API GETs for a short
  window, and returns JSON for proxy failures;
- request IDs are validated before reuse and echoed to the client;
- `.env` is ignored by git and excluded from Docker build contexts;
- `compose.prod.yaml` stops publishing database, cache, API, worker, and web ports.

Not implemented:

- TLS termination;
- authentication or authorization;
- secret management;
- network policies beyond the Compose bridge;
- image scanning or SBOM generation.

The base stack is a development foundation. Use the production override and a
TLS-terminating proxy before exposing it to an untrusted network.

## Image build strategy

The API and worker images use three stages:

1. A manifests stage copies only workspace manifests and the lockfile, so
   dependency installation is cached independently of source changes.
2. A build stage performs a frozen full install and builds the target app plus
   its workspace dependencies.
3. A production dependency stage performs a filtered install with `--prod` for
   the target app only.

The runtime stage copies the production dependency tree, package manifests,
package `node_modules` links, and the built `dist` directories. It does not
include TypeScript or other root dev dependencies. This approach avoids
`pnpm deploy`, which in pnpm 10 requires injected workspace packages and would
change the local development layout.

The web image uses Next.js `output: "standalone"`. The build copies the
standalone server, static chunks, and public files into the runtime image. A
small postbuild script also copies static assets into the standalone directory
so `pnpm --filter @disastermap/web start` runs the same server locally.

The migration image installs only the database package dependencies and copies
the Prisma schema, migrations, and config. It has no application runtime and is
used only by the one-shot `migrate` service.

## Observability

The API and worker use pino with ISO timestamps and a service base field.
Production logs are JSON. Development logs use pino-pretty. Authorization and
cookie headers, passwords, and tokens are redacted.

Request IDs appear in API responses, Nginx access logs, and API logs. The health
endpoints expose versions, uptime, per-dependency latency, and dependency
versions. Nginx access logs also record the API cache status.

No metrics, tracing, or alerting are included. The health endpoints are ready to
be wired to an uptime monitor or orchestrator probe. See
[Operations and deployment](operations.md) for suggested signals and thresholds.

## Design decisions

| Decision                                   | Reason                                                                 |
| ------------------------------------------ | ---------------------------------------------------------------------- |
| pnpm workspace with compiled packages      | One lockfile, explicit build order, no deep imports between apps       |
| Node ESM with `NodeNext` resolution        | Matches the Node 24 runtime and keeps relative imports explicit        |
| Zod schemas in a shared package            | One definition for validation, defaults, and inferred types            |
| Split config subpaths for the web app      | Avoids bundling filesystem and dotenv code into Next                   |
| Shared health contract                     | API, worker, and web agree on the payload without duplication          |
| Nginx as the only browser entry            | Same-origin web and API, simpler CORS, one place for gateway headers   |
| Readiness checks in parallel with timeouts | Bounded probe latency and useful failure detail                        |
| Prisma for schema and migrations           | Typed schema, migration history, and deterministic deployment          |
| `pg` and `Prisma.sql` for spatial queries  | Parameterized PostGIS SQL with explicit control over geometry          |
| Geography for facility points              | Radius and nearest results in meters without manual projection         |
| One-shot migration service                 | Schema changes complete before API and worker start                    |
| Database subpath exports                   | Prisma runtime stays out of processes that only need health checks     |
| Provider adapters behind one interface     | Each source owns its auth, schema, and mapping; pipeline stays uniform |
| Redis response cache                       | Reuses provider responses and protects rate-limited endpoints          |
| Retry with exponential backoff             | Transient provider and network failures recover without manual runs    |
| Per-provider rate limiter                  | Respects documented provider limits and public-server policies         |
| Unique source and dedup keys               | Re-runs are idempotent and cross-provider duplicates merge             |
| Persisted ingestion runs and health        | Operators can see failures and staleness without reading logs          |
| Filtered production installs in images     | Smaller images without changing local install semantics                |
| Next standalone output                     | Small self-contained web runtime image                                 |
| Biome for lint and format                  | One fast tool with one configuration; no ESLint/Prettier split         |
| Vitest for tests                           | Fast TypeScript tests with no extra transform setup                    |

## Next architectural steps

1. Add a scheduler or queue for periodic provider ingestion, then expose a
   provider health view in the operator UI.
2. Add authentication and a browser-safe session model before any write endpoint.
3. Add queue consumers to the worker, likely BullMQ on the existing Redis
   connection, with separate queue names per job family.
4. Add metrics and tracing for request latency, cache hit ratio, queue lag,
   ingestion lag, and worker throughput.
5. Add WAL archiving or a managed PostgreSQL service for a five-minute RPO.
6. Move the national map to viewport-bbox requests or server-side cluster
   aggregation when the event table exceeds roughly 50k rows.
7. Add TLS and secret management before any non-local deployment.
