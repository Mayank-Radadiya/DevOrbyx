# DevOrbit Next.js Web Tier Image (Task 188)
# Multi-stage production container for Google Kubernetes Engine (GKE)
# Build context: repo root (docker build -f apps/web/Dockerfile .)

# Stage 1: Dependency resolution
FROM oven/bun:1.4.0 AS deps
WORKDIR /app

# Copy root workspace and package manifests
COPY package.json bun.lock ./
COPY packages/ ./packages/
COPY apps/web/package.json ./apps/web/

# Install workspace dependencies with frozen lockfile
RUN bun install --frozen-lockfile

# Stage 2: Build Next.js application
FROM oven/bun:1.4.0 AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages ./packages
COPY . .

ENV NEXT_TELEMETRY_DISABLED=1 \
    NODE_ENV=production

# Run Next.js standalone build
RUN bun run --filter=@devorbyx/web build

# Stage 3: Minimal Production Runtime
FROM node:20-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME="0.0.0.0"

# Non-root user for security hardening
RUN groupadd --system --gid 1001 nodejs && \
    useradd --system --uid 1001 --gid nodejs nextjs

# Create cache directory with correct ownership
RUN mkdir -p /app/apps/web/.next/cache && \
    chown -R nextjs:nodejs /app

# Copy standalone build and static assets
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=nextjs:nodejs /app/apps/web/public ./apps/web/public

USER nextjs

EXPOSE 3000

# Ensure container runtimes send SIGTERM for graceful connection draining
STOPSIGNAL SIGTERM

# Start standalone Next.js server
CMD ["node", "apps/web/server.js"]
