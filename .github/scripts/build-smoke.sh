#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."

scratch="$(mktemp -d)"
db_container=
app_pid=
cleanup() {
  local status=$?
  if (( status != 0 )) && [[ -f "$scratch/app.log" ]]; then
    cat "$scratch/app.log" >&2
  fi
  if [[ -n "$app_pid" ]]; then
    kill "$app_pid" 2>/dev/null || true
    wait "$app_pid" 2>/dev/null || true
  fi
  if [[ -n "$db_container" ]]; then
    if (( status != 0 )); then
      docker logs --tail 40 "$db_container" >&2 || true
    fi
    docker rm -f "$db_container" >/dev/null || true
  fi
  rm -rf "$scratch"
}
trap cleanup EXIT

export NEXT_TELEMETRY_DISABLED=1

# Pages read PostgreSQL only at request time, so build before any database exists.
# The build counts commits for the build number, so CI checks out the full history; in GitHub
# Actions it reads the commit from GITHUB_SHA.
env -u DATABASE_URL npm run build
cp -a public .next/standalone/
cp -a .next/static .next/standalone/.next/
node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON .github/scripts/check-build-stamp.mjs .next/standalone

docker build --file db/Dockerfile --iidfile "$scratch/db-image" .
db_image="$(cat "$scratch/db-image")"

# A fresh volume runs the schema, any migrations in name order, and then the seed.
expected_init="$(
  shopt -s nullglob
  printf '%s\n' 000-schema.sql
  for migration in db/migrations/*.sql; do printf '%s\n' "${migration##*/}"; done
  printf '%s\n' 999-content.sql
)"
actual_init="$(docker run --rm --entrypoint bash "$db_image" -c 'cd /docker-entrypoint-initdb.d && printf "%s\n" *')"
if [[ "$actual_init" != "$expected_init" ]]; then
  printf 'Unexpected database init order:\n%s\n' "$actual_init" >&2
  exit 1
fi

db_container="$(docker run --detach --publish 127.0.0.1::5432 --tmpfs /var/lib/postgresql:rw \
  --env POSTGRES_USER=kb_deployment_test --env POSTGRES_PASSWORD=test-only --env POSTGRES_DB=kb_deployment_test \
  "$db_image")"
db_port="$(docker inspect --format '{{(index (index .NetworkSettings.Ports "5432/tcp") 0).HostPort}}' "$db_container")"
export DATABASE_URL="postgresql://kb_deployment_test:test-only@127.0.0.1:$db_port/kb_deployment_test"

db_ready=false
for attempt in {1..60}; do
  if docker exec "$db_container" pg_isready -q -h 127.0.0.1 -U kb_deployment_test -d kb_deployment_test; then
    db_ready=true
    break
  fi
  sleep 1
done
if [[ "$db_ready" != true ]]; then
  echo "PostgreSQL did not become ready." >&2
  exit 1
fi

psql_fixture() {
  docker exec -i "$db_container" psql -X -q -v ON_ERROR_STOP=1 -U kb_deployment_test -d kb_deployment_test "$@"
}

psql_fixture >/dev/null <<'SQL'
SELECT query_date, query, hits FROM search_no_result_daily LIMIT 0;
SELECT last_reviewed_at, last_reviewer_id, review_version FROM articles LIMIT 0;
SELECT mergeable, merged_since FROM article_revisions LIMIT 0;
SELECT query_date, client_hash, query FROM search_no_result_clients LIMIT 0;
SELECT byte_size, sha256, width, height FROM article_images LIMIT 0;
SQL
psql_fixture < .github/scripts/smoke-fixture.sql

app_port="${DEPLOYMENT_SMOKE_PORT:-4387}"
# The standalone server runs in production mode, whose default image directory is the Docker
# image's /app/data/article-images; outside Docker, use a scratch directory.
export ARTICLE_IMAGE_DIR="$scratch/article-images"
HOSTNAME=127.0.0.1 PORT="$app_port" node .next/standalone/server.js > "$scratch/app.log" 2>&1 &
app_pid=$!
node .github/scripts/smoke-public.mjs "http://127.0.0.1:$app_port"

# The server checked the image store at startup (instrumentation.ts), which loads sharp.
for attempt in {1..20}; do
  if grep -q '"message":"Checked the article image store.".*"writable":true' "$scratch/app.log"; then break; fi
  sleep 1
done
grep -q '"message":"Checked the article image store.".*"writable":true' "$scratch/app.log" || {
  echo "The server did not log a writable image store at startup." >&2
  exit 1
}
