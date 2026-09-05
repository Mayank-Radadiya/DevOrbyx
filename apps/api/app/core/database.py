import asyncio
import logging

import asyncpg

from app.core.config import settings
from app.core.secrets import secrets_manager

logger = logging.getLogger("devorbyx.database")

_db_pool: asyncpg.Pool | None = None


async def get_db_pool(dsn: str | None = None) -> asyncpg.Pool:
    """Returns or lazily creates a singleton asyncpg connection pool.

    Resolves connection string from Vault, settings, or provided DSN.
    Re-creates pool if the underlying event loop was closed or changed (e.g. in pytest).
    """
    global _db_pool
    current_loop = asyncio.get_running_loop()
    if _db_pool is not None:
        pool_loop = getattr(_db_pool, "_loop", None)
        if pool_loop is None or pool_loop.is_closed() or pool_loop is not current_loop:
            _db_pool = None

    if _db_pool is None:
        if not dsn:
            resolved_url = await secrets_manager.get_secret("DATABASE_URL")
            # Prefer the pooled URL (PgBouncer/Supavisor) when configured so
            # serverless workers never exhaust Postgres max_connections.
            dsn = settings.DATABASE_POOLED_URL or resolved_url or settings.DATABASE_URL
        if dsn.startswith("postgres://"):
            dsn = "postgresql://" + dsn[len("postgres://") :]
        try:
            _db_pool = await asyncpg.create_pool(
                dsn=dsn,
                min_size=settings.DATABASE_POOL_MIN_SIZE,
                max_size=settings.DATABASE_POOL_MAX_SIZE,
                command_timeout=30,
                statement_cache_size=0,
            )
            logger.info("Initialized asyncpg database connection pool")
        except Exception as exc:
            logger.error("Failed to initialize asyncpg database pool: %s", exc)
            raise
    return _db_pool


async def close_db_pool() -> None:
    """Closes the asyncpg connection pool if active."""
    global _db_pool
    if _db_pool is not None:
        try:
            pool_loop = getattr(_db_pool, "_loop", None)
            if pool_loop and not pool_loop.is_closed():
                await _db_pool.close()
            logger.info("Closed asyncpg database connection pool")
        except Exception as exc:
            logger.debug("Error closing asyncpg pool: %s", exc)
        _db_pool = None
