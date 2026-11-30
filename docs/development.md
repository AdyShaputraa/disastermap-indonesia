# Development workflow

This guide covers day-to-day work in the DisasterMap Indonesia monorepo:
running services, changing configuration, adding code, testing, and debugging
the container stack.

## Prerequisites

| Tool    | Version            | Notes                                              |
| ------- | ------------------ | -------------------------------------------------- |
| Node.js | 24.x               | `.nvmrc` contains `24`                             |
| pnpm    | 10.28.0            | Pinned with `packageManager`                       |
| Docker  | 27 or newer        | Compose v2 required                                |
| Git     | any recent version | The repository is not initialized by this scaffold |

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
docker compose ps
```

The Compose file waits on healthchecks. A successful start shows every service
as `healthy`. Nginx is the browser entry point on port 8080.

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
pnpm dev
```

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

| Variable                         | Used by     | Default                 | Notes                                                 |
| -------------------------------- | ----------- | ----------------------- | ----------------------------------------------------- |
| `NODE_ENV`                       | all         | `development`           | Compose sets `production`                             |
| `LOG_LEVEL`                      | API, worker | `info`                  | pino levels, including `silent`                       |
| `SERVICE_VERSION`                | all         | `0.1.0`                 | Reported by health endpoints                          |
| `POSTGRES_USER`                  | Compose     | `disastermap`           | Database bootstrap only                               |
| `POSTGRES_PASSWORD`              | Compose     | `disastermap`           | Use a URL-safe value or set `DATABASE_URL` explicitly |
| `POSTGRES_DB`                    | Compose     | `disastermap`           | Database bootstrap only                               |
| `POSTGRES_PORT`                  | Compose     | `5432`                  | Host port                                             |
| `DATABASE_URL`                   | API, worker | required                | `postgres://` or `postgresql://`                      |
| `DATABASE_POOL_MAX`              | API, worker | `10`                    | Maximum pg pool size                                  |
| `DATABASE_CONNECTION_TIMEOUT_MS` | API, worker | `5000`                  | Connection timeout                                    |
| `REDIS_PORT`                     | Compose     | `6379`                  | Host port                                             |
| `REDIS_URL`                      | API, worker | required                | `redis://` or `rediss://`                             |
| `REDIS_KEY_PREFIX`               | API, worker | `disastermap`           | ioredis key prefix                                    |
| `API_PORT`                       | Compose     | `3001`                  | Host port only; container listens on 3001             |
| `CORS_ORIGINS`                   | API         | local origins           | Comma separated allowlist; `*` allows all             |
| `HEALTHCHECK_TIMEOUT_MS`         | API, worker | `2000`                  | Per-dependency check timeout                          |
| `WEB_PORT`                       | Compose     | `3000`                  | Host port only; container listens on 3000             |
| `INTERNAL_API_URL`               | Web         | `http://127.0.0.1:3001` | Compose uses `http://api:3001`                        |
| `NEXT_PUBLIC_API_BASE_URL`       | Web         | `/api`                  | Browser-facing API path                               |
| `NEXT_PUBLIC_APP_NAME`           | Web         | `DisasterMap Indonesia` | Reserved for product metadata                         |
| `WORKER_HEALTH_PORT`             | Compose     | `3002`                  | Host port only; container listens on 3002             |
| `HTTP_PORT`                      | Compose     | `8080`                  | Nginx host port                                       |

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

There is no domain schema or migration runner yet. The SQL in
`infra/postgres/init/` runs only when the Postgres volume is first created. It
is not a migration system.

Before adding a table:

1. Choose a migration tool. `node-pg-migrate` or Drizzle are reasonable
   options; pick one and keep SQL reviewable.
2. Add a one-shot `migrate` service to Compose using the API image or a dedicated
   image, and run it before `api` and `worker`.
3. Make migrations idempotent at the runner level, not by editing applied files.
4. Add an advisory lock so parallel deployments cannot migrate at the same time.
5. Add a migration check to CI once the first migration exists.

To reset local data and rerun init scripts:

```bash
docker compose down -v
docker compose up -d postgres
```

This deletes all local database and Redis data. It is safe only for development.

## Working with Redis

```bash
pnpm redis:cli
PING
KEYS disastermap:*
```

Redis uses append-only persistence in Compose. Keys written by the API and
worker are prefixed with `REDIS_KEY_PREFIX`. There is no queue library and no
job consumer yet. The worker currently owns its process boundary and health
server only.

