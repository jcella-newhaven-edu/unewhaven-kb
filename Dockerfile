# syntax=docker/dockerfile:1

# Base image: Node 26 (LTS) on Debian 13 "trixie", pinned by digest so every build uses the same
# image. Dependabot opens a pull request when the tag moves (see .github/dependabot.yml).
FROM node:26-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS base

# Node 26 ships with an older npm; pin a newer one. Dependabot doesn't update this line, so bump
# it by hand.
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

# The build reads the build number (the commit count) and the commit from .git, which only this
# stage has. The runner copies just the build output, so neither git nor .git reaches it.
RUN apt-get update \
  && apt-get install -y --no-install-recommends git \
  && rm -rf /var/lib/apt/lists/*

RUN chown node:node /app
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node . .

USER node
# Set these to override what git reports, or when the build context has no .git or only a
# shallow clone; see "Version and build number" in the README.
ARG BUILD_NUMBER=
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

# Uploaded images are stored here, on the article-images volume in compose.yaml. A new named volume
# takes this directory's owner, so the app, which runs as node, can write to it.
RUN mkdir -p /app/data/article-images && chown -R node:node /app/data

USER node

EXPOSE 3000

CMD ["node", "server.js"]
