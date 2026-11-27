FROM node:26.13.1-trixie-slim AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --no-audit --no-fund

FROM deps AS build
COPY . .
RUN npm run build

FROM node:26.13.1-trixie-slim AS runtime
ENV NODE_ENV=production PORT=8740 DATA_DIR=/data
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY server ./server
COPY shared ./shared
COPY content ./content
RUN mkdir /data && chown node:node /data
USER node
EXPOSE 8740
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=3 \
  CMD ["node", "--input-type=module", "-e", "try { const res = await fetch('http://127.0.0.1:8740/api/health'); process.exit(res.ok ? 0 : 1); } catch { process.exit(1); }"]
CMD ["node", "server/main.ts"]
