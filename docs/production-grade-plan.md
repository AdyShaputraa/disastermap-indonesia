# Production-grade roadmap

Status: planning. Date: 2026-12-01. This document turns the residual risks in
[Production readiness](production-readiness.md) into a phased plan for operating
DisasterMap Indonesia as a production service, not only a working application.

The codebase already contains the read API, PostGIS schema, ingestion pipeline,
map, analytics, rate limiting, query timeouts, production Compose override,
backup scripts, unit tests, integration tests, and E2E checks. This plan covers the
work that remains outside that codebase: edge security, identity, observability,
durability, release engineering, test depth, and launch operations.

## How to read this plan

Each phase has:

- **Outcome:** the production capability that exists at the end.
- **Work:** concrete changes, infrastructure, and documents.
- **Deliverables:** files, dashboards, pipelines, or reports that prove the work.
- **Exit gate:** measurable checks. A phase is not complete until the gate passes.
- **Estimate:** engineer-weeks for the named roles, not calendar time.

Estimates assume one backend/platform engineer, one frontend engineer at part
time, one SRE at part time, and a security reviewer for the security phases.
Adjust them after Phase 0. Do not start Phase 5 before Phase 3; performance work
without a restore path is not production work.

## Current baseline

| Capability                                         | Status   | Evidence                                                                   |
| -------------------------------------------------- | -------- | -------------------------------------------------------------------------- |
| Read-only disaster API                             | Done     | `apps/api`, `docs/api.md`                                                  |
| PostGIS schema, migrations, spatial queries        | Done     | `packages/database`, migration `20261201100000`                            |
| Ingestion adapters, normalization, deduplication   | Done     | `packages/ingest`, `docs/ingestion.md`                                     |
| Map, analytics, filters, inspector                 | Done     | `apps/web`, screenshot in README                                           |
| Rate limiting, statement timeouts, cache headers   | Done     | API middleware, Nginx, integration tests                                   |
| Production Compose isolation and resource limits   | Done     | `compose.prod.yaml`, `compose.yaml`                                        |
| Backup, restore, verification scripts              | Done     | `infra/backup`, `docs/backup-recovery.md`                                  |
| Unit, integration, E2E tests                       | Done     | 108 unit, 34 integration, 14 E2E checks                                    |
| Deployment, backup, recovery, troubleshooting docs | Done     | `docs/operations.md`, `docs/backup-recovery.md`, `docs/troubleshooting.md` |
| TLS and edge security                              | Not done | External terminator required                                               |
| Authentication and privileged access               | Not done | Public read-only surface by design                                         |
| Metrics, tracing, log aggregation, alerting        | Not done | Logs and health endpoints only                                             |
| Automated backups, PITR, restore drills            | Partial  | Scripts exist; scheduling and WAL archiving do not                         |
| Scheduled ingestion                                | Not done | CLI plus external scheduler                                                |
| Distributed rate limiting                          | Partial  | Per-replica API counter plus Nginx edge                                    |
| Supply-chain scanning and SBOM                     | Not done | No audit/image scan in CI                                                  |
| Browser-driven UI E2E, coverage threshold          | Not done | HTTP E2E and unit tests only                                               |
| Viewport map fetching and large-dataset scaling    | Partial  | 5000-feature cap, no bbox-driven map requests                              |

## Target production definition

These targets are the contract for "production-grade". Change them in Phase 0 if
the product owner chooses different numbers.

| Area                     | Target                                                             |
| ------------------------ | ------------------------------------------------------------------ |
| Availability SLO         | 99.9% monthly for the public map and read API                      |
| API latency SLO          | p95 under 500 ms, p99 under 1.5 s at the agreed peak load          |
| Error budget             | 0.1% monthly; burn alerts at 2% and 5% budget consumption per hour |
| Event freshness          | Provider data visible within 2 hours of publication                |
| Recovery point objective | 5 minutes with PITR; 24 hours without it                           |
| Recovery time objective  | 1 hour for a single-host failure; 4 hours for region loss          |
| Backup verification      | 100% of scheduled backups have a checksum and archive check        |
| Restore drill            | Monthly scratch restore; quarterly full restore                    |
| Security                 | TLS 1.2+, no critical or high findings open at launch              |
| Dependency policy        | No known critical vulnerability older than 7 days                  |
| Change failure rate      | Below 15%; rollback under 15 minutes                               |
| Capacity headroom        | 2x current peak at launch, 10x documented growth plan              |

