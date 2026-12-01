#!/usr/bin/env bash
# Start the Compose stack and wait for the one-shot migration plus every
# long-running healthcheck. Unlike `docker compose up --wait`, this treats the
# `migrate` service exiting with code 0 as success.
#
#   ./infra/scripts/wait-for-stack.sh
#   WAIT_TIMEOUT_SECONDS=600 ./infra/scripts/wait-for-stack.sh --build
#
# Arguments are passed to `docker compose up -d`, for example `--build`.

set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd -- "${SCRIPT_DIR}/../.." && pwd)"
COMPOSE_PROJECT_DIR="${COMPOSE_PROJECT_DIR:-${REPO_DIR}}"
WAIT_TIMEOUT_SECONDS="${WAIT_TIMEOUT_SECONDS:-300}"
POLL_SECONDS="${POLL_SECONDS:-2}"

cd "${COMPOSE_PROJECT_DIR}"

COMPOSE_ARGS=(-f compose.yaml)
if [[ -f compose.prod.yaml && "${COMPOSE_PROD:-true}" == "true" ]]; then
  COMPOSE_ARGS+=(-f compose.prod.yaml)
fi

compose() {
  docker compose "${COMPOSE_ARGS[@]}" "$@"
}

deadline=$((SECONDS + WAIT_TIMEOUT_SECONDS))

echo "Starting the stack"
compose up -d "$@"

wait_for() {
  local description="$1"
  shift
  local value

  while ((SECONDS < deadline)); do
    value="$("$@" 2>/dev/null || true)"

    if [[ -n "${value}" ]]; then
      echo "${value}"
      return 0
    fi

    sleep "${POLL_SECONDS}"
  done

  echo "Timed out waiting for ${description} after ${WAIT_TIMEOUT_SECONDS}s" >&2
  return 1
}

migrate_id="$(wait_for "the migrate container" compose ps -a -q migrate)"
status=""

while ((SECONDS < deadline)); do
  status="$(docker inspect -f '{{.State.Status}}' "${migrate_id}")"

  if [[ "${status}" == "exited" ]]; then
    break
  fi

  sleep "${POLL_SECONDS}"
done

exit_code="$(docker inspect -f '{{.State.ExitCode}}' "${migrate_id}")"

if [[ "${status}" != "exited" || "${exit_code}" != "0" ]]; then
  echo "Migration container did not exit successfully (status=${status}, code=${exit_code})." >&2
  exit 1
fi

echo "Migrations applied"

for service in postgres redis api worker web nginx; do
  container_id="$(wait_for "the ${service} container" compose ps -q "${service}")"
  health=""

  while ((SECONDS < deadline)); do
    health="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "${container_id}")"

    if [[ "${health}" == "healthy" ]]; then
      break
    fi

    if [[ "${health}" == "exited" || "${health}" == "dead" || "${health}" == "unhealthy" ]]; then
      echo "${service} is ${health}." >&2
      exit 1
    fi

    sleep "${POLL_SECONDS}"
  done

  if [[ "${health}" != "healthy" ]]; then
    echo "Timed out waiting for ${service} to become healthy (last status: ${health})." >&2
    exit 1
  fi

  echo "${service}: healthy"
done

echo "Stack is ready"
