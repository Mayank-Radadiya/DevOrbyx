# DevOrbit Temporal Worker Image (Task 187)
# Build context: repo root (docker build -f apps/workers/temporal/Dockerfile .)

FROM python:3.12-slim-bookworm AS builder
COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/

WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy

# Install Python dependencies using uv from apps/api lockfile
COPY apps/api/pyproject.toml apps/api/uv.lock ./apps/api/
WORKDIR /app/apps/api
RUN uv sync --frozen --no-dev --no-install-project

FROM python:3.12-slim-bookworm

WORKDIR /app
ENV PATH="/app/apps/api/.venv/bin:$PATH" \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH="/app:/app/apps/api"

# Critical for zero-downtime deployment: tell container runtimes (Docker, K8s, Fly.io, ECS)
# to send SIGTERM so the worker intercepts it, stops polling, and drains active sandbox runs.
STOPSIGNAL SIGTERM

COPY --from=builder /app/apps/api/.venv /app/apps/api/.venv
COPY apps/api/app ./apps/api/app
COPY apps/workers/temporal ./apps/workers/temporal

CMD ["python", "-m", "apps.workers.temporal.main"]