## Phase overview

| Phase | Outcome                                                          | Estimate               | Depends on |
| ----- | ---------------------------------------------------------------- | ---------------------- | ---------- |
| 0     | Decisions, environments, ownership, and SLOs fixed               | 0.5-1 engineer-week    | None       |
| 1     | TLS, edge protection, secrets, and privileged access             | 1.5-2 engineer-weeks   | 0          |
| 2     | Metrics, traces, log aggregation, dashboards, and alerts         | 1.5-2 engineer-weeks   | 0, 1       |
| 3     | Durable data, automated backups, PITR, and restore drills        | 1.5-2.5 engineer-weeks | 0          |
| 4     | Scheduled ingestion, provider reliability, and data quality      | 2-3 engineer-weeks     | 3          |
| 5     | Load testing, capacity, map scaling, and database growth         | 2-4 engineer-weeks     | 2, 3       |
| 6     | Application security, supply chain, and penetration testing      | 2-3 engineer-weeks     | 1, 2       |
| 7     | CI/CD, zero-downtime releases, rollback, and chaos checks        | 1.5-2.5 engineer-weeks | 3, 5, 6    |
| 8     | Browser E2E, coverage gates, accessibility, and launch readiness | 1-2 engineer-weeks     | 5, 7       |
| 9     | Launch, on-call, game day, and hypercare                         | 0.5-1 engineer-week    | 1-8        |

Total: roughly 14-22 engineer-weeks. With two engineers working in parallel on
independent phases, expect 7-11 calendar weeks plus external lead time for managed
services, certificates, and a penetration test.

## Phase 0: Decisions, environments, and ownership

### Outcome

Everyone agrees on what production means, who owns it, and where it runs. No
infrastructure is built until the SLOs, environments, and data policy are written
down.

### Work

1. Confirm the deployment target: single VM with Compose, multiple VMs behind a
   load balancer, or a container platform. The current repository supports the
   first two; Kubernetes requires an owned deployment model.
2. Create three environments: development, staging, and production. Separate
   databases, Redis instances, credentials, and provider keys.
3. Approve the SLO, RPO, RTO, and capacity targets in this document.
4. Assign owners: platform, API, frontend, data/ingestion, security, on-call,
   product, and communications.
5. Write a one-page threat model: public read surface, provider endpoints,
   administrator access, database, cache, backups, and supply chain.
6. Classify data: public event data, provider raw payloads, operational logs,
   secrets, and any future personal data. Define retention for each.
7. Inventory secrets and decide the secret manager (Vault, AWS Secrets Manager,
   GCP Secret Manager, Azure Key Vault, or SOPS with age).
8. Define the release policy: code review, migration review, staging soak,
   production change window, rollback owner, and incident severity levels.
9. Create a risk register with owner, likelihood, impact, mitigation, and review
   date for every residual item in the production-readiness report.
10. Decide whether public consumers need API keys or whether anonymous access
    with edge rate limiting remains the product contract.

### Deliverables

- `docs/slo.md` or an approved section in this plan with signed targets.
- Environment matrix and secret inventory, stored outside git if sensitive.
- RACI table and on-call rotation.
- Threat model and data classification note.
- Risk register with review dates.
- Decision record for deployment target, identity model, and managed versus
  self-hosted PostgreSQL/Redis.

### Exit gate

- SLO, RPO, RTO, and capacity targets are approved by the product owner.
- Staging and production have separate credentials and data stores.
- Every residual risk has an owner and target phase.
- No production deployment starts before this gate.

## Phase 1: Edge security, TLS, secrets, and privileged access

### Outcome

The only public entry point is a TLS-terminating edge. Internal services are not
reachable from the internet. Secrets are not stored in a checked-out `.env`.
Administrative surfaces require explicit access.

### Work

1. Provision TLS at a load balancer, Caddy, Traefik, or managed ingress. Redirect
   HTTP to HTTPS. Keep the Nginx gateway private or loopback-bound.
2. Set HSTS after the certificate and redirects are proven. Decide whether
   `includeSubDomains` and preload are appropriate.
