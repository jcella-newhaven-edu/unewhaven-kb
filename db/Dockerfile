# syntax=docker/dockerfile:1
FROM postgres:19-bookworm@sha256:4c736732289da844c2ab892451adc1a6e376e7d0ac54ca9571a2e1cfd14176a1

# PostgreSQL runs these in name order on a fresh volume: the full schema, any migrations made after
# it, then the seed. Migration names start with three digits, so they sort between 000 and 999.
ARG POSTGRES_SEED_FILE=./db/dev-seed.sql
COPY --chmod=0644 db/schema.sql /docker-entrypoint-initdb.d/000-schema.sql
# db/migrations may hold no SQL files, and holds a README, so stage the directory and install only
# its *.sql files.
COPY db/migrations/ /tmp/migrations/
RUN set -eu; \
    for migration in /tmp/migrations/*.sql; do \
        [ -e "$migration" ] || continue; \
        name="${migration##*/}"; \
        case "$name" in \
            000-*|999-*|[!0-9]*|?[!0-9]*|??[!0-9]*|???[!-]*) \
                echo "db/migrations/$name: name it NNN-description.sql, numbered from 001 to 998." >&2; \
                exit 1;; \
        esac; \
        install -m 0644 "$migration" /docker-entrypoint-initdb.d/; \
    done; \
    rm -rf /tmp/migrations
COPY --chmod=0644 ["${POSTGRES_SEED_FILE}", "/docker-entrypoint-initdb.d/999-content.sql"]
