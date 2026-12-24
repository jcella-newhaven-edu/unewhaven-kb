#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/../.."

scenario="${1:-}"
if [[ "$scenario" != fresh && "$scenario" != upgrade ]]; then
  echo "Usage: bash .github/scripts/deployment-smoke.sh {fresh|upgrade}" >&2
  exit 2
fi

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
# In GitHub Actions the build reads the commit it shows from GITHUB_SHA.
env -u DATABASE_URL npm run build
cp -a public .next/standalone/
cp -a .next/static .next/standalone/.next/

if [[ "$scenario" == fresh ]]; then
  docker build --file db/Dockerfile --iidfile "$scratch/db-image" .
  db_image="$(cat "$scratch/db-image")"

  # A fresh volume runs the schema, every migration in order, and then the seed.
  expected_init="$(printf '%s\n' 000-schema.sql; (cd db/migrations && printf '%s\n' *.sql); printf '%s\n' 999-content.sql)"
  actual_init="$(docker run --rm --entrypoint bash "$db_image" -c 'cd /docker-entrypoint-initdb.d && printf "%s\n" *')"
  if [[ "$actual_init" != "$expected_init" ]]; then
    printf 'Unexpected database init order:\n%s\n' "$actual_init" >&2
    exit 1
  fi
else
  db_image="$(awk '$1 == "FROM" { print $2; exit }' db/Dockerfile)"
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

article_snapshot() {
  psql_fixture -At <<'SQL'
SELECT jsonb_build_object(
    'article', jsonb_build_array(a.slug, a.title, a.summary, a.topic_slug, a.body, a.body_text, a.published,
                                 a.updated, a.published_at, a.owner_id, a.review_due_on),
    'topics', (SELECT jsonb_agg(m.topic_slug ORDER BY m.topic_slug)
               FROM article_topic_memberships m WHERE m.article_slug = a.slug),
    'revisions', (SELECT jsonb_agg(to_jsonb(r) - 'mergeable' - 'merged_since' ORDER BY r.id) FROM article_revisions r WHERE r.article_slug = a.slug)
)
FROM articles a
WHERE a.slug = 'cloud-dev-reset-password';
SQL
}

if [[ "$scenario" == upgrade ]]; then
  psql_fixture < db/schema.sql
  psql_fixture < db/dev-seed.sql
  for migration in db/migrations/00[1-5]-*.sql; do
    psql_fixture < "$migration"
  done
  psql_fixture <<'SQL'
INSERT INTO topics (slug, title) VALUES ('ci-legacy-topic', 'Legacy support topic');
INSERT INTO article_topics (article_slug, topic_slug) VALUES ('cloud-dev-reset-password', 'ci-legacy-topic');
UPDATE articles
SET summary = 'An editorial summary from an existing deployment.',
    published_at = updated,
    review_due_on = DATE '2026-07-01'
WHERE slug = 'cloud-dev-reset-password';
SQL
  before="$(article_snapshot)"
  if [[ -z "$before" ]]; then
    echo "The pre-upgrade fixture article is missing." >&2
    exit 1
  fi

  for migration in db/migrations/*.sql; do
    psql_fixture < "$migration"
  done
  if [[ "$(article_snapshot)" != "$before" ]]; then
    echo "Migration changed the existing article, its topic assignments, or its revision history." >&2
    exit 1
  fi
  echo "Existing article, topic assignments, and revision history survived the upgrade."
fi

psql_fixture >/dev/null <<'SQL'
SELECT query_date, query, hits FROM search_no_result_daily LIMIT 0;
SELECT last_reviewed_at, last_reviewer_id, review_version FROM articles LIMIT 0;
SELECT mergeable, merged_since FROM article_revisions LIMIT 0;
SELECT query_date, client_hash, query FROM search_no_result_clients LIMIT 0;
DO $$
BEGIN
    IF to_regclass('admin_oidc_transactions') IS NOT NULL THEN
        RAISE EXCEPTION 'admin_oidc_transactions should have been dropped';
    END IF;
END
$$;
SQL
psql_fixture < .github/scripts/smoke-fixture.sql

app_port="${DEPLOYMENT_SMOKE_PORT:-4387}"
HOSTNAME=127.0.0.1 PORT="$app_port" node .next/standalone/server.js > "$scratch/app.log" 2>&1 &
app_pid=$!
node .github/scripts/smoke-public.mjs "http://127.0.0.1:$app_port" "$scenario"