3. Configure `set_real_ip_from` and `real_ip_header` for the trusted edge so
   Nginx, the API limiter, and logs see the real client address. Never trust
   arbitrary `X-Forwarded-For`.
4. Add WAF or edge rules for obvious abuse: request size, method allowlist,
   scanner paths, and rate limits. Keep health endpoints private.
5. Move `.env` values into the secret manager. Inject them at deploy time. Add
   secret scanning to CI and pre-commit.
6. Rotate the PostgreSQL password and provider keys once the manager is live.
7. Put `/providers` and any future admin or write route behind authentication and
   network policy. Keep the public read API anonymous unless the product requires
   API keys.
8. Decide whether to issue API keys for consumers. If yes, add key hashing,
   per-key quotas, revocation, and audit logs. Do not put raw keys in logs.
9. Restrict egress from the API and worker to the database, Redis, provider
   hosts, and the telemetry collector.
10. Configure CORS to the exact public origin, not `*`, in production.

### Deliverables

- TLS certificate automation and renewal runbook.
- Edge configuration and `real_ip` settings committed as infrastructure code.
- Secret manager integration and rotation runbook.
- Authentication design and implementation for privileged surfaces.
- Egress and network policy diagrams.
- Secret scan and dependency scan jobs in CI.
- A TLS and header report from an external scanner.

### Exit gate

- `curl` over HTTP redirects to HTTPS; TLS 1.2+ only.
- Only the edge publishes a host port.
- No secret is present in git history for the current release.
- `/providers` and admin routes reject anonymous access.
- External header scan shows HSTS, CSP, nosniff, frame denial, and Referrer-Policy.
- Pen test finds no critical or high issue on the public surface.

## Phase 2: Observability and alerting

### Outcome

The team can see whether the service is healthy, why a request is slow, and when a
provider, database, cache, or backup is failing before users report it.

### Work

1. Add OpenTelemetry or Prometheus instrumentation to the API and worker:
   - HTTP request count, latency histogram, status class;
   - database pool utilization, query latency, statement timeouts, lock waits;
   - Redis cache hit ratio, latency, evictions;
   - provider run duration, success, failure, consecutive failures, freshness;
   - container memory, CPU, restarts, and OOM kills;
   - Nginx upstream latency, cache hit ratio, 429 rate, 5xx rate.
2. Propagate the request ID into traces. Correlate Nginx access logs, API logs,
   and database query logs.
3. Ship structured logs to a central store (Loki, CloudWatch, Elastic, or
   equivalent). Set retention and access control. Review redaction for
   authorization headers, cookies, provider payloads, and future personal data.
4. Create dashboards:
   - service overview: availability, latency, errors, saturation;
   - database: connections, slow queries, locks, disk, autovacuum;
   - ingestion: provider freshness, failures, duplicate runs, cache efficiency;
   - edge: cache hit ratio, 429s, 5xxs, upstream latency;
   - capacity: memory, CPU, disk, growth trend.
5. Define alerts with runbook links:
   - readiness failing for 2 minutes;
   - 5xx ratio above 1% for 10 minutes;
   - p95 latency above 1 second for 10 minutes;
   - database connections above 80% of max;
   - disk free below 20%;
   - backup age above 26 hours;
   - provider unhealthy for 3 consecutive runs;
   - certificate expiry inside 21 days;
   - container restart loop.
6. Wire alerts to a real paging destination and a low-severity channel. Test both.
7. Add a status page or a documented public communication path.
8. Add log-based audit for privileged actions once authentication exists.

### Deliverables

- Instrumentation code and collector configuration.
- Dashboard definitions committed under `infra/observability`.
- Alert rules and routing configuration.
- Runbook links for every alert.
- A staging alert drill with timestamps and responders.

### Exit gate

- A simulated database outage, provider failure, and 5xx spike each create an
  alert with the correct severity and runbook.
- A single request can be followed from Nginx through API logs and traces.
- Dashboards answer: is it up, is it fast, is data fresh, and are we near limits?
- No alert fires without an owner and a runbook.

## Phase 3: Data durability, backup automation, and disaster recovery

### Outcome

PostgreSQL can be restored to a known point, backups are immutable off-host, and
a restore drill is a routine operation rather than an incident experiment.

### Work

