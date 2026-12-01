# DisasterMap Indonesia

![DisasterMap Indonesia national map with clustered events, the event index, and the selected event inspector](docs/screenshots/national-map.png)

_National map: clustered events, hazard and severity filters, event index, and the selected event inspector._

Monorepo for the DisasterMap Indonesia platform. It provides the runtime
foundation, the PostGIS database layer, the provider ingestion pipeline, a
read-only disaster API, and a national map frontend: workspace tooling,
services, Prisma schema and migrations, spatial query services, provider
adapters, normalization, deduplication, event filtering, analytics, GeoJSON
layers, radius analysis, environment validation, CI, and documentation.

The frontend is a map-first operations surface. It renders event clusters, a
severity-weighted heatmap, filtered markers, event details, date and hazard
filters, a spatial analysis panel, a BNPB analytics dashboard, source coverage,
and light and dark themes against the live API.

## Stack

| Layer     | Technology                                                                    | Default host port |
| --------- | ----------------------------------------------------------------------------- | ----------------- |
| Gateway   | Nginx 1.30                                                                    | 8080              |
| Frontend  | Next.js 16, React 19, MapLibre GL JS, TanStack Query, Zustand, Tailwind CSS 4 | 3000              |
| API       | Express 5, Node.js 24                                                         | 3001              |
| Worker    | Node.js 24                                                                    | 3002 (health)     |
| Database  | PostgreSQL 17 + PostGIS 3.6 + Prisma 7                                        | 5432              |
| Cache     | Redis 8                                                                       | 6379              |
| Ingestion | BMKG, BNPB CKAN, FIRMS, USGS, GDACS, OSM adapters                             | none              |

TypeScript is shared across every package. Environment variables are parsed
with Zod. Docker Compose runs the complete stack; pnpm runs the same apps and
packages directly on the host.

## Repository layout

```text
disastermap/
├── apps/
│   ├── api/                 Express API, health probes, disaster read routes
│   ├── web/                 Next.js national map and analytics dashboard
│   └── worker/              Long-running worker and health server
├── packages/
│   ├── config/              Zod env schemas, env-file loading, validation
│   ├── database/            Prisma schema, migrations, spatial queries, pg pool
│   ├── ingest/              Provider adapters, normalization, deduplication
│   ├── logger/              pino logger factory
│   ├── redis/               ioredis client and ping check
│   └── shared/              Health contracts, constants, shared types
├── infra/
│   ├── docker/              Dockerfiles for api, worker, web, and migrations
│   ├── nginx/               Gateway configuration
│   └── postgres/init/       First-boot extensions (PostGIS, pgcrypto)
├── docs/
│   ├── architecture.md      Service topology, decisions, operational model
│   ├── api.md               Read API contracts, filters, layers, analysis
│   ├── database.md          Spatial schema, migrations, query services
│   ├── ingestion.md         Provider adapters, pipeline, health, deduplication
│   ├── providers.md         Verified provider endpoints and response contracts
│   ├── development.md       Daily workflow, conventions, troubleshooting
│   ├── operations.md        Deployment, releases, scaling, security operations
│   ├── backup-recovery.md   Backup, verification, restore, PITR, drills
│   ├── troubleshooting.md   Symptom-driven diagnosis and fixes
│   ├── testing.md           Unit, integration, and E2E strategy
│   └── production-readiness.md Production review and residual risks
├── tests/e2e/               Compose gateway contract test
├── infra/backup/            Backup, restore, and verification scripts
├── infra/scripts/           Stack readiness helper
├── compose.yaml
└── .github/workflows/ci.yml
```

## Quick start with Docker

Requirements: Docker with Compose v2. Node and pnpm are not needed for this
path.

```bash
cp .env.example .env
docker compose up -d --build
docker compose ps
```

On PowerShell, use `Copy-Item .env.example .env` instead of `cp`.

For a production-style start that waits for migrations and every healthcheck:

```bash
./infra/scripts/wait-for-stack.sh --build
```

The script treats the one-shot `migrate` service exiting with code 0 as success.

The one-shot `migrate` service applies Prisma migrations before the API and
worker start. `docker compose ps -a` shows it as exited with code 0. Wait for
every long-running service to report `healthy`, then open:

| URL                                    | Purpose                       |
| -------------------------------------- | ----------------------------- |
| http://localhost:8080                  | National map and analytics    |
| http://localhost:8080/analytics        | BNPB and event analytics      |
| http://localhost:8080/api/v1/events    | Event GeoJSON through Nginx   |
| http://localhost:8080/api/v1/analytics | Analytics through Nginx       |
| http://localhost:8080/api/v1/meta      | API metadata through Nginx    |
| http://localhost:8080/health/ready     | API readiness through Nginx   |
| http://localhost:8080/healthz          | Web liveness through Nginx    |
| http://localhost:8080/providers        | Provider health through Nginx |
| http://localhost:3001/health/ready     | API readiness, direct         |
| http://localhost:3002/health/ready     | Worker readiness, direct      |

