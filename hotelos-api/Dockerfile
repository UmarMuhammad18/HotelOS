# Build from the repository root:  docker build -f hotelos-api/Dockerfile -t hotelos .
FROM node:22-bookworm-slim AS web
WORKDIR /build/hotelos-web
COPY hotelos-web/package.json hotelos-web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY hotelos-web/ ./
RUN npm run build

FROM node:22-bookworm-slim AS deps
WORKDIR /build/hotelos-api
COPY hotelos-api/package.json hotelos-api/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    PORT=8080 \
    DATABASE_FILE=/data/hotelos.db \
    WEB_DIST=/app/hotelos-web/dist
WORKDIR /app/hotelos-api
COPY --from=deps /build/hotelos-api/node_modules ./node_modules
COPY hotelos-api/package.json ./
COPY hotelos-api/src ./src
COPY --from=web /build/hotelos-web/dist /app/hotelos-web/dist
COPY hotelos-api/docker-entrypoint.sh /usr/local/bin/hotelos-entrypoint
RUN mkdir -p /data && chown node:node /data && chmod 755 /usr/local/bin/hotelos-entrypoint
# Starts as root only to make a freshly mounted disk writable, then drops to the node user.
ENTRYPOINT ["hotelos-entrypoint"]
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/api/health').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# Node runs directly, not through npm, so it receives SIGTERM and closes the database cleanly.
CMD ["node", "src/server.js"]