1. Choose managed PostgreSQL with PITR or self-hosted PostgreSQL with:
   - `wal_level = replica`;
   - `archive_mode = on`;
   - monitored `archive_command` to object storage;
   - base backups on a schedule;
   - `pg_stat_statements`;
   - tuned `shared_buffers`, `work_mem`, autovacuum, and connection limits.
2. Keep the logical dump scripts as a second line of defence. Add scheduling,
   checksums, retention, encryption, and off-host immutable copies.
3. Set RPO to 5 minutes with WAL archiving, or explicitly accept 24 hours with
   daily dumps. Record the decision.
4. Add backup age, WAL archive failure, and restore failure alerts.
5. Build a restore verification job that restores into a scratch database and
   runs schema and count checks. Schedule it monthly, with a full drill quarterly.
6. Document and test:
   - point-in-time restore to a timestamp;
   - restore after accidental deletion;
   - restore after a corrupt migration;
   - region or host loss;
   - credential compromise and backup-store compromise.
7. Decide whether ingestion cache needs persistence. Today it does not; keep
   Redis ephemeral until a queue is added.
8. Add data lifecycle rules: raw provider payload retention, event archive or
   partition policy, log retention, and deletion of obsolete backups.
9. Add PgBouncer or a managed pooler before increasing API replicas. Set pool
   math per replica and document it.
10. Test a failover or a planned database restart during business hours in
    staging.

### Deliverables

- Managed database or PostgreSQL configuration committed as code.
- WAL archiving and base backup automation.
- Immutable off-host backup bucket with lifecycle policy.
- Restore verification job and monthly/quarterly calendar.
- DR runbook with measured RTO and RPO.
- Connection pooling and capacity settings.

### Exit gate

- A restore to a timestamp before a destructive test succeeds in staging.
- Row counts, migrations, PostGIS, and `pg_trgm` are verified after restore.
- Backup age alert fires when a backup is older than 26 hours.
- A full restore drill completes within the RTO.
- No backup is stored unencrypted or only on the production host.

## Phase 4: Scheduled ingestion, provider reliability, and data quality

### Outcome

Provider data updates without a human running the CLI. Failures are isolated,
observed, and recoverable. Stale data is visible before users lose trust.

### Work

1. Add a scheduler with overlap protection. A systemd timer, Kubernetes CronJob,
   or managed scheduler is enough for the current CLI. Add a distributed lock
   (PostgreSQL advisory lock or Redis lock) so two runs cannot overlap.
2. Add per-provider schedules that respect provider usage policies:
   - BMKG frequently;
   - USGS and GDACS at their documented intervals;
   - BNPB daily or weekly;
   - FIRMS at the configured cadence with a valid key;
   - OSM only when deliberately enabled.
3. Add retry, timeout, and circuit-breaker policy per provider. After repeated
   failures, back off and alert rather than hammering the provider.
4. Add pagination and completeness tracking where the provider contract allows
   it. Document the current bounds: GDACS one page of 100 and FIRMS a one-day
   window.
5. Add data-quality checks before ingestion commits:
   - coordinate range and geometry validity;
   - title and source URL presence;
   - timestamp sanity and future-date rejection;
   - duplicate burst detection;
   - sudden volume change alerts.
6. Add a backfill command and a safe replay path for a provider or date range.
7. Add provider schema-change detection. A Zod failure should alert with the
   provider, endpoint, and failing field, without storing partial records.
8. Add ingestion metrics: last success, last failure, duration, rows fetched,
   inserted, updated, skipped, failed, and freshness lag.
9. Decide whether to add a worker queue now. If ingestion stays a CLI, say so
   explicitly and keep the scheduler as the queue. If a queue is added, define
   job payloads, retries, dead-letter handling, and queue lag alerts.
10. Run a 30-day soak in staging with provider fixtures and a live canary.

### Deliverables

- Scheduler configuration and lock implementation.
- Provider schedules and usage-policy notes.
- Backfill and replay commands.
- Data-quality checks and alert rules.
- Ingestion freshness dashboard.
- Soak report with duplicate, failure, and lag measurements.

### Exit gate

- Ingestion runs on schedule for 30 days without manual intervention.
- Two overlapping runs cannot duplicate provider traffic or corrupt run state.
- A provider outage leaves other providers healthy and alerts within one run.
- Freshness SLO is met for 30 days.
- A schema-change fixture fails safely and is visible in the dashboard.

