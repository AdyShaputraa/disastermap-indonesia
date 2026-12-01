# Development workflow

This guide covers day-to-day work in the DisasterMap Indonesia monorepo:
running services, changing configuration, adding code, testing, and debugging
the container stack.

## Prerequisites

| Tool    | Version            | Notes                               |
| ------- | ------------------ | ----------------------------------- |
| Node.js | 24.x               | `.nvmrc` contains `24`              |
| pnpm    | 10.28.0            | Pinned with `packageManager`        |
| Docker  | 27 or newer        | Compose v2 required                 |
| Git     | any recent version | Required to clone, commit, and push |

Enable the pinned package manager with Corepack if needed:

```bash
corepack enable
corepack prepare pnpm@10.28.0 --activate
```

The Docker path only requires Docker. Node and pnpm are needed for host
development, linting, tests, and builds.

## First-time setup

```bash
cp .env.example .env
pnpm install
docker compose up -d postgres redis
pnpm db:deploy
pnpm dev
```

On PowerShell, use `Copy-Item .env.example .env` instead of `cp`.

`pnpm dev` runs `pnpm build:packages` before starting watchers, because every
app imports the compiled package output. If you start a single app without that
step, run `pnpm build:packages` first.

Default local endpoints:

| Service       | URL                               |
| ------------- | --------------------------------- |
| Web           | http://localhost:3000             |
| API           | http://localhost:3001             |
| Worker health | http://localhost:3002/health/live |
| Postgres      | `127.0.0.1:5432`                  |
| Redis         | `127.0.0.1:6379`                  |

The local defaults use `127.0.0.1` rather than `localhost` for database, Redis,
and internal API URLs. On some systems `localhost` resolves to IPv6 first, and
a process bound only to IPv4 would be bypassed or refuse the connection.

## Running the stack

### Full container stack

```bash
cp .env.example .env
docker compose up -d --build
docker compose ps -a
```

The Compose file waits on healthchecks. A successful start shows every
long-running service as `healthy` and the one-shot `migrate` service as exited
with code 0. Nginx is the browser entry point on port 8080.

Useful commands:

```bash
docker compose logs -f --tail=100
docker compose logs -f api
docker compose exec api sh
docker compose exec postgres psql -U disastermap -d disastermap
docker compose exec redis redis-cli
docker compose down
docker compose down -v          # also deletes Postgres and Redis volumes
```

### Host processes with containerized data stores

```bash
docker compose up -d postgres redis
pnpm db:deploy
pnpm dev
```

`pnpm db:deploy` applies pending Prisma migrations. Run it again after pulling
schema changes.

This starts:

- `tsc --watch` for every shared package;
- `tsx watch` for the API on port 3001;
- `tsx watch` for the worker health server on port 3002;
- `next dev` for the web app on port 3000.

Shared package rebuilds write to `dist`. Next.js and tsx may not hot reload a
workspace dependency from `node_modules`. Restart the consuming app after
changing a package's public API. If you only change a page or an API route,
normal hot reload applies.

### Single service

```bash
pnpm build:packages
pnpm dev:api
pnpm dev:web
pnpm dev:worker
```

To run the web app on a different port without editing the script:

```bash
pnpm --filter @disastermap/web exec next dev --port 3100
```

To run the API on a different port, set `PORT` in the environment before
starting it. Variables already present in the environment take precedence over
the root `.env`.

## Environment variables

Root `.env` is read by the API and worker. Next.js reads `apps/web/.env.local`
when running `next dev` or `next build`; it does not read the root `.env`.
Compose passes explicit values to every container.

