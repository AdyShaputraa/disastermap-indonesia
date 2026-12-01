# Operations and deployment

This runbook covers deploying DisasterMap Indonesia, operating it, upgrading it,
and the checks that must pass before and after a release. Recovery procedures are
in [Backup and recovery](backup-recovery.md). Symptom-driven fixes are in
[Troubleshooting](troubleshooting.md).

## Deployment model

The supported production topology is a single host or a small VM group running
Docker Compose:

```text
Internet
   |
   v
TLS terminator (load balancer, Caddy, Traefik, or managed ingress)
   |
   v
Nginx gateway :80 (published as HTTP_PORT, default 8080 on the host)
   |-- /            -> web:3000 (Next.js standalone)
   |-- /api/        -> api:3001 (Express, read-only)
   |-- /health/     -> api:3001
   |-- /providers   -> worker:3002
   |-- /healthz     -> web:3000
   |
   +--> postgres:5432 (PostGIS)  [internal only]
   +--> redis:6379               [internal only]
```

`compose.yaml` is the development stack. `compose.prod.yaml` removes the host
publish for PostgreSQL, Redis, the API, the worker, and the web server. Only the
gateway is reachable from outside the Compose network.

TLS is deliberately not built into the repository. Put a TLS terminator in front
of the gateway, forward `X-Forwarded-Proto`, and keep the gateway on a private
interface. HSTS is emitted by both the web app and Nginx; browsers ignore it over
plain HTTP.

## Prerequisites

| Requirement   | Minimum                                                         |
| ------------- | --------------------------------------------------------------- |
| Docker Engine | 27 or newer                                                     |
| Compose       | v2.24 or newer (needed for `!reset` in the production override) |
| CPU           | 2 vCPU for a small deployment, 4 vCPU recommended               |
| Memory        | 4 GB, 8 GB recommended                                          |
| Disk          | 20 GB SSD plus backup capacity                                  |
| TLS           | Certificate and a terminator in front of Nginx                  |
| Backups       | Off-host object storage or a separate backup host               |

Operational scripts in `infra/backup` and `infra/scripts` are Bash. Run them on a
Linux host, in WSL, or in Git Bash on Windows.

## Production environment

Copy `.env.example` to a protected environment file and change every value that
matters. The file must not be committed.

Required decisions:

| Variable                        | Production guidance                                                                   |
| ------------------------------- | ------------------------------------------------------------------------------------- |
| `POSTGRES_USER`                 | Dedicated role, not the image default.                                                |
| `POSTGRES_PASSWORD`             | Long random value, supplied from a secret manager.                                    |
| `POSTGRES_DB`                   | Explicit database name.                                                               |
| `DATABASE_URL`                  | Only needed by host-side processes; Compose builds the container URL.                 |
| `DATABASE_POOL_MAX`             | Start at 10 per API/worker replica. Keep `replicas * pool <= max_connections - 10`.   |
| `DATABASE_STATEMENT_TIMEOUT_MS` | 15000 is a safe cap for interactive reads. Lower it for stricter isolation.           |
| `CORS_ORIGINS`                  | The exact public origin, for example `https://disastermap.example`. Never `*`.        |
| `API_RATE_LIMIT_MAX`            | Per-client requests per window. 300 per 60 s is the default.                          |
| `HTTP_PORT`                     | Host port for the gateway. Bind it to a private interface if a load balancer is used. |
| `LOG_LEVEL`                     | `info` in production; `debug` only for a bounded incident window.                     |
| `NEXT_PUBLIC_APP_NAME`          | Public product name.                                                                  |

`TRUST_PROXY=true` is set for the API in Compose because requests arrive through
Nginx. It means "trust one proxy hop". Use a number for a longer trusted chain,
or `false` when clients connect directly. Nginx overwrites client-supplied
`X-Forwarded-For` with `$remote_addr`; if a TLS terminator sits in front, configure
`set_real_ip_from` and `real_ip_header` so `$remote_addr` is the real client. If
the API port is ever published directly, a client can spoof the forwarded address
and influence logging and the per-IP rate limit. The production override prevents
that by not publishing the port.

## First deployment