## Phase 5: Capacity, load performance, and large-dataset scaling

### Outcome

The service has measured headroom, a documented capacity model, and a map that
remains usable as the event table grows.

### Work

1. Write load tests with k6 or autocannon for:
   - `/api/v1/events` with and without bbox, text, and provider filters;
   - `/api/v1/analytics`;
   - `/api/v1/analysis/radius`;
   - layer endpoints;
   - cached and uncached requests;
   - 429 behavior at the edge.
2. Establish baselines at 2x and 10x current event volume. Record p50, p95, p99,
   error rate, cache hit ratio, database CPU, connections, and memory.
3. Add a performance budget to CI or a scheduled performance job. Fail on p95
   regression above an agreed percentage.
4. Move the map to viewport bbox requests or server-side cluster aggregation.
   Keep a national overview endpoint that returns aggregates, not 5000 full
   features.
5. Add keyset pagination or a cursor for deep event lists. Avoid large offsets.
6. Add a materialized daily analytics table or incremental aggregate if the daily
   series becomes a cost center.
7. Partition `ingested_events` by time or archive old events when the table
   reaches the measured threshold. Keep the dedup and source joins correct.
8. Add CDN caching for static web assets and, if appropriate, a shared cache for
   API GETs. Do not cache personalized or privileged responses.
9. Add a connection pooler and tune pool size against database limits. Measure
   queue time, not only query time.
10. Document the scale curve and the point where the architecture must change
    again.

### Deliverables

- Load-test scripts committed under `tests/load`.
- Baseline report with hardware, dataset size, and percentile results.
- Capacity model and scaling triggers.
- Viewport or cluster-based map implementation.
- CI performance regression job.
- Partitioning or archival migration if the threshold is reached.

### Exit gate

- The service meets the latency and error SLO at 2x peak.
- The load test runs from CI or a scheduled runner and produces a report.
- The map remains interactive at the target event count.
- The capacity document states the next bottleneck and its trigger.
- No query exceeds the statement timeout without an owner and a fix.

## Phase 6: Application security, supply chain, and penetration testing

### Outcome

The public surface and supply chain are tested, observable, and patched on a
defined cadence. Security findings are tracked, not discovered in an incident.

### Work

1. Run OWASP ASVS Level 2, API Security Top 10, and OWASP Top 10:2025 checks
   against the deployed staging service. Record coverage and gaps.
2. Add SAST, dependency audit, container image scanning, secret scanning, and
   SBOM generation to CI. Define severity thresholds and exceptions with expiry.
3. Pin container image digests and action versions for regulated environments.
4. Add a vulnerability management SLA:
   - critical: patch or mitigate within 7 days;
   - high: 30 days;
   - medium: 90 days;
   - low: next planned release.
5. Harden the runtime: non-root users, read-only filesystems, dropped
   capabilities, seccomp where supported, no Docker socket, and minimal images.
6. Add a distributed rate limiter if API replicas grow. Redis or a gateway
   service should hold counters; the current in-process limiter is per replica.
7. Add authentication and authorization tests for every privileged route. Test
   horizontal and vertical access control with two accounts.
8. Commission an external penetration test and a retest after fixes. Include the
   edge, API, web app, and backup access path.
9. Add a security incident response runbook: detection, containment, credential
   rotation, evidence preservation, customer communication, and postmortem.
10. Review provider terms, data licensing, and attribution requirements.

### Deliverables

- Security scan jobs and SBOM artifact in CI.
- Vulnerability register with owners and expiry dates.
- Penetration-test report and retest evidence.
- Authentication and authorization test suite.
- Incident response runbook and contact tree.
- Image digest pinning and runtime hardening changes.

### Exit gate

- No critical or high finding is open at launch.
- Medium findings have an owner and a target date.
- SBOM and image scan artifacts exist for the release.
- Privileged routes fail closed without a valid identity.
- The penetration test is retested and the report is attached to the release.

## Phase 7: CI/CD, zero-downtime releases, and rollback

### Outcome

Releases are repeatable and reversible. A migration or image change does not turn
into a maintenance outage or an unrecoverable state.

### Work

1. Build a deployment pipeline: build, test, scan, sign, deploy to staging, run
   smoke/E2E, promote to production, and record the release.