| Variable                         | Used by     | Default                     | Notes                                                 |
| -------------------------------- | ----------- | --------------------------- | ----------------------------------------------------- |
| `NODE_ENV`                       | all         | `development`               | Compose sets `production`                             |
| `LOG_LEVEL`                      | API, worker | `info`                      | pino levels, including `silent`                       |
| `SERVICE_VERSION`                | all         | `0.1.0`                     | Reported by health endpoints                          |
| `POSTGRES_USER`                  | Compose     | `disastermap`               | Database bootstrap only                               |
| `POSTGRES_PASSWORD`              | Compose     | `disastermap`               | Use a URL-safe value or set `DATABASE_URL` explicitly |
| `POSTGRES_DB`                    | Compose     | `disastermap`               | Database bootstrap only                               |
| `POSTGRES_PORT`                  | Compose     | `5432`                      | Host port                                             |
| `DATABASE_URL`                   | API, worker | required                    | `postgres://` or `postgresql://`                      |
| `DATABASE_POOL_MAX`              | API, worker | `10`                        | Maximum pg pool size                                  |
| `DATABASE_CONNECTION_TIMEOUT_MS` | API, worker | `5000`                      | Connection timeout                                    |
| `DATABASE_STATEMENT_TIMEOUT_MS`  | API, worker | `15000`                     | Server-side statement deadline                        |
| `REDIS_PORT`                     | Compose     | `6379`                      | Host port                                             |
| `REDIS_URL`                      | API, worker | required                    | `redis://` or `rediss://`                             |
| `REDIS_KEY_PREFIX`               | API, worker | `disastermap`               | ioredis key prefix                                    |
| `TEST_DATABASE_URL`              | DB tests    | derived from `DATABASE_URL` | Test database; defaults to `disastermap_test`         |
| `API_PORT`                       | Compose     | `3001`                      | Host port only; container listens on 3001             |
| `CORS_ORIGINS`                   | API         | local origins               | Comma separated allowlist; `*` allows all             |
| `TRUST_PROXY`                    | API         | `true`                      | Trusted proxy hops: true = 1, or a number             |
| `HEALTHCHECK_TIMEOUT_MS`         | API, worker | `2000`                      | Per-dependency check timeout                          |
| `API_RATE_LIMIT_ENABLED`         | API         | `true`                      | Enable the per-client request limiter                 |
| `API_RATE_LIMIT_WINDOW_MS`       | API         | `60000`                     | Fixed window length                                   |
| `API_RATE_LIMIT_MAX`             | API         | `300`                       | Requests per client per window                        |
| `API_CACHE_MAX_AGE_SECONDS`      | API         | `15`                        | Base Cache-Control max-age for event responses        |
| `WEB_PORT`                       | Compose     | `3000`                      | Host port only; container listens on 3000             |
| `INTERNAL_API_URL`               | Web         | `http://127.0.0.1:3001`     | Compose uses `http://api:3001`                        |
| `NEXT_PUBLIC_API_BASE_URL`       | Web         | `/api`                      | Browser-facing API path                               |
| `NEXT_PUBLIC_APP_NAME`           | Web         | `DisasterMap Indonesia`     | Reserved for product metadata                         |
| `WORKER_HEALTH_PORT`             | Compose     | `3002`                      | Host port only; container listens on 3002             |
| `HTTP_PORT`                      | Compose     | `8080`                      | Nginx host port                                       |
| `TEST_REDIS_URL`                 | DB tests    | `redis://127.0.0.1:6379/15` | Isolated test Redis database                          |
| `INGEST_CACHE_ENABLED`           | Ingestion   | `true`                      | Enables Redis response caching                        |
| `INGEST_CACHE_TTL_SECONDS`       | Ingestion   | `300`                       | Default cache TTL                                     |
| `INGEST_HTTP_RETRIES`            | Ingestion   | `3`                         | Retry attempts                                        |
| `INGEST_HTTP_RETRY_BASE_MS`      | Ingestion   | `500`                       | Exponential backoff base                              |
| `INGEST_HTTP_TIMEOUT_MS`         | Ingestion   | `30000`                     | Request timeout                                       |
| `INGEST_USER_AGENT`              | Ingestion   | DisasterMap user agent      | User-Agent sent to providers                          |
| `FIRMS_MAP_KEY`                  | Ingestion   | unset                       | Required to enable NASA FIRMS                         |
| `FIRMS_SOURCE`                   | Ingestion   | `VIIRS_NOAA20_NRT`          | FIRMS source product                                  |
| `FIRMS_BBOX`                     | Ingestion   | `95,-11,141,6`              | FIRMS bounding box                                    |
| `BNPB_CKAN_PACKAGE_ID`           | Ingestion   | `data-bencana-indonesia`    | BNPB dataset                                          |
| `BNPB_CKAN_RESOURCE_ID`          | Ingestion   | documented resource         | BNPB datastore resource                               |
| `OSM_ENABLED`                    | Ingestion   | `false`                     | Enables public Overpass ingestion                     |
| `OSM_BBOX`                       | Ingestion   | `94.9,-11.1,141.1,6.2`      | Overpass bounding box                                 |

