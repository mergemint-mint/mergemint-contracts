# syntax=docker/dockerfile:1
#
# Multi-stage image for the canonical frontend (see
# docs/adr-0001-frontend-canonical-directory.md).
#
# Targets:
#   dev  - Vite dev server on 0.0.0.0:5173 with hot reload. docker-compose.yml
#          bind-mounts the source tree so edits are picked up live.
#   prod - Static production build served by a lightweight static server.
#
# Build a specific target with:
#   docker build --target dev  -t frontend:dev  frontend/
#   docker build --target prod -t frontend:prod frontend/

# ---------------------------------------------------------------------------
# Base: shared Node setup and dependency installation
# ---------------------------------------------------------------------------
FROM node:20-alpine AS base

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

# ---------------------------------------------------------------------------
# Development target: Vite dev server with hot reload
# ---------------------------------------------------------------------------
FROM base AS dev

COPY . .

# node:20-alpine ships an unprivileged `node` user.
RUN chown -R node:node /app
USER node

EXPOSE 5173

# busybox wget is available on alpine; no need to install curl.
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=5 \
  CMD wget -q --spider http://127.0.0.1:5173/ || exit 1

CMD ["npx", "vite", "--host", "0.0.0.0", "--port", "5173", "--strictPort"]

# ---------------------------------------------------------------------------
# Build stage: compile the static production bundle
# ---------------------------------------------------------------------------
FROM base AS build

COPY . .
RUN npm run build

# ---------------------------------------------------------------------------
# Production target: serve the static build
# ---------------------------------------------------------------------------
FROM node:20-alpine AS prod

WORKDIR /app

# Lightweight static file server; no build tooling in the runtime image.
RUN npm install --global serve@14

COPY --from=build /app/dist ./dist

# node:20-alpine ships an unprivileged `node` user.
RUN chown -R node:node /app
USER node

EXPOSE 5173

HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=5 \
  CMD wget -q --spider http://127.0.0.1:5173/ || exit 1

CMD ["serve", "-s", "dist", "-l", "5173"]