When adding background jobs:

1. Add the queue library to `apps/worker`.
2. Reuse the configured Redis URL and key prefix.
3. Define queue names and job payload types in `@disastermap/shared`.
4. Register workers after the health server starts, so liveness does not depend
   on queue connectivity.
5. Close queue connections during graceful shutdown.
6. Add a queue depth or lag signal to readiness or metrics before production use.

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
4. Provide loading, empty, and error states. The existing status page uses
   `loading.tsx` and `error.tsx` as examples.
5. Run `pnpm --filter @disastermap/web build` before shipping.

There is no CSS framework. Global tokens and layout live in
`apps/web/src/app/globals.css`. Keep components small and styles local to the
design system in that file until a UI library is deliberately introduced.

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
```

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

Verify the gateway:

```bash
curl http://127.0.0.1:8480/health/ready
curl http://127.0.0.1:8480/api/v1/meta
curl http://127.0.0.1:8480/healthz
curl http://127.0.0.1:8480/nginx-health
curl http://127.0.0.1:8480/
```

The browser page should show all dependencies as reachable. If it shows an API
error, check `docker compose logs api web nginx`.

### Image details

The API and worker images contain production dependencies only. Root dev
dependencies such as TypeScript are absent from the runtime stage. Both run as
the `node` user, UID 1000. The web image contains the Next standalone server,
static chunks, and public files.

The API and worker Dockerfiles use filtered production installs rather than
`pnpm deploy`. This is intentional: pnpm 10 requires injected workspace
packages for deploy, which changes the local install layout and weakens the
source-and-watch workflow. See `docs/architecture.md` for the full rationale.

## CI

The GitHub Actions workflow has two jobs:

1. `quality` installs with a frozen lockfile and runs lint, typecheck, tests,
   and the full build.
2. `stack` builds all images, starts Compose with `--wait`, probes the gateway,
   and tears the stack down. Logs are printed when the probe fails.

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

### PostGIS is missing

Init scripts run only for an empty volume. For a disposable local setup:

```bash
docker compose down -v
docker compose up -d postgres
```

For a volume with data, install the extension manually as a superuser or add a
real migration. Do not delete data to fix an environment issue without checking
first.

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

### The status page reports the API is unreachable

Verify the web container's `INTERNAL_API_URL`. Inside Compose it must be
`http://api:3001`, not `http://localhost:3001`. For host development the default
is `http://127.0.0.1:3001`.

### Next warns that `next start` does not work with standalone output

The package script no longer uses `next start`. Use:

```bash
pnpm --filter @disastermap/web build
pnpm --filter @disastermap/web start
```

The start script runs the standalone server and expects the postbuild asset copy
to have completed.

### pnpm reports ignored build scripts

The root manifest allows the required `esbuild` and `sharp` build scripts. If a
new dependency needs a postinstall step, add it to `pnpm.onlyBuiltDependencies`
in the root `package.json` after reviewing what the script does.

## Verification record

The scaffold was verified on 2026-11-30 with the following results.

Host tooling:

- Node `24.22.1`, pnpm `10.28.0`, Docker `27.2.0`, Compose `2.29.2`.
- `pnpm install` completed and produced a lockfile.
- `pnpm lint` passed with Biome.
- `pnpm typecheck` passed for all eight code projects.
- `pnpm test` passed 33 tests across config, shared, database, redis, API, and
  worker.
- `pnpm build` produced the Next standalone build and the compiled API, worker,
  and package output.

Runtime:

- PostgreSQL reported `17.11`; PostGIS reported `3.6` with GEOS and PROJ.
- API liveness, readiness, and `/api/v1/meta` returned `200` on the host.
- Worker readiness returned `200` on the host.
- The standalone Next server returned `200` for `/healthz`, rendered the
  readiness report, and served its CSS chunk.
- All three Docker images built successfully.
- `docker compose up -d --wait` reported every service healthy.
- Through Nginx: status page `200`, `/api/v1/meta` `200`, `/health/ready` `200`,
  `/healthz` `200`, and `/nginx-health` `200`.
- Nginx configuration passed `nginx -t`.
- API and worker containers ran as `production`, UID `1000`; TypeScript was
  absent from the API runtime.
- Security headers appeared once and Nginx forwarded a request ID.

The verification run used host ports 3400, 3401, 3402, and 8480 because ports
3000 and 3001 were occupied by unrelated processes on the verification machine.
The repository defaults remain 3000, 3001, 3002, and 8080.
