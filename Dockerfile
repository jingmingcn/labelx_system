FROM --platform=$BUILDPLATFORM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm test && npm run build && install -d -m 0700 /empty-data

FROM node:24-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production VOXEL_DATA_DIR=/data VOXEL_CONTAINER=1 PORT=4173
COPY --from=build --chown=node:node /empty-data /data
COPY --from=build /app/dist ./dist
COPY accounts.mjs ai.mjs lan.mjs samples.mjs server.mjs settings.mjs workspace.mjs ./
COPY scripts/init-admin.mjs ./scripts/
USER node
VOLUME ["/data"]
EXPOSE 4173
HEALTHCHECK --interval=15s --timeout=5s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4173/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "server.mjs"]