Shut down without deleting data:

```bash
docker compose down
```

Delete containers and the Postgres and Redis volumes:

```bash
docker compose down -v
```

If a default host port is already in use, change `API_PORT`, `WEB_PORT`,
`WORKER_HEALTH_PORT`, `POSTGRES_PORT`, `REDIS_PORT`, or `HTTP_PORT` in `.env`
before starting. Container ports stay fixed.

## Local development

Requirements: Node.js 24 and pnpm 10.28.

```bash
cp .env.example .env
pnpm install
docker compose up -d postgres redis
pnpm db:deploy
pnpm dev
```

`pnpm db:deploy` applies the PostGIS schema to the development database. The
Docker stack applies the same migrations automatically.

`pnpm dev` builds the shared packages once, then starts the package watchers,
API on port 3001, worker health server on port 3002, and Next.js on port 3000.
The API and worker load the root `.env`. Next.js loads its own
`apps/web/.env.local` if present and otherwise uses safe local defaults.

To run only one service:

```bash
pnpm dev:api
pnpm dev:web
pnpm dev:worker
```

The individual scripts assume `pnpm build:packages` has run at least once.

Run provider ingestion after Postgres and Redis are up:

```bash
pnpm ingest:run
pnpm ingest:health
```

FIRMS needs `FIRMS_MAP_KEY`. OpenStreetMap stays disabled until
`OSM_ENABLED=true` is set deliberately.

## Common commands

| Command                 | Purpose                                                  |
| ----------------------- | -------------------------------------------------------- |
| `pnpm dev`              | Build packages, then run all dev servers in parallel     |
| `pnpm build`            | Build every package and app in dependency order          |
| `pnpm typecheck`        | Build packages, then typecheck every workspace           |
| `pnpm test`             | Build packages, then run unit tests                      |
| `pnpm test:integration` | Run PostGIS, Redis, ingestion, and API integration tests |
| `pnpm test:e2e`         | Run the Compose gateway end-to-end contract test         |
| `pnpm ingest:run`       | Run all configured provider adapters                     |
| `pnpm ingest:health`    | Print persisted provider health                          |
| `pnpm db:deploy`        | Apply pending Prisma migrations                          |
| `pnpm db:migrate`       | Create or apply a development migration                  |
| `pnpm db:status`        | Show migration status                                    |
| `pnpm db:studio`        | Open Prisma Studio                                       |
| `pnpm lint`             | Biome lint and format check                              |
| `pnpm lint:fix`         | Apply safe Biome fixes                                   |
| `pnpm format`           | Format files with Biome                                  |
| `pnpm clean`            | Remove workspace build output                            |
| `pnpm infra:up`         | Start only Postgres and Redis                            |
| `pnpm db:psql`          | Open psql in the Postgres container                      |
| `pnpm redis:cli`        | Open redis-cli in the Redis container                    |
| `pnpm docker:up`        | Rebuild and start the full stack                         |
| `pnpm docker:logs`      | Follow logs from all containers                          |

## Configuration

Copy `.env.example` to `.env`. The API and worker validate the file at startup
and exit with a readable error listing every invalid variable. The web app
validates its environment in `instrumentation.ts` and on the first server
render.

Required variables for the API and worker:

- `DATABASE_URL`, a `postgres://` or `postgresql://` URL.
- `REDIS_URL`, a `redis://` or `rediss://` URL.

Everything else has a development default. See `docs/development.md` for the
full variable reference and for the difference between host ports and container
ports.

Do not commit `.env`. Use `.env.example` as the shared template.

## Health model

- `/health/live` reports process liveness only.
- `/health/ready` checks PostgreSQL connectivity, the PostGIS extension, and
  Redis PING. It returns `200` when all checks pass and `503` otherwise.
- The API also exposes `/health` as an alias for readiness.
- The worker exposes `/health/live` and `/health/ready` on port 3002.
- The web app exposes `/healthz` for liveness.
- Nginx exposes `/nginx-health`.

Compose uses readiness for API and worker healthchecks, web liveness for the
web healthcheck, and `/nginx-health` for Nginx. Startup order is enforced with
`depends_on` health conditions.

## Database and spatial layer

The database package defines three PostGIS-backed models: facilities,
administrative areas, and risk zones. Facilities use `geography(Point,4326)`;
polygon boundaries use `geometry(MultiPolygon,4326)`. Each spatial column has a
GiST index.

