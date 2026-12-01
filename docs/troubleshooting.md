# Troubleshooting

Symptom-driven checks for the API, worker, web app, ingestion, PostgreSQL, Redis,
Docker, and the gateway. Start with the health endpoints and the request ID; most
incidents are visible in one of them.

## First five checks

```bash
docker compose -f compose.yaml -f compose.prod.yaml ps -a
docker compose -f compose.yaml -f compose.prod.yaml logs --tail=200 api web worker nginx
curl -fsS http://127.0.0.1:8080/health/ready
curl -fsS http://127.0.0.1:8080/api/v1/meta
curl -fsS http://127.0.0.1:8080/providers
```

The readiness body names the failing dependency. The gateway adds `request_id=`
to its access log; the API returns the same value in `x-request-id`. Use it to
follow one request across both logs.

## The gateway returns 502, 503, or 504

Nginx returns JSON `upstream_unavailable` for a proxy failure. Check:

```bash
docker compose ps
docker compose logs --tail=200 nginx api web worker
curl -fsS http://127.0.0.1:3001/health/ready   # direct API, if published
curl -fsS http://127.0.0.1:3002/health/ready   # direct worker, if published
```

- `502`: the upstream refused the connection or crashed. Check restart counts and
  the container logs for an OOM kill or a failed start.
- `503`: readiness is failing. Check the dependency named in the body.
- `504`: the upstream exceeded `proxy_read_timeout` (60 s). Check PostgreSQL for a
  long-running query and the API logs for a timeout.

Nginx resolves `api`, `web`, and `worker` through Docker DNS at request time. A
renamed service or a container on a different network produces 502s even when
the process is healthy.

## API readiness returns 503

```bash
curl -s http://127.0.0.1:3001/health/ready | jq
docker compose exec postgres pg_isready -U disastermap -d disastermap
docker compose exec redis redis-cli ping
docker compose exec postgres psql -U disastermap -d disastermap -c "SELECT postgis_version();"
```

| `checks` entry down | Likely cause                                                    |
| ------------------- | --------------------------------------------------------------- |
| `database`          | PostgreSQL stopped, wrong password, wrong host, pool exhausted. |
| `postgis`           | Extension missing or migration role lacked privileges.          |
| `redis`             | Redis stopped, wrong URL, or `maxmemory` eviction storm.        |

A 503 from a single dependency does not mean the process is dead. Liveness
(`/health/live`) is independent, so a database outage removes the API from
rotation without causing a restart loop.

## Requests return 429

The API and Nginx both limit requests.

- API headers: `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`.
- Nginx returns a JSON `rate_limited` body with `Retry-After: 1` when its
  `limit_req` fires. The API returns `rate_limited` with its own reset window.
- Health endpoints are exempt from the API limiter.

Check for a single client or a missing proxy configuration:

```bash
docker compose logs --tail=200 api | grep -i "rate"
docker compose logs --tail=200 nginx | grep " 429 "
```

If a legitimate client is behind a NAT and shares an IP, raise
`API_RATE_LIMIT_MAX` and `API_RATE_LIMIT_WINDOW_MS`, or move to an authenticated
per-key budget. Do not disable the limiter in production.

## API is slow or times out

1. Look for `canceling statement due to statement timeout` in the API logs.
   `DATABASE_STATEMENT_TIMEOUT_MS` defaults to 15 s.
2. Inspect active queries:

```sql
SELECT pid, now() - query_start AS age, state, wait_event_type, wait_event, left(query, 160)
FROM pg_stat_activity
WHERE datname = current_database()
ORDER BY age DESC
LIMIT 10;
```

3. Check connection usage. If the pool is exhausted, requests queue until the
   connection timeout:

```sql
SELECT count(*), state FROM pg_stat_activity
WHERE datname = current_database() GROUP BY state;
SHOW max_connections;
```

4. Verify the query plan uses the intended index:

```sql
SET enable_seqscan = off;
EXPLAIN (ANALYZE, BUFFERS)
SELECT count(*) FROM ingested_events e
WHERE ST_DWithin(e.location::geography,
  ST_SetSRID(ST_MakePoint(106.8272, -6.1754), 4326)::geography, 50000);
```

