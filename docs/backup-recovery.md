# Backup and recovery

This runbook defines what to back up, how to prove a backup is restorable, and how
to recover from data loss. It is part of the production gate: a deployment without
a verified backup is not production-ready.

## Targets

| Metric                         | Default target | How it is met                                              |
| ------------------------------ | -------------- | ---------------------------------------------------------- |
| Recovery point objective (RPO) | 24 hours       | Daily logical dump with `infra/backup/backup-postgres.sh`. |
| RPO with WAL archiving         | 5 minutes      | Not configured by default; see PITR below.                 |
| Recovery time objective (RTO)  | 1 hour         | Restore into a prepared host and start the Compose stack.  |
| Backup retention               | 14 days        | `RETENTION_DAYS` in the backup script, adjustable.         |
| Verification                   | Monthly        | `verify-backup.sh` with `RESTORE_CHECK=yes`.               |
| Full restore drill             | Quarterly      | Restore to a staging host and run the E2E suite.           |

Adjust the RPO/RTO with the product owner. A read-only public map can tolerate a
day of lost ingestion, but the stored event history and BNPB statistics are not
regenerable from the providers, so they need a real backup.

## What to back up

| Asset                        | Required | Notes                                                                 |
| ---------------------------- | -------- | --------------------------------------------------------------------- |
| PostgreSQL database          | Yes      | Events, sources, facilities, statistics, risk zones, provider health. |
| PostgreSQL roles/globals     | Yes      | The backup script writes a `pg_dumpall --globals-only` file.          |
| `.env` and secrets           | Yes      | Store in a secret manager, not the backup bucket in plaintext.        |
| Compose files and image tags | Yes      | Needed to rebuild the exact release. Commit them to version control.  |
| Redis data                   | No       | Cache only; persistence is disabled and it is regenerated.            |
| Nginx access logs            | Optional | Ship to log storage if retention is required.                         |
| Provider raw payloads        | In DB    | Stored in `event_sources.raw_payload` and `disaster_statistics`.      |

## Creating a backup

```bash
# Make the operational scripts executable after a fresh checkout.
chmod +x infra/backup/*.sh infra/scripts/*.sh

# Default: ./backups, 14-day retention.
./infra/backup/backup-postgres.sh

# Production paths.
BACKUP_DIR=/srv/backups RETENTION_DAYS=30 ./infra/backup/backup-postgres.sh
```

The script:

1. Refuses to run unless the `postgres` Compose service is running.
2. Writes a custom-format dump with `pg_dump --format custom --compress 9`.
3. Writes a globals dump with `pg_dumpall --globals-only --no-role-passwords`.
4. Verifies the archive can be listed and contains the critical table data.
5. Writes SHA-256 checksums next to every file.
6. Deletes files older than the retention period.
7. Prints the paths and tells the operator to copy them off-host.

It does **not** copy files off the host. Add an off-host step:

```bash
# Example with restic.
restic backup /srv/backups --tag disastermap

# Example with rclone to object storage with server-side encryption.
rclone copy /srv/backups remote:disastermap-backups --immutable
```

Encrypt on the host if the object store is not trusted:

```bash
age -r "$BACKUP_PUBLIC_KEY" -o backup.dump.age backup.dump
```

Keep the private key outside the backup bucket.

## Scheduling

Run the backup from cron or a systemd timer, then copy off-host. Example cron entry:

```cron
# Daily at 02:15 UTC.
15 2 * * * cd /opt/disastermap && BACKUP_DIR=/srv/backups RETENTION_DAYS=30 ./infra/backup/backup-postgres.sh >> /var/log/disastermap-backup.log 2>&1 && restic backup /srv/backups --tag disastermap >> /var/log/disastermap-backup.log 2>&1
```

Alert if the newest dump is older than 26 hours or if the backup command exits
non-zero. A backup job that silently fails is worse than no backup.

## Verifying a backup

Cheap check, safe to run on every backup:

```bash
./infra/backup/verify-backup.sh backups/disastermap-disastermap-20261201T021500Z.dump
```

It checks:

- the file exists and is non-empty;
- the SHA-256 matches when a checksum file is present;
- the archive lists cleanly;
- `ingested_events`, `event_sources`, `facilities`, `disaster_statistics`, and
  `_prisma_migrations` have table data.

Full restore check:

```bash
RESTORE_CHECK=yes ./infra/backup/verify-backup.sh backups/<file>.dump
```

