"""Unit tests for FastAPI structured error handling, masking, and Sentry tracking (Task 151)."""

from unittest.mock import patch

import httpx
import pytest
from fastapi import APIRouter
from pydantic import BaseModel

from app.core.exceptions import (
    BadRequestException,
    DatabaseConnectionError,
    ForbiddenException,
    NotFoundException,
    UnauthorizedException,
)
from app.main import app

error_probe_router = APIRouter(prefix="/test-errors")


class SampleBody(BaseModel):
    name: str
    count: int


@error_probe_router.get("/db-error")
async def trigger_db_error():
    sensitive_url = "postgresql://postgres:super_secret_db_pass_999@internal-cluster.db.prod:5432/devorbyx_production"
    raise DatabaseConnectionError(f"Failed to connect to cluster: {sensitive_url}")


@error_probe_router.get("/unhandled-error")
async def trigger_unhandled_error():
    raise RuntimeError("Unexpected internal crash with raw key sk-live-999888777")


@error_probe_router.get("/operational-bad-request")
async def trigger_bad_request():
    raise BadRequestException("Invalid parameter 'sort_order'", details={"field": "sort_order"})


@error_probe_router.get("/operational-not-found")
async def trigger_not_found():
    raise NotFoundException("Repository not found")


@error_probe_router.get("/operational-unauthorized")
async def trigger_unauthorized():
    raise UnauthorizedException("Token has expired")


@error_probe_router.get("/operational-forbidden")
async def trigger_forbidden():
    raise ForbiddenException("Owner permission required")


@error_probe_router.post("/validation-error")
async def trigger_validation_error(body: SampleBody):
    return {"received": body.name}


app.include_router(error_probe_router)


@pytest.mark.asyncio
async def test_error_masking_acceptance_criteria():
    """The Error Masking Test:
    Feed a mock DatabaseConnectionError containing a sensitive connection string.
    Assert that the resulting HTTP response returns a sanitized 500 status with
    a safe message ("Internal Server Error") and that the sensitive connection string
    is completely absent from the JSON body.
    """
    sensitive_str = "super_secret_db_pass_999"
    sensitive_host = "internal-cluster.db.prod"

    with (
        patch("sentry_sdk.is_initialized", return_value=True),
        patch("sentry_sdk.capture_exception") as mock_capture,
    ):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            response = await client.get(
                "/test-errors/db-error",
                headers={"x-correlation-id": "test-corr-id-123"},
            )

            assert response.status_code == 500
            assert response.headers.get("x-correlation-id") == "test-corr-id-123"

            data = response.json()
            assert "error" in data
            err = data["error"]

            # Safe standard shape
            assert err["code"] == "INTERNAL_SERVER_ERROR"
            assert err["message"] == "Internal Server Error"
            assert err["details"] is None
            assert err["correlation_id"] == "test-corr-id-123"

            # Verify NO sensitive leakage
            raw_body = response.text
            assert sensitive_str not in raw_body
            assert sensitive_host not in raw_body
            assert "DatabaseConnectionError" not in raw_body

            mock_capture.assert_called_once()


@pytest.mark.asyncio
async def test_unhandled_exception_sanitized_and_tracked():
    """Unhandled standard exceptions are sanitized and reported to Sentry."""
    secret_key = "sk-live-999888777"

    with (
        patch("sentry_sdk.is_initialized", return_value=True),
        patch("sentry_sdk.capture_exception") as mock_capture,
    ):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            response = await client.get(
                "/test-errors/unhandled-error",
                headers={"x-request-id": "req-xyz-999"},
            )

            assert response.status_code == 500
            data = response.json()
            assert data["error"]["code"] == "INTERNAL_SERVER_ERROR"
            assert data["error"]["message"] == "Internal Server Error"
            assert data["error"]["details"] is None
            assert secret_key not in response.text
            mock_capture.assert_called_once()


@pytest.mark.asyncio
async def test_operational_exceptions_return_standard_shape():
    """Operational DevOrbitExceptions return proper HTTP status codes, codes, and messages."""
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        # 400 Bad Request
        res400 = await client.get("/test-errors/operational-bad-request")
        assert res400.status_code == 400
        d400 = res400.json()["error"]
        assert d400["code"] == "BAD_REQUEST"
        assert d400["message"] == "Invalid parameter 'sort_order'"
        assert d400["details"] == {"field": "sort_order"}

        # 404 Not Found
        res404 = await client.get("/test-errors/operational-not-found")
        assert res404.status_code == 404
        d404 = res404.json()["error"]
        assert d404["code"] == "NOT_FOUND"
        assert d404["message"] == "Repository not found"

        # 401 Unauthorized
        res401 = await client.get("/test-errors/operational-unauthorized")
        assert res401.status_code == 401
        d401 = res401.json()["error"]
        assert d401["code"] == "UNAUTHORIZED"
        assert d401["message"] == "Token has expired"

        # 403 Forbidden
        res403 = await client.get("/test-errors/operational-forbidden")
        assert res403.status_code == 403
        d403 = res403.json()["error"]
        assert d403["code"] == "FORBIDDEN"
        assert d403["message"] == "Owner permission required"


@pytest.mark.asyncio
async def test_validation_error_mapped_to_standard_shape():
    """FastAPI / Pydantic validation error returns 422 with structured details."""
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        # Invalid body (missing count, wrong types)
        response = await client.post("/test-errors/validation-error", json={"name": 12345})
        assert response.status_code == 422
        data = response.json()["error"]
        assert data["code"] == "VALIDATION_ERROR"
        assert data["message"] == "Validation failed"
        assert isinstance(data["details"], list)