The plan should mention `ingested_events_location_geography_gist`. If it does
not, confirm the latest migration is applied and run `ANALYZE`.

5. Check cache effectiveness. `X-Cache-Status` is `MISS`, `HIT`, `BYPASS`,
   `STALE`, or `UPDATING`. A low hit rate with repeat traffic usually means clients
   send `Cache-Control: no-cache` or the URL varies unnecessarily.

6. The daily analytics series scans the filtered event set. At very large volumes,
   replace it with a materialized daily aggregate. See
   [Production readiness](production-readiness.md).

## The API or worker container exits with code 137

Code 137 means the kernel killed the process, usually for exceeding the Compose
memory limit.

```bash
docker inspect --format '{{.State.OOMKilled}} {{.State.ExitCode}}' <container>
docker stats --no-stream
```

Raise `mem_limit` for the affected service and its `NODE_OPTIONS` heap cap
together. Do not raise the heap above the container limit; leave room for native
memory, buffers, and the runtime.

## PostgreSQL is slow or refuses connections

- `FATAL: sorry, too many clients already`: reduce `DATABASE_POOL_MAX`, reduce
  replicas, or raise `max_connections` with a restart. Keep the sum below the
  server limit.
- Bloat or stale statistics: run `ANALYZE` on the affected table. Check
  `pg_stat_user_tables` for dead tuples and long-running autovacuum.
- Disk full: PostgreSQL stops accepting writes. Free space, then check
  `pg_wal` and the volume. Do not delete files from `pg_wal` manually.
- A migration holds a lock: query `pg_locks` and `pg_stat_activity`; do not kill
  a migration unless you are prepared to restore the pre-migration backup.

Useful statements:

```sql
SELECT relname, n_live_tup, n_dead_tup, last_autovacuum, last_autoanalyze
FROM pg_stat_user_tables ORDER BY n_dead_tup DESC LIMIT 10;

SELECT * FROM pg_stat_activity WHERE wait_event_type = 'Lock';
```

## Migrations fail

```bash
docker compose logs migrate
pnpm db:status
docker compose exec postgres psql -U disastermap -d disastermap -c "SELECT postgis_version();"
```

- `extension "postgis" is not available`: the image is not the PostGIS image, or
  the extension package is missing.
- `permission denied to create extension`: the migration role is not a superuser.
  Either grant the required privileges or run the extension creation as an
  administrator before the migration.
- `pg_trgm` missing: apply the performance migration. The Compose image includes
  the contrib extensions.
- A partially applied migration: Prisma records it as failed. Restore the
  pre-migration backup, fix the SQL, and redeploy. Do not edit an applied
  migration.

## Provider ingestion fails or is stale

```bash
pnpm ingest:health
pnpm ingest:run bmkg
docker compose exec postgres psql -U disastermap -d disastermap \
  -c "SELECT provider, status, error_message, failed, started_at FROM ingestion_runs ORDER BY started_at DESC LIMIT 10;"
```

- `Provider is not configured`: NASA FIRMS needs `FIRMS_MAP_KEY`; OpenStreetMap
  needs `OSM_ENABLED=true`.
- HTTP 429 or 5xx: the retry policy backs off and respects `Retry-After`. Repeated
  failures mark the provider `unhealthy`.
- Schema errors: a provider changed its response. Check
  [Provider verification](providers.md) and update the adapter schema.
- No new events: USGS and GDACS apply the lookback window. BMKG publishes current
  bulletins only. A zero count is not necessarily a failure.
- `unconfigured` is not a failure. The CLI exits 0 for unconfigured providers but
  exits 1 if a configured provider run fails.

The worker exposes persisted health at `/providers`. If it is empty, run ingestion
at least once; the worker does not ingest on its own.

## The map loads but shows no events

1. Check the API response:

```bash
curl -s "http://127.0.0.1:8080/api/v1/events?limit=1" | jq '.meta'
curl -s "http://127.0.0.1:8080/api/v1/events/filters" | jq '.range'
```

