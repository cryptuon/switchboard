# Local Compose services share the same workspace dependencies and native ABI.
FROM node:22-bookworm AS build
WORKDIR /app
COPY package*.json ./
COPY packages/ packages/
RUN npm ci --ignore-scripts --no-audit --no-fund \
 && npm rebuild bcrypt --build-from-source \
 && npm run build:core \
 && npm run build -w @switchboard/core-engine \
 && npm run build -w @switchboard/customer-api

FROM node:22-bookworm-slim
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/services ./packages/services
COPY docker/start-service.cjs ./
RUN mkdir logs && chown node:node logs
USER node
ENTRYPOINT ["node", "--min-semi-space-size=16", "--initial-old-space-size=128", "start-service.cjs"]
