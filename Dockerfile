# syntax=docker/dockerfile:1

# Base image: Node 26 (LTS) on Debian 13 "trixie", pinned by digest so every build uses the same
# image. Dependabot opens a pull request when the tag moves (see .github/dependabot.yml).
FROM node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS base

# Node 26 ships with an older npm; upgrade to the latest.
RUN npm install -g npm@12.2.3 && npm cache clean --force

# Install dependencies
FROM base AS deps
WORKDIR /app

COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

# Build the app. Pages read PostgreSQL at request time, so the build needs no database.
FROM base AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

RUN chown node:node /app
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node . .

USER node
# The commit the site shows. Docker builds can't see .git, so pass it in with
# --build-arg BUILD_COMMIT=$(git rev-parse HEAD); see "Version and build number" in the README.
ARG BUILD_COMMIT=
RUN npm run build

# Production image
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static

USER node
RUN mkdir -p .next/cache

EXPOSE 3000

CMD ["node", "server.js"]