```bash
# 1. Build and start. The one-shot migrate service applies pending migrations.
bash infra/scripts/wait-for-stack.sh --build

# 2. Confirm migrations succeeded and every long-running service is healthy.
docker compose -f compose.yaml -f compose.prod.yaml ps -a

# 3. Probe through the gateway (replace the host and port).
curl -fsS http://127.0.0.1:8080/nginx-health
curl -fsS http://127.0.0.1:8080/health/ready
curl -fsS http://127.0.0.1:8080/api/v1/meta
curl -fsS http://127.0.0.1:8080/healthz
curl -fsS http://127.0.0.1:8080/providers
curl -fsS http://127.0.0.1:8080/ >/dev/null
curl -fsS http://127.0.0.1:8080/analytics >/dev/null

# 4. Run the end-to-end contract check.
E2E_BASE_URL=http://127.0.0.1:8080 pnpm test:e2e
```

The `migrate` container must exit with code 0. The API and worker wait for it and
do not start if a migration fails.

## Release procedure

1. **Before the release.** Run the quality gate locally or in CI:
   `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm test:integration`, and
   `pnpm build`. Validate the production Compose merge:
   `docker compose -f compose.yaml -f compose.prod.yaml config --quiet`.
2. **Back up.** Run `./infra/backup/backup-postgres.sh` and verify it. Do this
   before every migration, not only before major releases.
3. **Build images.** `docker compose -f compose.yaml -f compose.prod.yaml build`.
4. **Apply migrations.** `docker compose -f compose.yaml -f compose.prod.yaml run --rm migrate`.
   Migrations are forward-only in normal operation. Review the SQL first; adding
   an index on a large table can take time and should be scheduled deliberately.
5. **Roll the stateless services.** Recreate the API, worker, and web one at a time:
   `docker compose ... up -d --no-deps api`, then `worker`, then `web`. Nginx keeps
   serving cached responses while the API restarts.
6. **Verify.** Run the probes above and `pnpm test:e2e`. Watch the 5xx rate and
   readiness for at least one traffic cycle.
7. **Record the release.** Note the image tag or commit, migration version, backup
   file, operator, and time.

A single-host Compose deployment restarts containers in place, so expect a short
per-service interruption. For zero downtime, run two API replicas behind Nginx or
put the stack behind a load balancer that drains connections before replacement.

## Scaling

- **API.** Stateless. Add replicas, but remember the in-process rate limiter is per
  replica; the Nginx edge limit remains the global budget. Update the Nginx upstream
  when using multiple API containers, or place the API behind a load balancer.
- **Worker.** The worker currently exposes health only. It can be scaled, but
  ingestion is a separate CLI process.
- **PostgreSQL.** Scale vertically first. Watch connection count and slow queries.
  Keep `DATABASE_POOL_MAX * replicas` below `max_connections`; leave headroom for
  migrations, health checks, and operators.
- **Redis.** Used for ingestion response caching only. Persistence is disabled and
  it is safe to lose on restart because cached provider responses are regenerated.
  Set `maxmemory` and an LRU policy in managed Redis as well.
- **Nginx.** The API micro-cache is local to the gateway. With multiple gateways,
  each has its own cache. This is acceptable for a 15-second read cache.

## Resource limits

`compose.yaml` applies:

| Service  | Memory | CPUs | PIDs | Notes                                         |
| -------- | ------ | ---- | ---- | --------------------------------------------- |
| postgres | 1 GB   | 2.0  | 512  | 256 MB shared memory                          |
| redis    | 384 MB | 1.0  | 128  | 256 MB maxmemory, allkeys-lru, no persistence |
| api      | 512 MB | 1.0  | 256  | Read-only root, /tmp tmpfs, 384 MB heap       |
| worker   | 512 MB | 1.0  | 256  | Read-only root, /tmp tmpfs, 384 MB heap       |
| web      | 768 MB | 1.0  | 256  | 512 MB heap                                   |
| nginx    | 192 MB | 1.0  | 128  | 512 MB disk cache in a named volume           |

Raise limits for larger datasets rather than disabling them. If the API is
OOM-killed, the container exits with code 137; the kernel log and
`docker inspect` show the limit that was hit.

## Security operations

- Publish only the gateway. Use `compose.prod.yaml`.
- Bind the gateway to loopback (for example `HTTP_PORT=127.0.0.1:8080`) when a
  local TLS terminator proxies it.
- Terminate TLS before Nginx; redirect HTTP to HTTPS at the terminator.
- Keep `CORS_ORIGINS` on an exact allowlist.
- Nginx overwrites client-supplied `X-Forwarded-For` with `$remote_addr`. If a
  load balancer sits in front, configure `set_real_ip_from` and `real_ip_header`
  so the real client address reaches the rate limiter and logs.