`NEXT_PUBLIC_*` variables are embedded into client bundles at build time. The
current page uses them only during server rendering. If a future feature reads
one in a client component, rebuild the web image when its value changes.

### Adding a variable

1. Add the field and constraints to the relevant schema in
   `packages/config/src/schemas.ts`.
2. Add a safe default or mark it required.
3. Add it to `.env.example` with a comment when its purpose is not obvious.
4. Add a container value in `compose.yaml` if it differs inside the network.
5. Update this table.
6. Add a schema test for validation or default behaviour.

Validation errors list every invalid field at once. Do not bypass the schema
with direct `process.env` reads in application code. Use the parsed environment
object.

## Working with the database

The Compose volume starts with PostGIS and pgcrypto enabled:

```bash
docker compose exec postgres psql -U disastermap -d disastermap -c "SELECT postgis_version();"
```

Open an interactive shell:

```bash
pnpm db:psql
```

Prisma owns the schema and migration history. The SQL in
`infra/postgres/init/` only bootstraps extensions for the container volume; it
is not a migration system.

Common commands:

```bash
pnpm db:deploy        # apply pending migrations
pnpm db:status        # inspect migration state
pnpm db:generate      # regenerate Prisma Client
pnpm db:studio        # open Prisma Studio
pnpm db:migrate       # create or apply a development migration
```

Create a named migration after changing `packages/database/prisma/schema.prisma`:

```bash
pnpm --filter @disastermap/database exec prisma migrate dev --name add_feature
```

The Docker Compose `migrate` service runs `prisma migrate deploy` before the
API and worker start. It is a one-shot container and should exit with code 0.

The integration suite runs against a real PostGIS database and applies the same
migrations:

```bash
pnpm test:integration
```

By default it uses `disastermap_test`. The global setup creates that database
when the configured user has `CREATEDB`, then applies migrations. Set
`TEST_DATABASE_URL` to point at an existing test database.

Do not run `prisma migrate reset` against a database with data. Prisma may
require explicit consent for destructive commands. For a disposable local
environment, removing the volume is the simpler reset:

```bash
docker compose down -v
docker compose up -d postgres
pnpm db:deploy
```

This deletes all local database and Redis data. It is safe only for development.
See `docs/database.md` for the schema, query services, and parameterization
rules.

## Working with Redis

```bash
pnpm redis:cli
PING
KEYS disastermap:*
```

Redis uses no persistence in Compose. It is an ephemeral cache; keys written by
the API and worker are prefixed with `REDIS_KEY_PREFIX`. Redis also caches
provider responses under the `ingest:http:*` prefix. Losing Redis on restart is
safe and only makes the next ingestion run hit the providers. There is no queue
library and no job consumer yet. The worker owns its health server and provider
health endpoint; ingestion currently runs through the CLI.

When adding background jobs:

1. Add the queue library to `apps/worker`.
2. Reuse the configured Redis URL and key prefix.
3. Define queue names and job payload types in `@disastermap/shared`.
4. Register workers after the health server starts, so liveness does not depend
   on queue connectivity.
5. Close queue connections during graceful shutdown.
6. Add a queue depth or lag signal to readiness or metrics before production use.

## Running provider ingestion

Start the data stores first:

```bash
docker compose up -d postgres redis
pnpm db:deploy
```

Then run all configured providers or one provider:

```bash
pnpm ingest:run
pnpm ingest:run bmkg
pnpm ingest:run usgs
pnpm ingest:health
```

The CLI prints a JSON summary and exits with code 1 if a run failed. Missing
configuration is not a failure: NASA FIRMS and OpenStreetMap are reported as
`unconfigured` and skipped.

Provider health is persisted in Postgres and exposed by the worker:

```bash
curl http://127.0.0.1:3002/providers
curl http://127.0.0.1:8080/providers
```

Ingestion needs the same `DATABASE_URL` and `REDIS_URL` as the worker. See
`docs/ingestion.md` for retry, cache, rate-limit, dedup, and provider-specific
behavior, and `docs/providers.md` for the verified external contracts.

