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

# Neither container can gain privileges through setuid binaries, and the app drops every
# capability. PostgreSQL keeps its defaults, which its entrypoint needs to switch users.
for service in unewhaven-kb-db nextjs; do
  security_opt="$(docker inspect --format '{{json .HostConfig.SecurityOpt}}' "$(compose ps -q "$service")")"
  if [[ "$security_opt" != *'"no-new-privileges:true"'* ]]; then
    echo "$service should run with no-new-privileges, not: $security_opt" >&2
    exit 1
  fi
done
cap_drop="$(docker inspect --format '{{json .HostConfig.CapDrop}}' "$(compose ps -q nextjs)")"
if [[ "$cap_drop" != *ALL* ]]; then
  echo "The app should drop every capability, not: $cap_drop" >&2
  exit 1
fi

# The builder stage read the build number and commit from .git. Check what it inlined, and that
# the runner image has neither .git nor git.
compose exec -T nextjs sh -c '! command -v git >/dev/null' || {
  echo "The app image should not include git." >&2
  exit 1
}
# The image library loads and works in the app image, which needs its Linux binaries in the
# standalone output, and the app user can write to the image volume.
compose exec -T nextjs node -e "require('sharp')({ create: { width: 2, height: 2, channels: 3, background: '#fff' } }).png().toBuffer().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); })" || {
  echo "The app image could not load sharp." >&2
  exit 1
}
compose exec -T nextjs sh -c 'probe=/app/data/article-images/.write-test && touch "$probe" && rm "$probe"' || {
  echo "The app user should be able to write to /app/data/article-images." >&2
  exit 1
}
image_mount="$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/app/data/article-images"}}{{.Type}} {{.Name}}{{end}}{{end}}' "$(compose ps -q nextjs)")"
if [[ "$image_mount" != "volume ${project}_article-images" ]]; then
  echo "Images should be stored on the article-images volume, not: $image_mount" >&2
  exit 1
fi
# Captured first: with pipefail, grep -q stopping early could fail the pipe.
app_log="$(compose logs nextjs)"
if [[ "$app_log" != *'"message":"Checked the article image store."'*'"writable":true'* ]]; then
  echo "The app did not log a writable image store at startup." >&2
  exit 1
fi

compose cp nextjs:/app "$scratch/app" >/dev/null
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON .github/scripts/check-build-stamp.mjs "$scratch/app"

compose exec -T unewhaven-kb-db sh -c 'psql -X -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' \
  < .github/scripts/smoke-fixture.sql
node .github/scripts/smoke-public.mjs "http://127.0.0.1:$app_port"
