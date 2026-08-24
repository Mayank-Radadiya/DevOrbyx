import redis.asyncio as aioredis
from fastapi import FastAPI, HTTPException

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


@app.get("/health")
async def health() -> dict:
    return {"status": "ok", "service": "api"}


@app.get("/health/redis")
async def health_redis() -> dict:
    try:
        client = aioredis.from_url(settings.REDIS_URL)
        pong = await client.ping()
        await client.aclose()
        return {"status": "ok", "redis": pong}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e)) from e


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
