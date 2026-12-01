#!/usr/bin/env bash
# Restore a DisasterMap Indonesia backup.
#
# Verification restore into a scratch database (default, safe):
#   CONFIRM_RESTORE=yes ./infra/backup/restore-postgres.sh backups/<file>.dump
#
# In-place production restore (destructive):
#   CONFIRM_RESTORE=yes RESTORE_MODE=in-place ./infra/backup/restore-postgres.sh backups/<file>.dump
#
# In-place restore stops the API, worker, and web containers, terminates
# PostgreSQL sessions, restores with --clean --if-exists, and starts the services
# again. Take a backup immediately before running it.

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd -- "${SCRIPT_DIR}/../.." && pwd)"
BACKUP_FILE="${1:-}"
RESTORE_MODE="${RESTORE_MODE:-scratch}"
TARGET_DB="${TARGET_DB:-disastermap_restore}"
POSTGRES_USER="${POSTGRES_USER:-disastermap}"
POSTGRES_DB="${POSTGRES_DB:-disastermap}"
COMPOSE_PROJECT_DIR="${COMPOSE_PROJECT_DIR:-${REPO_DIR}}"

if [[ -z "${BACKUP_FILE}" ]]; then
  echo "Usage: $0 <backup.dump>" >&2
  exit 2
fi

if [[ ! -f "${BACKUP_FILE}" ]]; then
  echo "Backup not found: ${BACKUP_FILE}" >&2
  exit 2
fi

if [[ "${CONFIRM_RESTORE:-}" != "yes" ]]; then
  echo "Refusing to restore without CONFIRM_RESTORE=yes." >&2
  echo "This command can overwrite a database." >&2
  exit 2
fi

if [[ ! "${TARGET_DB}" =~ ^[A-Za-z0-9_]+$ ]]; then
  echo "Unsafe target database name: ${TARGET_DB}" >&2
  exit 2
fi

cd "${COMPOSE_PROJECT_DIR}"

COMPOSE_ARGS=(-f compose.yaml)
if [[ -f compose.prod.yaml && "${COMPOSE_PROD:-true}" == "true" ]]; then
  COMPOSE_ARGS+=(-f compose.prod.yaml)
fi

compose() {
  docker compose "${COMPOSE_ARGS[@]}" "$@"
}

if ! compose ps --status running --services | grep -qx postgres; then
  echo "PostgreSQL service is not running. Start the stack first." >&2
  exit 1
fi

if [[ -f "${BACKUP_FILE}.sha256" ]]; then
  echo "Checking SHA-256"
  if command -v sha256sum >/dev/null 2>&1; then
    (cd "$(dirname "${BACKUP_FILE}")" && sha256sum --check "$(basename "${BACKUP_FILE}").sha256")
  elif command -v shasum >/dev/null 2>&1; then
    (cd "$(dirname "${BACKUP_FILE}")" && shasum -a 256 --check "$(basename "${BACKUP_FILE}").sha256")
  else
    echo "No SHA-256 tool found; skipping checksum verification." >&2
  fi
fi

echo "Validating archive"
compose exec -T postgres pg_restore --list < "${BACKUP_FILE}" >/dev/null

if [[ "${RESTORE_MODE}" == "in-place" ]]; then
  echo "Stopping API, worker, and web"
  compose stop api worker web || true

  echo "Terminating sessions on ${POSTGRES_DB}"
  compose exec -T postgres psql \
    --username "${POSTGRES_USER}" \
    --dbname postgres \
    --set ON_ERROR_STOP=1 \
    --set dbname="${POSTGRES_DB}" \
    --command "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = :'dbname' AND pid <> pg_backend_pid();" \
    >/dev/null

  echo "Restoring into the live database (${POSTGRES_DB})"
  compose exec -T postgres pg_restore \
    --username "${POSTGRES_USER}" \
    --dbname "${POSTGRES_DB}" \
    --clean \
    --if-exists \
    --exit-on-error \
    --no-owner \
    --no-privileges \
    < "${BACKUP_FILE}"

  echo "Starting API, worker, and web"
  compose start api worker web

  echo "Wait for readiness, then run: E2E_BASE_URL=http://127.0.0.1:8080 pnpm test:e2e"
  exit 0
fi

echo "Restoring into scratch database ${TARGET_DB}"
compose exec -T postgres psql \
  --username "${POSTGRES_USER}" \
  --dbname postgres \
  --set ON_ERROR_STOP=1 \
  --command "DROP DATABASE IF EXISTS \"${TARGET_DB}\" WITH (FORCE);" \
  --command "CREATE DATABASE \"${TARGET_DB}\";" \
  >/dev/null

compose exec -T postgres pg_restore \
  --username "${POSTGRES_USER}" \
  --dbname "${TARGET_DB}" \
  --exit-on-error \
  --no-owner \
  --no-privileges \
  < "${BACKUP_FILE}"

echo "Restore complete. Verification queries:"
compose exec -T postgres psql --username "${POSTGRES_USER}" --dbname "${TARGET_DB}" \
  --command "SELECT 'events' AS table_name, count(*) FROM ingested_events
             UNION ALL SELECT 'sources', count(*) FROM event_sources
             UNION ALL SELECT 'facilities', count(*) FROM facilities
             UNION ALL SELECT 'statistics', count(*) FROM disaster_statistics
             UNION ALL SELECT 'migrations', count(*) FROM _prisma_migrations;"

echo "Drop the scratch database when finished: DROP DATABASE ${TARGET_DB};"