This creates `disastermap_verify`, restores the archive with `pg_restore
--exit-on-error`, and prints row counts. Drop the scratch database afterwards.
The restore produces no writes to the live database.

The dump/restore sequence was exercised during this review against the
development database: a 137-event, 137-source, 570-statistic dump restored with
`--exit-on-error`, and the row counts matched. Re-run the drill against a backup
from the actual production host before launch.

## Restoring into a scratch database

Use this first for any real restore. It proves the backup and lets you inspect
data before touching production.

```bash
CONFIRM_RESTORE=yes RESTORE_MODE=scratch TARGET_DB=disastermap_restore \
  ./infra/backup/restore-postgres.sh backups/<file>.dump
```

The script validates the archive, drops an existing scratch database with
`WITH (FORCE)`, creates it, restores with `--no-owner --no-privileges`, and prints
counts. Inspect the result:

```bash
docker compose exec postgres psql -U disastermap -d disastermap_restore \
  -c "SELECT max(occurred_at), count(*) FROM ingested_events;"
```

## In-place recovery

Use only after a scratch restore succeeded and the incident commander approved
the data loss window.

1. Stop ingestion. If a scheduler runs `pnpm ingest:run`, disable it first.
2. Take a backup of the current state, even if it is damaged, for forensics.
3. Run the in-place restore:

```bash
CONFIRM_RESTORE=yes RESTORE_MODE=in-place \
  ./infra/backup/restore-postgres.sh backups/<file>.dump
```

The script stops `api`, `worker`, and `web`, terminates sessions on the target
database, runs `pg_restore --clean --if-exists --exit-on-error`, and starts the
services again. Nginx stays up and serves cached responses where possible.

4. Confirm migrations are current and the schema is healthy:

```bash
docker compose -f compose.yaml -f compose.prod.yaml run --rm migrate
docker compose exec postgres psql -U disastermap -d disastermap -c "SELECT postgis_version();"
```

5. Wait for readiness:

```bash
curl -fsS http://127.0.0.1:8080/health/ready
curl -fsS http://127.0.0.1:8080/providers
```

6. Run the contract suite:

```bash
E2E_BASE_URL=http://127.0.0.1:8080 pnpm test:e2e
```

7. Reload or verify ingestion. If the backup predates the incident, run the
   provider pipeline to fill the gap:

```bash
pnpm ingest:run
```

8. Record the backup file, checksum, restore start/end time, row counts, operator,
   and any gap in ingestion.

## Point-in-time recovery (optional)

Daily logical dumps meet a 24-hour RPO. If the product needs a five-minute RPO,
run PostgreSQL with WAL archiving and continuous backup:

1. Use a managed PostgreSQL service with PITR, or configure `archive_mode = on`,
   `archive_command` to an off-host location, and `wal_level = replica`.
2. Take a base backup with `pg_basebackup` or the provider's snapshot.
3. Test recovery to a timestamp before a destructive event.
4. Keep the WAL archive in a separate failure domain from the database host.

Do not enable WAL archiving without monitoring: a failing `archive_command`
causes PostgreSQL to retain WAL and eventually fill the disk.

## Recovery scenarios

| Scenario                             | First action                                                                                       |
| ------------------------------------ | -------------------------------------------------------------------------------------------------- |
| Accidental `DELETE` or bad ingestion | Stop ingestion, restore to scratch at the last good point, copy missing rows, or restore in place. |
| Corrupt migration applied            | Stop services, restore pre-migration backup, fix the migration, redeploy.                          |
| PostgreSQL host lost                 | Provision the host, install Docker, restore the latest verified dump, deploy the same images.      |
| Disk corruption                      | Replace the disk, restore to a new volume, run `pg_amcheck` or a full restore verification.        |
| Ransomware or credential compromise  | Isolate the host, rotate all secrets, restore from an immutable off-host backup, review logs.      |
| Redis loss                           | No data restore. Restart Redis; ingestion cache is cold.                                           |
| Leaked backup                        | Rotate database credentials, re-encrypt the backup store, review access logs.                      |

## Post-recovery checklist

- [ ] Readiness is 200 and every dependency is up.
- [ ] `pnpm test:e2e` passes through the gateway.
- [ ] Event, source, facility, and statistic counts are plausible.
- [ ] `_prisma_migrations` shows every migration as finished.
- [ ] Provider health is being updated by a fresh ingestion run.
- [ ] The ingestion gap, if any, is recorded.
- [ ] A new backup is taken and copied off-host.
- [ ] The incident timeline and root cause are written down.
