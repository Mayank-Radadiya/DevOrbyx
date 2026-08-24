# LiteLLM proxy + asyncpg for infra/litellm_hooks.py DB persistence.
# Base image ships without asyncpg (and without pip/apt); build the wheel
# in python:3.13-slim and drop it into the litellm venv's site-packages.
FROM python:3.13-slim AS builder
RUN pip install --no-cache-dir --target=/opt/pydeps asyncpg==0.30.0

FROM ghcr.io/berriai/litellm:main-latest
COPY --from=builder /opt/pydeps /app/.venv/lib/python3.13/site-packages
