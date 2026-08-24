# SSE relay — bun runtime, monorepo context (build from repo root:
# docker build -f services/sse-relay/Dockerfile .)
FROM oven/bun:1-slim
WORKDIR /app

COPY bun.lock package.json ./
COPY services/sse-relay/package.json services/sse-relay/
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/configs/package.json packages/configs/
RUN bun install --frozen-lockfile

COPY services/sse-relay/src services/sse-relay/src
COPY packages/shared-types/src packages/shared-types/src
COPY packages/shared-types/tsconfig.json packages/shared-types/tsconfig.json

EXPOSE 4001
CMD ["bun", "services/sse-relay/src/index.ts"]