## Adding code

### A new API route

1. Add the handler to `apps/api/src/routes/v1.ts`, or create a router module if
   the surface grows.
2. Wire the router under `API_PREFIX` (`/api/v1`) in `apps/api/src/app.ts`.
3. Use the request ID from `req.id` in error responses and logs.
4. Add a supertest case in `apps/api/src/app.test.ts`.
5. Keep readiness and liveness independent from business routes.

### A new web page

1. Add a route under `apps/web/src/app/`.
2. Import server-only configuration through `getWebEnv()`.
3. Use a relative browser API path (`/api/...`) so Nginx and the deployment
   origin stay the same.
4. Provide loading, empty, and error states. The map and analytics routes use
   TanStack Query loading states, `loading.tsx`, `error.tsx`, and explicit empty
   panels as examples.
5. Run `pnpm --filter @disastermap/web build` before shipping.

Tailwind CSS 4 is the styling pipeline. Design tokens and shared map and chart
styles live in `apps/web/src/app/globals.css`; component markup uses utility
classes and the token layer. Keep new styles consistent with the direction in
`DESIGN.md`.

### A database change

1. Edit `packages/database/prisma/schema.prisma`.
2. Create a migration:
   `pnpm --filter @disastermap/database exec prisma migrate dev --name add_feature`.
3. Review the generated SQL, especially geometry types and GiST indexes.
4. Add or update spatial serializers and query methods.
5. Add integration coverage in `query-service.integration.test.ts`.
6. Run `pnpm db:deploy`, `pnpm test:integration`, and the normal quality checks.
7. Update `docs/database.md` when the schema or query contract changes.

Do not edit a migration that has already been applied. Add a new migration.

### A new shared package

1. Create `packages/<name>/package.json` with `"type": "module"`, a `build`
   script, and an `exports` map pointing at `dist`.
2. Add `tsconfig.json` and `tsconfig.build.json`, extending the root base config.
3. Export only public entry points. Do not let apps import `src` paths.
4. Add the package as a `workspace:*` dependency where needed.
5. Run `pnpm install` to link it and update the lockfile.
6. Add a test if the package contains logic.

pnpm's recursive build and test commands run in dependency order after the
package is linked.

### A new environment file

Only the workspace root `.env` is loaded by host-side API and worker processes.
Next.js follows its own convention: `apps/web/.env.local` for local overrides.
Container configuration comes from Compose, not from mounted env files.

## Quality checks

