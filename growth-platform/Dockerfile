FROM node:22-alpine

ENV NODE_ENV=production \
    GROWTH_PLATFORM_ENV=production \
    GROWTH_PLATFORM_HOST=0.0.0.0 \
    GROWTH_PLATFORM_PORT=4100 \
    GROWTH_PLATFORM_DB_PATH=/data/growth-platform.sqlite

WORKDIR /app
COPY --chown=node:node package.json ./
COPY --chown=node:node migrations ./migrations
COPY --chown=node:node public ./public
COPY --chown=node:node scripts ./scripts
COPY --chown=node:node src ./src
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 4100
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD wget -qO- http://127.0.0.1:4100/health || exit 1
CMD ["node", "src/production-server.js"]