- Rotate the database password through the secret manager and restart the API,
  worker, and migration job together.
- Treat `.env` and backup files as secrets. Encrypt backups at rest.
- Apply host and image updates on a schedule. Rebuild the images from the reviewed
  lockfile instead of patching a running container.
- Review the CSP in `apps/web/next.config.ts` when adding a new external map,
  analytics, or font host. The current allowlist is the app origin plus
  OpenFreeMap tiles.
- The API is read-only and has no authentication. Do not add write endpoints
  without an authorization design.

## Logs and health

```bash
# Follow all logs.
docker compose -f compose.yaml -f compose.prod.yaml logs -f --tail=200

# One service.
docker compose -f compose.yaml -f compose.prod.yaml logs -f api

# Container and health state.
docker compose -f compose.yaml -f compose.prod.yaml ps
docker inspect --format '{{.State.Health.Status}}' disastermap-api-1
```

The API logs JSON with `requestId`, method, path, status, and response time. Nginx
access logs include the same request ID as `request_id=` and the cache status as
`cache=`. Use the ID to follow one request across the gateway and API.

Health endpoints:

- `GET /health/live`: process liveness only.
- `GET /health/ready`: PostgreSQL, PostGIS, and Redis, returning 503 when any is down.
- `GET /health`: alias for readiness.
- `GET /healthz`: web liveness.
- `GET /providers`: persisted provider health from the worker.
- `GET /nginx-health`: gateway liveness.

Suggested alerts:

| Signal                      | Warning             | Critical            |
| --------------------------- | ------------------- | ------------------- |
| API readiness               | 2 failures in 5 min | 5 failures in 5 min |
| API 5xx ratio               | > 1% for 10 min     | > 5% for 5 min      |
| API p95 latency             | > 750 ms for 10 min | > 2 s for 5 min     |
| Gateway 429 ratio           | > 1% for 15 min     | > 10% for 5 min     |
| PostgreSQL connections      | > 80% of max        | > 95% of max        |
| Disk free                   | < 20%               | < 10%               |
| Backup age                  | > 26 hours          | > 48 hours          |
| Provider health `unhealthy` | 3 consecutive runs  | 6 consecutive runs  |
| Container restarts          | 2 in 1 hour         | 5 in 1 hour         |

No metrics exporter is shipped yet. Add Prometheus or OpenTelemetry before relying
on these thresholds, and see [Production readiness](production-readiness.md).

## Routine maintenance

Daily:

- Confirm readiness and provider health.
- Confirm the latest backup exists, has a checksum, and is copied off-host.
- Review API 5xx and 429 rates.

Weekly:

- Review slow queries and autovacuum activity.
- Check disk growth and cache hit ratio.
- Review container restarts and OOM kills.

Monthly:

- Run `infra/backup/verify-backup.sh` against the latest backup.
- Apply dependency and base image updates through the normal release procedure.
- Rotate logs and confirm retention.

Quarterly:

- Run a full restore into a scratch database and execute the API smoke tests.
- Review the CSP, CORS allowlist, exposed ports, and secret access.
- Re-run this production-readiness review against the current commit.

## Rollback

1. Stop the rollout and keep the current data.
2. Deploy the previous image tag with the same Compose files.
3. Do not run `prisma migrate reset`. Prisma migrations are forward-only. If a
   migration is not backward compatible, restore the pre-release backup instead of
   attempting a down migration.
4. Verify readiness, the E2E suite, and the affected data path.
5. Record the incident and the rollback in the release log.

## Disaster scenarios

| Scenario                | Action                                                                                        |
| ----------------------- | --------------------------------------------------------------------------------------------- |
| Single container crash  | Compose restarts it. Check logs and health; replace the host if it repeats.                   |
| Host loss               | Provision a new host, restore the latest backup, deploy the same image tag, run E2E.          |
| Corrupt migration       | Stop writers, restore the pre-migration backup, fix the migration, and redeploy.              |
| Data corruption         | Freeze ingestion, restore to a scratch database, validate, then perform the in-place restore. |
| Provider outage         | The provider is marked unhealthy; other providers continue. Ingest manually after recovery.   |
| Redis loss              | Ingestion cache is cold; ingestion continues. No event data is lost.                          |
| Disk full               | Stop ingestion, prune old logs and caches, expand the volume, and verify PostgreSQL recovery. |
| Compromised credentials | Rotate database, Redis, and provider keys, restart services, and review access logs.          |
