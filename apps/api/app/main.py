import asyncio
import logging
import uuid

import redis.asyncio as aioredis
import sentry_sdk
from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.config import settings
from app.core.exceptions import DevOrbitException
from app.core.secrets import SecretsManager, secrets_manager
from app.core.sentry import init_sentry
from app.routers.byok import router as byok_router
from app.routers.chunk import router as chunk_router
from app.routers.embed import router as embed_router
from app.routers.repos import router as repos_router
from app.routers.runs_internal import router as runs_internal_router
from app.routers.search import router as search_router
from app.routers.solvability import router as solvability_router

init_sentry()

app = FastAPI(title="DevOrbyx API", version="0.1.0")

STATUS_CODE_MAP = {
    400: "BAD_REQUEST",
    401: "UNAUTHORIZED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    405: "METHOD_NOT_ALLOWED",
    409: "CONFLICT",
    422: "VALIDATION_ERROR",
    429: "RATE_LIMITED",
    500: "INTERNAL_SERVER_ERROR",
    502: "BAD_GATEWAY",
    503: "SERVICE_UNAVAILABLE",
    504: "GATEWAY_TIMEOUT",
}


@app.middleware("http")
async def correlation_id_middleware(request: Request, call_next) -> Response:
    correlation_id = (
        request.headers.get("x-correlation-id")
        or request.headers.get("x-request-id")
        or str(uuid.uuid4())
    )
    request.state.correlation_id = correlation_id

    # Extract run_id and user_id if present
    run_id = request.headers.get("x-run-id")
    if not run_id and "/runs/" in request.url.path:
        parts = request.url.path.strip("/").split("/")
        for i, part in enumerate(parts):
            if part == "runs" and i + 1 < len(parts):
                run_id = parts[i + 1]
                break

    user_id = request.headers.get("x-user-id")
    request.state.run_id = run_id
    request.state.user_id = user_id

    try:
        if sentry_sdk.is_initialized():
            with sentry_sdk.isolation_scope() as scope:
                scope.set_tag("correlation_id", correlation_id)
                scope.set_tag("request_id", correlation_id)
                if run_id:
                    scope.set_tag("run_id", run_id)
                if user_id:
                    scope.set_tag("user_id", user_id)
                    scope.set_user({"id": user_id})
                response = await call_next(request)
        else:
            response = await call_next(request)
    except DevOrbitException as dev_exc:
        return await devorbit_exception_handler(request, dev_exc)
    except StarletteHTTPException as http_exc:
        return await http_exception_handler(request, http_exc)
    except Exception as exc:
        return await global_exception_handler(request, exc)

    response.headers["x-correlation-id"] = correlation_id
    response.headers["x-request-id"] = correlation_id
    return response


@app.exception_handler(DevOrbitException)
async def devorbit_exception_handler(request: Request, exc: DevOrbitException) -> JSONResponse:
    correlation_id = getattr(request.state, "correlation_id", str(uuid.uuid4()))
    if not exc.is_operational:
        if sentry_sdk.is_initialized():
            with sentry_sdk.isolation_scope() as scope:
                scope.set_tag("correlation_id", correlation_id)
                run_id = getattr(request.state, "run_id", None)
                if run_id:
                    scope.set_tag("run_id", run_id)
                sentry_sdk.capture_exception(exc)
        logger.error(
            "Non-operational error [correlation_id=%s]: %s",
            correlation_id,
            exc.message,
            exc_info=True,
        )
        return JSONResponse(
            status_code=500,
            content={
                "error": {
                    "code": "INTERNAL_SERVER_ERROR",
                    "message": "Internal Server Error",
                    "details": None,
                    "correlation_id": correlation_id,
                }
            },
            headers={"x-correlation-id": correlation_id, "x-request-id": correlation_id},
        )

    return JSONResponse(
        status_code=exc.status_code,
        content={
            "error": {
                "code": exc.code,
                "message": exc.message,
                "details": exc.details,
                "correlation_id": correlation_id,
            },
            "detail": exc.message,
        },
        headers={"x-correlation-id": correlation_id, "x-request-id": correlation_id},
    )


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
    correlation_id = getattr(request.state, "correlation_id", str(uuid.uuid4()))
    code = STATUS_CODE_MAP.get(exc.status_code, "HTTP_ERROR")
    message = "Internal Server Error" if exc.status_code >= 500 else str(exc.detail)
    return JSONResponse(
        status_code=exc.status_code,
        content={
            "error": {
                "code": code,
                "message": message,
                "details": None,
                "correlation_id": correlation_id,
            },
            "detail": message if exc.status_code < 500 else str(exc.detail),
        },
        headers={"x-correlation-id": correlation_id, "x-request-id": correlation_id},
    )


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    from fastapi.encoders import jsonable_encoder

    correlation_id = getattr(request.state, "correlation_id", str(uuid.uuid4()))
    errors = jsonable_encoder(exc.errors())
    return JSONResponse(
        status_code=422,
        content={
            "error": {
                "code": "VALIDATION_ERROR",
                "message": "Validation failed",
                "details": errors,
                "correlation_id": correlation_id,
            },
            "detail": errors,
        },
        headers={"x-correlation-id": correlation_id, "x-request-id": correlation_id},
    )


@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    correlation_id = getattr(request.state, "correlation_id", str(uuid.uuid4()))
    run_id = getattr(request.state, "run_id", None)
    user_id = getattr(request.state, "user_id", None)

    if sentry_sdk.is_initialized():
        with sentry_sdk.isolation_scope() as scope:
            scope.set_tag("correlation_id", correlation_id)
            if run_id:
                scope.set_tag("run_id", run_id)
            if user_id:
                scope.set_tag("user_id", user_id)
                scope.set_user({"id": user_id})
            sentry_sdk.capture_exception(exc)

    logger.error(
        "Unhandled exception [correlation_id=%s, run_id=%s, user_id=%s]: %s",
        correlation_id,
        run_id,
        user_id,
        exc,
        exc_info=True,
    )

    return JSONResponse(
        status_code=500,
        content={
            "error": {
                "code": "INTERNAL_SERVER_ERROR",
                "message": "Internal Server Error",
                "details": None,
                "correlation_id": correlation_id,
            }
        },
        headers={"x-correlation-id": correlation_id, "x-request-id": correlation_id},
    )


app.include_router(repos_router)
app.include_router(chunk_router)
app.include_router(embed_router)
app.include_router(search_router)
app.include_router(runs_internal_router)
app.include_router(byok_router)
app.include_router(solvability_router)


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