Run the same checks as CI:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
docker compose up -d postgres redis
pnpm test:integration
docker compose up -d --build --wait
pnpm test:e2e
```

`test:integration` creates and migrates the local PostGIS test database and
uses Redis database `15`. It covers the database, ingestion, and API suites. It is
separate from the unit suite so `pnpm test` does not require Docker or Redis.
`test:e2e` requires a running stack and checks the gateway, contracts, headers,
and caching through Nginx.

`typecheck` and `test` build the shared packages first because apps resolve
package output through `dist`. If a check behaves oddly after a package change,
run `pnpm build:packages` and try again.

Useful focused commands:

```bash
pnpm --filter @disastermap/config test
pnpm --filter @disastermap/api test
pnpm --filter @disastermap/web typecheck
pnpm exec vitest run packages/shared
```

Biome handles both linting and formatting. There is no ESLint or Prettier
configuration. Safe fixes are applied with `pnpm lint:fix`.

## Docker workflow

Build everything:

```bash
docker compose build
```

Build one service:

```bash
docker compose build api
```

Start with host port overrides. This is useful when a local process already
uses a default port:

```bash
API_PORT=3401 WEB_PORT=3400 WORKER_HEALTH_PORT=3402 HTTP_PORT=8480 docker compose up -d --build
```

In PowerShell, set the variables on separate lines with `$env:NAME='value'`
before the Compose command.

Verify migrations and the gateway:

```bash
docker compose logs migrate
docker compose ps -a
curl http://127.0.0.1:8480/health/ready
curl http://127.0.0.1:8480/api/v1/meta
curl http://127.0.0.1:8480/healthz
curl http://127.0.0.1:8480/providers
curl http://127.0.0.1:8480/nginx-health
curl http://127.0.0.1:8480/
```

The `migrate` service should be exited with code 0. Check readiness and the
gateway directly; if the map or analytics page reports an API error, check
`docker compose logs api web nginx`.

### Image details

The API and worker images contain production dependencies only. Root dev
dependencies such as TypeScript are absent from the runtime stage. Both run as
the `node` user, UID 1000. The web image contains the Next standalone server,
static chunks, and public files.

The Prisma Client is generated during the database package build and compiled
into `dist`. The API and worker images include the generated runtime because
`@prisma/client` and `@prisma/adapter-pg` are production dependencies of the
database package.

The migration image is separate and contains the Prisma CLI, schema, migrations,
and config. It is used only for the one-shot `migrate` service.

The API and worker Dockerfiles use filtered production installs rather than
`pnpm deploy`. This is intentional: pnpm 10 requires injected workspace
packages for deploy, which changes the local install layout and weakens the
source-and-watch workflow. See `docs/architecture.md` for the full rationale.

## CI

The GitHub Actions workflow has three jobs:

1. `quality` installs with a frozen lockfile and runs lint, typecheck, tests,
   and the full build.
2. `integration` starts PostGIS and Redis service containers and runs the
   database, ingestion, and API integration suites.
3. `stack` builds all images, starts Compose with `--wait`, probes the gateway,
   readiness, and provider health endpoints, runs `pnpm test:e2e`, and tears the
   stack down. Logs are printed when a probe fails.

The workflow requires no repository secrets. It runs on pushes to `main`, pull
requests, and manual dispatch.

## Troubleshooting

### A port is already in use

Change the matching host port in `.env`. Container ports stay fixed. On Windows:

```powershell
Get-NetTCPConnection -LocalPort 3001 -State Listen
```

On macOS or Linux:

```bash
lsof -nP -iTCP:3001 -sTCP:LISTEN
```

Port conflicts can differ between IPv4 and IPv6. If a URL must be specific, use
`127.0.0.1`. The repository defaults already do this for internal local URLs.

### API or worker readiness returns 503

```bash
curl http://127.0.0.1:3001/health/ready
docker compose logs api worker
docker compose exec postgres pg_isready -U disastermap -d disastermap
docker compose exec redis redis-cli ping
```

The response body identifies the failing dependency. Common causes are a
missing container, a changed host port, or a database volume created before
PostGIS was enabled.

### A migration fails

Check the one-shot service and the migration status:

```bash
docker compose logs migrate
pnpm db:status
docker compose exec postgres psql -U disastermap -d disastermap -c "SELECT postgis_version();"
```

Extension creation can require elevated privileges. Use a migration role with
the required rights, and do not edit migrations that have already been applied.
Add a new migration instead.

### PostGIS is missing

The Prisma migrations run `CREATE EXTENSION IF NOT EXISTS postgis`, so apply
them first:

```bash
pnpm db:deploy
```

The init scripts run only for an empty volume. For a disposable local setup
where the extension is still absent:

```bash
docker compose down -v
docker compose up -d postgres
pnpm db:deploy
```

For a volume with data, install the extension manually as a superuser. Do not
delete data to fix an environment issue without checking first.

### Integration tests cannot create the test database

The test setup needs `CREATEDB` for the configured user, or a pre-created
database supplied through `TEST_DATABASE_URL`:

```bash
docker compose exec postgres createdb -U disastermap disastermap_test
pnpm test:integration
```

If the schema is stale from an older branch, drop the test database and rerun
the suite. Never point `TEST_DATABASE_URL` at a database with real data.

### Ingestion provider fails or is unconfigured

Inspect the persisted run and health state:

```bash
pnpm ingest:health
docker compose exec postgres psql -U disastermap -d disastermap \
  -c "SELECT provider, status, error_message, failed, started_at FROM ingestion_runs ORDER BY started_at DESC LIMIT 5;"
