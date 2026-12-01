#!/usr/bin/env bash
# Verify a DisasterMap Indonesia backup without touching the live database.
#
#   ./infra/backup/verify-backup.sh backups/<file>.dump
#   RESTORE_CHECK=yes ./infra/backup/verify-backup.sh backups/<file>.dump
#
# RESTORE_CHECK restores into a scratch database and runs count queries. It is
# the only way to prove the archive is actually restorable.

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd -- "${SCRIPT_DIR}/../.." && pwd)"
BACKUP_FILE="${1:-}"
POSTGRES_USER="${POSTGRES_USER:-disastermap}"
COMPOSE_PROJECT_DIR="${COMPOSE_PROJECT_DIR:-${REPO_DIR}}"
SCRATCH_DB="${SCRATCH_DB:-disastermap_verify}"

if [[ -z "${BACKUP_FILE}" || ! -f "${BACKUP_FILE}" ]]; then
  echo "Usage: $0 <backup.dump>" >&2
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

echo "File: ${BACKUP_FILE}"
echo "Size: $(du -h "${BACKUP_FILE}" | cut -f1)"

if [[ -f "${BACKUP_FILE}.sha256" ]]; then
  echo "Checking SHA-256"
  if command -v sha256sum >/dev/null 2>&1; then
    (cd "$(dirname "${BACKUP_FILE}")" && sha256sum --check "$(basename "${BACKUP_FILE}").sha256")
  elif command -v shasum >/dev/null 2>&1; then
    (cd "$(dirname "${BACKUP_FILE}")" && shasum -a 256 --check "$(basename "${BACKUP_FILE}").sha256")
  else
    echo "No SHA-256 tool found; skipping checksum verification." >&2
  fi
else
  echo "WARNING: no checksum file found next to the backup." >&2
fi

echo "Validating archive listing"
listing="$(compose exec -T postgres pg_restore --list < "${BACKUP_FILE}")"

for required in \
  'TABLE DATA public ingested_events' \
  'TABLE DATA public event_sources' \
  'TABLE DATA public facilities' \
  'TABLE DATA public disaster_statistics' \
  'TABLE DATA public _prisma_migrations'; do
  if ! grep -q "${required}" <<<"${listing}"; then
    echo "FAIL: missing archive entry ${required}" >&2
    exit 1
  fi
done

echo "PASS: archive contains every critical table"

if [[ "${RESTORE_CHECK:-}" == "yes" ]]; then
  echo "Restoring into ${SCRATCH_DB} for a full check"
  CONFIRM_RESTORE=yes RESTORE_MODE=scratch TARGET_DB="${SCRATCH_DB}" \
    "${SCRIPT_DIR}/restore-postgres.sh" "${BACKUP_FILE}"

  compose exec -T postgres psql --username "${POSTGRES_USER}" --dbname "${SCRATCH_DB}" \
    --set ON_ERROR_STOP=1 \
    --command "SELECT count(*) AS event_count FROM ingested_events;
               SELECT count(*) AS migration_count FROM _prisma_migrations WHERE finished_at IS NOT NULL;"

  echo "PASS: restore completed"
fi

echo "Verification finished."
