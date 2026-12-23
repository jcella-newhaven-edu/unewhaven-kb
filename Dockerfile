# syntax=docker/dockerfile:1

# Base image: Node 26 (LTS) on Debian 13 "trixie"
FROM node:26-trixie-slim AS base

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
