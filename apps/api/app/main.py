import asyncio
import logging

import redis.asyncio as aioredis
from fastapi import FastAPI
from fastapi.responses import JSONResponse

from app.core.config import settings
from app.core.secrets import SecretsManager, secrets_manager
from app.core.sentry import init_sentry
from app.routers.byok import router as byok_router
from app.routers.chunk import router as chunk_router
from app.routers.embed import router as embed_router
from app.routers.repos import router as repos_router
from app.routers.runs_internal import router as runs_internal_router
from app.routers.search import router as search_router

init_sentry()

app = FastAPI(title="DevOrbyx API", version="0.1.0")
app.include_router(repos_router)
app.include_router(chunk_router)
app.include_router(embed_router)
app.include_router(search_router)
app.include_router(runs_internal_router)
app.include_router(byok_router)


logger = logging.getLogger("devorbyx.health")

HEALTH_TIMEOUT_SECONDS = 2.5


async def _check_db() -> bool:
    try:
        from app.core.database import get_db_pool

        async def _ping() -> None:
            pool = await get_db_pool()
            await pool.fetchval("SELECT 1")

        await asyncio.wait_for(_ping(), timeout=HEALTH_TIMEOUT_SECONDS)
        return True
    except Exception as exc:
        logger.warning("health db check failed: %s", type(exc).__name__)
        return False


async def _check_redis() -> bool:
    closable: aioredis.Redis | None = None
    try:
        closable = aioredis.from_url(
            settings.REDIS_URL,
            socket_connect_timeout=2,
            socket_timeout=2,
        )
        assert closable is not None
        await asyncio.wait_for(closable.ping(), timeout=HEALTH_TIMEOUT_SECONDS)
        return True
    except Exception as exc:
        logger.warning("health redis check failed: %s", type(exc).__name__)
        return False
    finally:
        if closable is not None:
            try:
                await closable.aclose()  # type: ignore[func-returns-value]
            except Exception:
                pass


@app.get("/health")
async def health() -> JSONResponse:
    db_ok, redis_ok = await asyncio.gather(_check_db(), _check_redis())
    ok = db_ok and redis_ok
    return JSONResponse(
        status_code=200 if ok else 503,
        content={
            "status": "ok" if ok else "error",
            "db": "ok" if db_ok else "error",
            "redis": "ok" if redis_ok else "error",
        },
    )


@app.get("/health/redis")
async def health_redis() -> JSONResponse:
    redis_ok = await _check_redis()
    return JSONResponse(
        status_code=200 if redis_ok else 503,
        content={"status": "ok" if redis_ok else "error", "redis": redis_ok},
    )


@app.get("/health/secrets")
async def health_secrets() -> dict:
    """Diagnostic health route for secrets management connectivity and resolution."""
    vault_health = await secrets_manager.check_health()

    # Attempt to resolve essential secrets (checking Vault with local settings fallback)
    db_url = await secrets_manager.get_secret("DATABASE_URL")
    redis_url = await secrets_manager.get_secret("REDIS_URL")
    auth_secret = await secrets_manager.get_secret("AUTH_SECRET")
    anthropic_key = await secrets_manager.get_secret("ANTHROPIC_API_KEY")
    openai_key = await secrets_manager.get_secret("OPENAI_API_KEY")

    return {
        "status": "ok" if vault_health["ok"] else "healthy_fallback",
        "environment": settings.ENVIRONMENT,
        "vault": vault_health,
        "resolved_secrets": {
            "DATABASE_URL": SecretsManager.mask_secret(db_url),
            "REDIS_URL": SecretsManager.mask_secret(redis_url),
            "AUTH_SECRET": SecretsManager.mask_secret(auth_secret),
            "ANTHROPIC_API_KEY": SecretsManager.mask_secret(anthropic_key)
            if anthropic_key
            else "not_configured",
            "OPENAI_API_KEY": SecretsManager.mask_secret(openai_key)
            if openai_key
            else "not_configured",
            "GITHUB_APP_ID": "[CONFIGURED]" if settings.GITHUB_APP_ID else "[UNSET]",
        },
    }