2. Use immutable image tags and digests. Never deploy `latest`.
3. Adopt expand/contract migrations:
   - add nullable columns and indexes first;
   - deploy code that writes both shapes;
   - backfill;
   - switch reads;
   - remove the old shape in a later release.
4. Add a staging environment with production-like data volume and provider
   fixtures. Never test migrations only on an empty database.
5. Add blue-green or rolling deployment with connection draining. Run at least
   two API replicas behind the gateway for zero-downtime replacement.
6. Add automated rollback for the application image and a documented database
   restore path for incompatible migrations.
7. Add smoke checks after deploy: readiness, meta, event contract, cache header,
   security headers, analytics, and provider health.
8. Add feature flags for risky changes and a kill switch for ingestion.
9. Run chaos exercises in staging:
   - kill the API container;
   - stop PostgreSQL for 2 minutes;
   - stop Redis;
   - make a provider return 500 and malformed JSON;
   - fill the disk to the alert threshold;
   - expire a TLS certificate in a sandbox.
10. Document release notes, change approval, and post-deploy verification.

### Deliverables

- Deployment pipeline definition and environment approvals.
- Migration policy and expand/contract examples.
- Blue-green or rolling deployment configuration.
- Automated rollback and smoke-check scripts.
- Chaos exercise report and fixes.
- Release checklist.

### Exit gate

- A staging release deploys with zero failed requests and passes E2E.
- Rollback returns to the previous image in under 15 minutes.
- A bad migration is caught in staging and the restore path is exercised.
- Chaos exercises produce alerts and recover without manual database surgery.
- Every production release has a recorded image digest, migration version, and
  backup reference.

## Phase 8: Browser E2E, coverage, accessibility, and launch readiness

### Outcome

The user-facing map is tested in a real browser, accessibility is checked, and
the launch decision is based on evidence rather than confidence.

### Work

1. Add Playwright or an equivalent browser runner for:
   - map load, cluster rendering, and marker selection;
   - filters, search, date presets, and reset;
   - event index and inspector;
   - radius analysis and coordinate entry;
   - analytics page and charts;
   - theme switching and persistence;
   - mobile drawer, keyboard navigation, and focus restoration;
   - API-down, empty, and no-match states.
2. Add accessibility checks with axe or Playwright accessibility assertions.
   Test keyboard-only flows and reduced-motion behavior.
3. Add a coverage threshold for unit and integration tests. Start below the
   current coverage and raise it deliberately; do not add a vanity 100% target.
4. Add a flaky-test policy: quarantine, owner, fix deadline, and no silent retry
   loops in the main suite.
5. Add visual regression snapshots for the map shell, analytics cards, and
   inspector at desktop and mobile widths.
6. Add backup restore verification to the scheduled test suite, not only the
   manual runbook.
7. Run a launch game day with the on-call rotation:
   - database failure;
   - provider failure;
   - certificate expiry;
   - bad deploy and rollback;
   - backup restore;
   - traffic spike and rate-limit response.
8. Prepare launch communications, status page copy, support escalation, and a
   rollback decision owner.
9. Keep the README screenshot and docs current after the launch UI freeze.

### Deliverables

- Browser E2E suite and accessibility report.
- Coverage configuration and threshold.
- Visual regression baselines.
- Game-day report with timings and action items.
- Launch checklist and communication plan.

### Exit gate

- Browser E2E passes in CI on the supported browsers.
- No critical accessibility issue remains on the primary flows.
- Coverage threshold is enforced.
- Game day completes and every action item has an owner.
- The launch checklist is signed by product, engineering, and operations.

## Phase 9: Launch, on-call, and hypercare

### Outcome

The service launches with a named owner, a working incident process, and a
two-week hypercare window that catches early production issues.

### Work

1. Freeze scope for the launch window. Only fixes and operational changes.
2. Confirm the go-live checklist from Phase 8.
3. Announce the launch, open the status page, and publish support channels.
4. Run on-call with a primary and secondary responder for two weeks.
5. Review every alert, incident, and near miss daily during hypercare.
6. Track error budget consumption, provider freshness, cache hit ratio, database
   growth, and backup age.