2. If `range.total` is 0, the database is empty. Run ingestion.
3. If the total is non-zero but the filtered total is 0, the date preset, hazard,
   severity, or provider filter excludes everything. Clear the filters.
4. If the browser console reports a CSP violation, add the missing host to
   `apps/web/next.config.ts` under `contentSecurityPolicy` and rebuild the web
   image. The current allowlist is the app origin plus OpenFreeMap.
5. If the basemap fails but the event list works, the browser cannot reach the
   tile host or the MapLibre worker. Confirm `/maplibre/maplibre-gl-worker.mjs`
   is served with a JavaScript content type.

## The web app returns 500 or a blank page

```bash
docker compose logs --tail=200 web
curl -fsS http://127.0.0.1:8080/healthz
```

- `INTERNAL_API_URL` must be `http://api:3001` inside Compose, not
  `http://localhost:3001`.
- A standalone build requires the copied `public` and `.next/static` assets. Check
  `apps/web/scripts/prepare-standalone.mjs` ran during the image build.
- A missing environment variable fails validation at startup. The log names the
  variable.

## Redis is unhealthy or full

```bash
docker compose exec redis redis-cli ping
docker compose exec redis redis-cli info memory
docker compose exec redis redis-cli info persistence
```

Redis is an ephemeral cache. `maxmemory` is 256 MB with `allkeys-lru`, so
eviction is expected under pressure, and a restart starts empty by design. If
`used_memory` sits at the limit and ingestion cache hit rate is low, raise the
limit or lower the cache TTL. Never make the API depend on a cache hit for
correctness.

## Backup or restore fails

- `pg_dump: error: connection to server failed`: the Compose stack is not running,
  or the service name is wrong. Start `postgres` first.
- `pg_restore: error: could not execute query: ERROR: role ... does not exist`:
  restore the globals dump or use `--no-owner --no-privileges`.
- `database is being accessed by other users`: stop the API, worker, and web, then
  terminate sessions before an in-place restore.
- Checksum mismatch: discard the file and use an older verified backup. Do not
  attempt to repair a truncated archive.
- Restore succeeds but readiness fails: re-run the migrations, then check PostGIS
  and `pg_trgm`. A dump from an older release may not contain the latest indexes.

See [Backup and recovery](backup-recovery.md) for the full procedure.

## Docker and host issues

- **Port already in use**: change `HTTP_PORT`, `API_PORT`, `WEB_PORT`,
  `WORKER_HEALTH_PORT`, `POSTGRES_PORT`, or `REDIS_PORT` in `.env`. Container
  ports stay fixed.
- **Disk pressure**: `docker system df`, `docker image prune`, and rotate the
  container logs. Compose caps logs at 10 MB × 3 files per service.
- **Clock skew**: all containers run UTC. Provider timestamps are normalized to
  UTC. Check the host NTP client if event times look wrong.
- **DNS**: Compose uses the `disastermap` network and Docker's embedded DNS.
  Nginx resolves upstream names per request through `127.0.0.11`.
- **Production override ignored**: use
  `docker compose -f compose.yaml -f compose.prod.yaml ...` for every command.
  Plain `docker compose up` publishes internal ports.

## Escalation data to collect

Before opening an incident or asking for help, collect:

```bash
docker compose -f compose.yaml -f compose.prod.yaml ps -a
docker compose -f compose.yaml -f compose.prod.yaml logs --no-color --tail=500 > /tmp/stack.log
curl -s http://127.0.0.1:8080/health/ready > /tmp/readiness.json
curl -s http://127.0.0.1:8080/providers > /tmp/providers.json
docker stats --no-stream > /tmp/stats.txt
docker compose exec postgres psql -U disastermap -d disastermap \
  -c "SELECT version();" -c "SELECT postgis_version();" \
  -c "SELECT count(*) FROM ingested_events;" > /tmp/db.txt
```

Include the failing request ID, the affected URL, the time window in UTC, the
latest migration, and the last known good backup. Redact secrets and personal data
before sharing logs.