```

NASA FIRMS is skipped until `FIRMS_MAP_KEY` is set. OpenStreetMap is skipped
until `OSM_ENABLED=true`. A provider returning HTTP 5xx or invalid schema marks
the run failed and the provider unhealthy after retries are exhausted.

### Nginx returns 502

Nginx starts after the API and web are healthy. If a backend was restarted or
crashed, check:

```bash
docker compose ps
docker compose logs nginx api web
```

Nginx resolves upstream names through Docker DNS at request time. If a service
name is wrong or the container is not on the `disastermap` network, the proxy
cannot resolve it.

### The map reports the API is unreachable

Verify the web container's `INTERNAL_API_URL`. Inside Compose Nginx proxies
`/api/*` to the API; the Next rewrite uses `INTERNAL_API_URL` for host
development and direct standalone runs. For Compose it is `http://api:3001`, not
`http://localhost:3001`. For host development the default is
`http://127.0.0.1:3001`.

### Next warns that `next start` does not work with standalone output

The package script no longer uses `next start`. Use:

```bash
pnpm --filter @disastermap/web build
pnpm --filter @disastermap/web start
```

The start script runs the standalone server and expects the postbuild asset copy
to have completed.

### pnpm reports ignored build scripts

The root manifest allows the required `@prisma/engines`, `prisma`, `esbuild`,
and `sharp` build scripts. If a new dependency needs a postinstall step, add it
to `pnpm.onlyBuiltDependencies` in the root `package.json` after reviewing what
the script does.

## Verification record

The production-readiness pass was verified on 2026-12-01 with the following
results.

Host tooling:

- Node `24.22.1`, pnpm `10.28.0`, Docker `27.2.0`.
- `pnpm install` completed and produced a lockfile.
- `pnpm lint` passed with Biome, with the existing CSS warnings.
- `pnpm typecheck` passed for all code projects.
- `pnpm test` passed 108 unit tests across config, shared, database, ingest,
  redis, API, worker, and web helpers.
- `pnpm test:integration` passed 34 tests against real PostGIS and Redis,
  including automatic test database creation, migrations, geometry and geography
  GiST indexes, trigram indexes, query plan assertions, spatial queries,
  idempotent ingestion, cross-provider deduplication, Redis cache hits, ingestion
  logs, provider health, and the full disaster read API.
- `pnpm build` produced the Next standalone build and the compiled API, worker,
  and package output.

Runtime:

- PostgreSQL reported `17.11`; PostGIS reported `3.6` with GEOS and PROJ.
- API liveness, readiness, and `/api/v1/meta` returned `200` on the host.
- Worker readiness returned `200` on the host.
- The standalone Next server returned `200` for `/healthz`, rendered the national
  map with MapLibre and live tiles, and served its CSS chunks under the
  production CSP with no console errors.
- All four Docker images built successfully: api, worker, web, and migrate.
- `infra/scripts/wait-for-stack.sh` started every long-running service, detected
  the migrate service exit code 0, and reported each healthcheck healthy.
- Through Nginx: map page `200`, `/analytics` `200`, `/api/v1/events` `200`,
  `/api/v1/meta` `200`, `/health/ready` `200`, `/healthz` `200`, `/providers`
  `200`, and `/nginx-health` `200`.
- The E2E suite passed 14 of 14 checks through the gateway, including request ID
  echo, structured errors, security headers, gzip, and edge cache hits.
- Nginx configuration passed `nginx -t`.
- API and worker containers ran as `node`, with read-only root filesystems,
  512 MB memory limits, and 384 MB Node heaps. TypeScript was absent from the API
  runtime and `@prisma/client` resolved from the database package.
- Redis reported `maxmemory 256 MB` and `allkeys-lru`.
- The PostGIS schema contained the original geometry GiST indexes, the geography
  expression GiST indexes, and the trigram GIN indexes after migration.
- A custom-format dump of the development database was restored with
  `pg_restore --exit-on-error` into a scratch database; event, source, and
  statistic counts matched.

Live ingestion verification:

- BMKG: 16 events inserted on the first run, 16 updated on the second run.
- BNPB CKAN: 570 province-year statistics inserted on the first run, 570 updated
  on the second run.
- GDACS: 6 Indonesia events inserted on the first run, 6 updated on the second
  run.
- USGS: 0 events in the configured 24-hour window.
- NASA FIRMS and OpenStreetMap: skipped as unconfigured.
- `/providers` reported BMKG, BNPB CKAN, USGS, and GDACS healthy, and FIRMS and
  OSM unconfigured.

The verification run used host ports 3400, 3401, 3402, and 8480 because ports
3000 and 3001 were occupied by unrelated processes on the verification machine.
The repository defaults remain 3000, 3001, 3002, and 8080.