7. Hold a launch retrospective and convert findings into Phase 10 work.
8. Exit hypercare only when the SLO has held for two consecutive weeks and no
   critical incident is open.

### Deliverables

- Launch record with date, version, image digests, migration version, and backup
  reference.
- Hypercare daily log.
- Incident and near-miss register.
- Launch retrospective and next-quarter roadmap.

### Exit gate

- SLO held for two weeks.
- No critical or high security finding is open.
- Backups, alerts, dashboards, and restore drills are operating on schedule.
- On-call handover is complete and documented.

## Go-live gate

All items must be true before the first production release:

- [ ] SLO, RPO, RTO, and capacity targets approved.
- [ ] Development, staging, and production separated.
- [ ] TLS active, HTTP redirects, only the edge published.
- [ ] Secrets in a manager; secret scanning clean.
- [ ] Privileged routes authenticated and authorized.
- [ ] Metrics, dashboards, traces, log aggregation, and alert routing active.
- [ ] Alert drill passed for database, provider, 5xx, disk, and backup age.
- [ ] Automated backups, off-host copies, checksums, and encryption active.
- [ ] PITR configured or 24-hour RPO explicitly accepted.
- [ ] Scratch restore and full restore drills passed.
- [ ] Ingestion scheduled with overlap protection and freshness alerts.
- [ ] Load test meets the latency and error SLO at 2x peak.
- [ ] Penetration test has no open critical or high finding.
- [ ] SBOM and image scan artifacts exist for the release.
- [ ] CI/CD promotes the same image digest from staging to production.
- [ ] Rollback exercised in staging in under 15 minutes.
- [ ] Browser E2E and accessibility checks pass.
- [ ] Runbooks, on-call rotation, status page, and incident contacts ready.
- [ ] Launch game day completed with action items closed.
- [ ] Product, engineering, operations, and security sign-off recorded.

## Cross-phase operating rules

These apply to every phase:

- **No production testing on live data.** Use staging or a restored copy.
- **No direct production edits.** Infrastructure and configuration are code.
- **No destructive migration without a verified backup.** Expand and contract.
- **No alert without a runbook and owner.**
- **No secret in git, logs, screenshots, or chat.**
- **No performance claim without a measured baseline.**
- **No launch without a restore drill.**
- **No silent failures.** Provider, database, and cache failures are logged,
  measured, and surfaced.

## Decision points

| Decision      | Needed by | Options                                   | Recommendation                                                                                     |
| ------------- | --------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Hosting model | Phase 0   | Single VM, multi-VM, Kubernetes           | Start with two VMs plus a load balancer; move to a platform when ingestion becomes a queue service |
| Database      | Phase 0   | Managed PostgreSQL, self-hosted           | Managed with PITR unless data residency requires self-hosting                                      |
| Identity      | Phase 1   | Edge auth, API keys, full IdP             | Edge auth for privileged surfaces; anonymous public read API                                       |
| Ingestion     | Phase 4   | Scheduler plus CLI, queue                 | Scheduler first; queue only when there are independent job types                                   |
| Rate limiting | Phase 6   | In-process, edge, Redis                   | Edge plus Redis before more than two API replicas                                                  |
| Cache         | Phase 5   | Nginx only, shared Redis, CDN             | Edge cache plus CDN for static; shared API cache only if measurements justify it                   |
| Metrics stack | Phase 2   | Prometheus/Grafana, managed observability | Managed if team size is small; keep OpenTelemetry-compatible instrumentation                       |

## First ten working days

1. Approve the targets and hosting model in Phase 0.
2. Create staging with separate credentials and a production-sized database copy.
3. Put TLS in front of the gateway and confirm only the gateway is public.
4. Add the secret manager and remove `.env` from the deploy path.
5. Add the first dashboards: service overview, database, ingestion, edge.
6. Schedule the existing backup script and add a backup-age alert.
7. Add the scheduler with a lock around `pnpm ingest:run`.
8. Run the existing restore verification against the scheduled backup.
9. Start the load-test baseline and record the first capacity curve.
10. Book the external penetration test and the launch game day.

## Related documents

- [Production readiness](production-readiness.md)
- [Operations and deployment](operations.md)
- [Backup and recovery](backup-recovery.md)
- [Testing](testing.md)
- [Troubleshooting](troubleshooting.md)
- [Architecture](architecture.md)
