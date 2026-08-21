import asyncio
import logging

import asyncpg

from app.core.config import settings
from app.core.secrets import secrets_manager

logger = logging.getLogger("devorbyx.database")

_db_pool: asyncpg.Pool | None = None
_pool_lock = asyncio.Lock()


async def get_db_pool(dsn: str | None = None) -> asyncpg.Pool:
    """Returns or lazily creates a singleton asyncpg connection pool.

    Resolves connection string from Vault, settings, or provided DSN.
    """
    global _db_pool
    if _db_pool is None:
        async with _pool_lock:
            if _db_pool is None:
                if not dsn:
                    resolved_url = await secrets_manager.get_secret("DATABASE_URL")
                    dsn = resolved_url or settings.DATABASE_URL
                if dsn.startswith("postgres://"):
                    dsn = "postgresql://" + dsn[len("postgres://") :]
                try:
                    _db_pool = await asyncpg.create_pool(
                        dsn=dsn,
                        min_size=1,
                        max_size=10,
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
            await _db_pool.close()
            logger.info("Closed asyncpg database connection pool")
        except Exception as exc:
            logger.debug("Error closing asyncpg pool: %s", exc)
        _db_pool = None
