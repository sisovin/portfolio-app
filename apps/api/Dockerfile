FROM node:22.16.0-bookworm-slim AS build
WORKDIR /app

# Install from the monorepo lockfile so native optional dependencies resolve
# for the Linux production runtime.
COPY package.json package-lock.json ./
COPY apps/api/package.json ./apps/api/package.json
COPY apps/web/package.json ./apps/web/package.json
RUN npm ci

COPY apps/api ./apps/api
RUN npm run build -w @portfolio/api
RUN npm prune --omit=dev

FROM node:22.16.0-bookworm-slim AS runtime
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=10000 \
    DATABASE_PATH=/var/data/portfolio.sqlite

WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends gosu ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/apps/api/package.json ./apps/api/package.json
COPY --from=build --chown=node:node /app/apps/api/dist ./apps/api/dist
COPY apps/api/docker-entrypoint.sh /usr/local/bin/portfolio-api-entrypoint
RUN chmod 0755 /usr/local/bin/portfolio-api-entrypoint

EXPOSE 10000
ENTRYPOINT ["/usr/local/bin/portfolio-api-entrypoint"]