Spatial operations are exposed through `SpatialQueryService`:

- radius search for active facilities;
- nearest facility;
- administrative area intersection;
- risk-zone intersection.

All values are parameterized, and results are returned as typed GeoJSON feature
collections. See [Database and spatial layer](docs/database.md) for schema
details, commands, query examples, and integration test setup.

## Disaster API and frontend

The API exposes read-only endpoints for filtered events, filter facets, event
summaries, analytics, facilities, risk zones, administrative boundaries, and
radius analysis. The web app consumes them through `/api` and keeps loading,
empty, and error states visible. See [Disaster API](docs/api.md) for the full
contract.

The national map uses MapLibre GL JS with clustered event markers, a severity
weighted heatmap, facilities and polygon layers when records exist, hazard and
severity filters, a custom date window, a keyboard-accessible event index, an
event inspector, and a radius analysis panel. The analytics page combines live
event aggregates with the BNPB CKAN annual statistics series and provider
health. Both themes are supported.

The map basemap is OpenFreeMap (OpenStreetMap data). The worker copies the
MapLibre worker into `apps/web/public/maplibre` during `predev` and `prebuild`
so the worker URL is served with the correct type and does not depend on the
bundler's module-worker handling.

## Provider ingestion

Six adapters feed a shared normalization pipeline:

- BMKG earthquake bulletins;
- BNPB CKAN aggregate statistics;
- NASA FIRMS wildfire detections;
- USGS earthquakes;
- GDACS multi-hazard alerts;
- OpenStreetMap emergency facilities.

The pipeline provides schema validation, Redis response caching, retry with
exponential backoff, per-provider rate limiting, idempotent upserts, event
deduplication, ingestion run logs, and persisted provider health. No provider
response is invented; the verified contracts are in
[Provider verification](docs/providers.md).

See [Provider ingestion](docs/ingestion.md) for architecture, commands, and
operational limits.

## CI

`.github/workflows/ci.yml` runs three jobs:

1. **Quality:** installs with a frozen lockfile, then runs lint, typecheck,
   tests, and a full workspace build.
2. **Integration:** starts PostGIS and Redis service containers, applies
   migrations, and runs the database, ingestion, and API integration suites.
3. **Stack:** builds all Docker images, starts the Compose stack with
   `--wait`, probes the gateway, readiness, and provider health endpoints, runs
   the E2E contract suite, prints logs on failure, and always tears the stack
   down.

No secrets are required. The workflow runs on pushes to `main`, pull requests,
and manual dispatch.

## Scope

Implemented: workspace, services, shared packages, PostGIS schema and
migrations, GeoJSON serializers, spatial query services, provider adapters,
normalization, deduplication, Redis caching, ingestion logs, provider health,
read-only disaster API, analytics, map rendering, filtering, spatial analysis,
light and dark themes, gateway, environment validation, health checks, logging,
rate limiting, query timeouts, response caching, CI, production Compose
overrides, backup and restore scripts, and documentation.

Not implemented: scheduled ingestion, risk-zone and administrative boundary
import providers, write services, authentication, worker job consumers, metrics
and tracing, and built-in TLS. TLS terminates at the load balancer in front of
Nginx. See [Production readiness](docs/production-readiness.md) for the review
and residual risks. Risk-zone and administrative layers return honest empty
collections until those tables are populated. OSM facilities remain empty until
the adapter is enabled and a successful Overpass run is stored.

## Production

Use the production override so only the gateway is published:

```bash
docker compose -f compose.yaml -f compose.prod.yaml up -d --build
docker compose -f compose.yaml -f compose.prod.yaml ps -a
```

Terminate TLS in front of Nginx. Run the backup and restore drill before launch.
The operational runbooks are:

- [Operations and deployment](docs/operations.md)
- [Backup and recovery](docs/backup-recovery.md)
- [Troubleshooting](docs/troubleshooting.md)
- [Testing](docs/testing.md)
- [Production readiness review](docs/production-readiness.md)

## Documentation

- [Architecture](docs/architecture.md)
- [Disaster API](docs/api.md)
- [Database and spatial layer](docs/database.md)
- [Provider ingestion](docs/ingestion.md)
- [Provider verification](docs/providers.md)
- [Development workflow](docs/development.md)
- [Operations and deployment](docs/operations.md)
- [Backup and recovery](docs/backup-recovery.md)
- [Troubleshooting](docs/troubleshooting.md)
- [Testing](docs/testing.md)
- [Production readiness](docs/production-readiness.md)
- [Production-grade roadmap](docs/production-grade-plan.md)
- [Delivery gate report](docs/delivery-gate.md)
