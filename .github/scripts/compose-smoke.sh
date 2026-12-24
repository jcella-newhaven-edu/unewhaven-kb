#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."

# Builds both images from compose.yaml without a database, starts the stack on a fresh
# volume, and checks the public routes through the app container.
project=unewhaven-kb-ci
app_port="${COMPOSE_SMOKE_PORT:-3080}"
scratch="$(mktemp -d)"
created_network=false

cat > "$scratch/.env" <<ENV
POSTGRES_DB=kb_compose_test
POSTGRES_USER=kb_compose_test
POSTGRES_PASSWORD=test-only
DATABASE_URL=postgresql://kb_compose_test:test-only@unewhaven-kb-db:5432/kb_compose_test
APP_PORT=$app_port
ENV

compose() {
  docker compose --env-file "$scratch/.env" -p "$project" "$@"
}

cleanup() {
  local status=$?
  if (( status != 0 )); then
    compose ps --all >&2 || true
    compose logs --tail 80 >&2 || true
  fi
  compose down --volumes --remove-orphans >/dev/null 2>&1 || true
  if [[ "$created_network" == true ]]; then
    docker network rm proxy >/dev/null || true
  fi
  rm -rf "$scratch"
}
trap cleanup EXIT

if ! docker network inspect proxy >/dev/null 2>&1; then
  docker network create proxy >/dev/null
  created_network=true
fi

compose config --quiet
compose build
compose up --detach --wait --wait-timeout 600

# Other stacks on the shared proxy network must not reach PostgreSQL.
db_networks="$(docker inspect --format '{{range $name, $network := .NetworkSettings.Networks}}{{$name}} {{end}}' "$(compose ps -q unewhaven-kb-db)")"
if [[ "$db_networks" != "${project}_default " ]]; then
  echo "PostgreSQL should join only the stack's private network, not: $db_networks" >&2
  exit 1
fi

# By default the app's host port listens only on loopback.
app_binding="$(compose port nextjs 3000)"
if [[ "$app_binding" != "127.0.0.1:$app_port" ]]; then
  echo "The app port should be published only on 127.0.0.1, not: $app_binding" >&2
  exit 1
fi

# Both containers rotate their logs and run with the default memory and CPU limits
# (1 GiB and one CPU, in bytes and billionths of a CPU).
for service in unewhaven-kb-db nextjs; do
  limits="$(docker inspect --format '{{.HostConfig.LogConfig.Type}} {{index .HostConfig.LogConfig.Config "max-size"}} {{index .HostConfig.LogConfig.Config "max-file"}} {{.HostConfig.Memory}} {{.HostConfig.NanoCpus}}' "$(compose ps -q "$service")")"
  if [[ "$limits" != "json-file 10m 5 1073741824 1000000000" ]]; then
    echo "$service should rotate json-file logs (10m x 5) and use the default limits, not: $limits" >&2
    exit 1
  fi
done

# The builder stage read the build number and commit from .git. Check what it inlined, and that
# the runner image has neither .git nor git.
compose exec -T nextjs sh -c '! command -v git >/dev/null' || {
  echo "The app image should not include git." >&2
  exit 1
}
compose cp nextjs:/app "$scratch/app" >/dev/null
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON .github/scripts/check-build-stamp.mjs "$scratch/app"

compose exec -T unewhaven-kb-db sh -c 'psql -X -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  < .github/scripts/smoke-fixture.sql
node .github/scripts/smoke-public.mjs "http://127.0.0.1:$app_port" fresh
