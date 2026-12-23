# syntax=docker/dockerfile:1
FROM postgres:19-bookworm@sha256:4c736732289da844c2ab892451adc1a6e376e7d0ac54ca9571a2e1cfd14176a1

# PostgreSQL runs these in name order on a fresh volume: the schema, every migration, then the seed.
# Migration names start with three digits, so they sort between 000 and 999.
ARG POSTGRES_SEED_FILE=./db/dev-seed.sql
COPY --chmod=0644 db/schema.sql /docker-entrypoint-initdb.d/000-schema.sql
COPY --chmod=0644 db/migrations/*.sql /docker-entrypoint-initdb.d/
COPY --chmod=0644 ["${POSTGRES_SEED_FILE}", "/docker-entrypoint-initdb.d/999-content.sql"]
