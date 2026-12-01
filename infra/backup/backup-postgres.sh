#!/usr/bin/env bash
# Create a verified PostgreSQL backup for DisasterMap Indonesia.
#
#   ./infra/backup/backup-postgres.sh
#   BACKUP_DIR=/srv/backups RETENTION_DAYS=30 ./infra/backup/backup-postgres.sh
#
# The script writes a custom-format database dump, a globals dump (roles), a
# table-of-contents listing, and SHA-256 checksums. It does not copy files
# off-host; pair it with rclone, restic, or your object-storage tool.

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd -- "${SCRIPT_DIR}/../.." && pwd)"
BACKUP_DIR="${BACKUP_DIR:-${REPO_DIR}/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
POSTGRES_USER="${POSTGRES_USER:-disastermap}"
POSTGRES_DB="${POSTGRES_DB:-disastermap}"
COMPOSE_PROJECT_DIR="${COMPOSE_PROJECT_DIR:-${REPO_DIR}}"

cd "${COMPOSE_PROJECT_DIR}"

COMPOSE_ARGS=(-f compose.yaml)
if [[ -f compose.prod.yaml && "${COMPOSE_PROD:-true}" == "true" ]]; then
  COMPOSE_ARGS+=(-f compose.prod.yaml)
fi

compose() {
  docker compose "${COMPOSE_ARGS[@]}" "$@"
}

timestamp="$(date -u +%Y%m%dT%H%M%SZ)"
base="disastermap-${POSTGRES_DB}-${timestamp}"
dump_file="${BACKUP_DIR}/${base}.dump"
globals_file="${BACKUP_DIR}/disastermap-globals-${timestamp}.sql"
list_file="${BACKUP_DIR}/${base}.list"
tmp_file="${dump_file}.partial"

mkdir -p "${BACKUP_DIR}"

cleanup() {
  rm -f "${tmp_file}" "${tmp_file}.sha256"
}
trap cleanup EXIT

if ! compose ps --status running --services | grep -qx postgres; then
  echo "PostgreSQL service is not running. Start the stack first." >&2
  exit 1
fi

echo "Writing ${dump_file}"
compose exec -T postgres \
  pg_dump \
    --username "${POSTGRES_USER}" \
    --dbname "${POSTGRES_DB}" \
    --format custom \
    --compress 9 \
    --no-owner \
    --no-privileges \
  > "${tmp_file}"

echo "Writing ${globals_file}"
compose exec -T postgres \
  pg_dumpall \
    --username "${POSTGRES_USER}" \
    --globals-only \
    --no-role-passwords \
  > "${globals_file}.partial"
mv "${globals_file}.partial" "${globals_file}"

if [[ ! -s "${tmp_file}" ]]; then
  echo "Dump is empty; refusing to publish it." >&2
  exit 1
fi

mv "${tmp_file}" "${dump_file}"

echo "Verifying archive contents"
compose exec -T postgres pg_restore --list < "${dump_file}" > "${list_file}"

for required in \
  'TABLE DATA public ingested_events' \
  'TABLE DATA public event_sources' \
  'TABLE DATA public facilities' \
  'TABLE DATA public disaster_statistics' \
  'TABLE DATA public _prisma_migrations'; do
  if ! grep -q "${required}" "${list_file}"; then
    echo "Missing archive entry: ${required}" >&2
    exit 1
  fi
done

hash_file() {
  local file="$1"
  local directory
  local name
  directory="$(dirname "${file}")"
  name="$(basename "${file}")"

  if command -v sha256sum >/dev/null 2>&1; then
    (cd "${directory}" && sha256sum "${name}")
  elif command -v shasum >/dev/null 2>&1; then
    (cd "${directory}" && shasum -a 256 "${name}")
  else
    echo "No SHA-256 tool found (sha256sum or shasum)." >&2
    exit 1
  fi
}

hash_file "${dump_file}" > "${dump_file}.sha256"
hash_file "${globals_file}" > "${globals_file}.sha256"

echo "Backup complete:"
echo "  ${dump_file}"
echo "  ${globals_file}"
echo "  ${list_file}"
echo "  $(du -h "${dump_file}" | cut -f1) database dump"

if [[ "${RETENTION_DAYS}" =~ ^[0-9]+$ ]] && [[ "${RETENTION_DAYS}" -gt 0 ]]; then
  echo "Removing backups older than ${RETENTION_DAYS} days"
  find "${BACKUP_DIR}" -maxdepth 1 -type f \
    \( -name 'disastermap-*.dump' -o -name 'disastermap-*.dump.sha256' \
       -o -name 'disastermap-*.list' -o -name 'disastermap-globals-*.sql' \
       -o -name 'disastermap-globals-*.sql.sha256' \) \
    -mtime "+${RETENTION_DAYS}" -print -delete
fi

echo "Copy the files off-host before the next backup window."
