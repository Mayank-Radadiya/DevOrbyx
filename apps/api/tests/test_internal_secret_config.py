from collections.abc import Awaitable, Callable
from typing import Any
from unittest.mock import AsyncMock, MagicMock

import httpx
import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.activities import pr_review, run_execution, run_publish
from app.activities.data_export import notify_user_data_export_activity
from app.activities.email_activities import send_email_gate_notification_activity
from app.activities.github_activities import post_issue_clarification_comment_activity
from app.activities.issue_triage import publish_issue_triage_activity
from app.activities.notifications import send_in_app_notification_activity
from app.activities.secret_scan import dispatch_secret_alert_activity
from app.activities.slack_notifications import send_slack_gate_notification_activity
from app.core.config import Settings, settings
from app.security.internal_auth import verify_internal_api_secret
from app.services.sandbox.base import ExecResult, SandboxHandle

ID = "11111111-1111-4111-8111-111111111111"


@pytest.mark.parametrize("secret", [None, "", "   "])
def test_api_production_requires_internal_secret(
    monkeypatch: pytest.MonkeyPatch, secret: str | None
) -> None:
    monkeypatch.delenv("INTERNAL_API_SECRET", raising=False)
    config: dict[str, Any] = {
        "ENVIRONMENT": "production",
        "DATABASE_URL": "postgresql://db.unit.test/app",
        "REDIS_URL": "redis://cache.unit.test:6379",
        "TEMPORAL_ADDRESS": "temporal.unit.test:7233",
        "NEXT_PUBLIC_APP_URL": "https://web.unit.test",
        "AUTH_SECRET": "test-auth-config",
        "JWT_SECRET": "test-jwt-config",
        "ENCRYPTION_KEY": "test-encryption-config",
    }
    if secret is not None:
        config["INTERNAL_API_SECRET"] = secret

    with pytest.raises(ValidationError, match="INTERNAL_API_SECRET is not configured"):
        Settings(_env_file=None, **config)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("configured", "presented", "status"),
    [
        ("", "supplied-secret", 403),
        ("   ", "   ", 403),
        ("configured-test-key", None, 401),
        ("configured-test-key", "different-test-key", 403),
        ("configured-test-key", "tést", 403),
    ],
)
async def test_api_rejects_unconfigured_or_invalid_auth(
    monkeypatch: pytest.MonkeyPatch, configured: str, presented: str | None, status: int
) -> None:
    monkeypatch.setattr(settings, "INTERNAL_API_SECRET", configured)
    with pytest.raises(HTTPException) as error:
        await verify_internal_api_secret(presented)
    assert error.value.status_code == status


@pytest.mark.asyncio
async def test_api_accepts_the_configured_credential(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "INTERNAL_API_SECRET", " configured-test-key ")
    assert await verify_internal_api_secret("configured-test-key") == "configured-test-key"


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("activity", "args", "kwargs"),
    [
        (send_email_gate_notification_activity, ({},), {}),
        (send_slack_gate_notification_activity, ({},), {}),
        (send_in_app_notification_activity, ({"user_id": ID},), {}),
        (dispatch_secret_alert_activity, ({"org_id": ID, "commit_sha": "test"},), {}),
        (
            notify_user_data_export_activity,
            ({"user_id": ID, "download_url": "https://unit.test"},),
            {},
        ),
        (
            publish_issue_triage_activity,
            (ID, ID, 1, "test response"),
            {"installation_id": 1, "repo_full_name": "unit/test"},
        ),
        (
            post_issue_clarification_comment_activity,
            (ID, ID, 1, "test comment"),
            {"installation_id": 1, "repo_full_name": "unit/test"},
        ),
        (
            pr_review.publish_pr_review_activity,
            (ID, ID, 1, "test", "unit/test", "test summary"),
            {"installation_id": 1},
        ),
    ],
    ids=["email", "slack", "notification", "secret-alert", "export", "triage", "comment", "review"],
)
async def test_activity_fails_before_http_without_internal_secret(
    monkeypatch: pytest.MonkeyPatch,
    activity: Callable[..., Awaitable[dict[str, Any]]],
    args: tuple[Any, ...],
    kwargs: dict[str, Any],
) -> None:
    monkeypatch.setattr(pr_review, "get_db_pool", AsyncMock(return_value=None))
    monkeypatch.setattr(settings, "INTERNAL_API_SECRET", "   ")
    client = MagicMock()
    response = MagicMock(status_code=200)
    client.return_value.__aenter__.return_value.post = AsyncMock(return_value=response)
    monkeypatch.setattr(httpx, "AsyncClient", client)

    with pytest.raises(RuntimeError, match="INTERNAL_API_SECRET is not configured"):
        await activity(*args, **kwargs)
    client.assert_not_called()


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("module", "activity", "args", "outcome"),
    [
        (run_publish, run_publish.create_pr_activity, (ID, ID), "skipped"),
        (run_execution, run_execution.cleanup_run_branch_activity, (ID,), "cleaned"),
    ],
    ids=["publish", "cleanup"],
)
async def test_best_effort_activity_reports_missing_secret_without_http(
    monkeypatch: pytest.MonkeyPatch,
    module: Any,
    activity: Callable[..., Awaitable[dict[str, Any]]],
    args: tuple[str, ...],
    outcome: str,
) -> None:
    pool = MagicMock()
    connection = pool.acquire.return_value.__aenter__.return_value
    connection.fetchrow = AsyncMock(
        return_value={
            "sandbox_id": None,
            "branch_name": "test-branch",
            "default_branch": "main",
            "repo_id": ID,
            "pr_number": 1,
        }
    )
    connection.fetch = AsyncMock(return_value=[])
    if module is run_publish:
        provider = AsyncMock()
        provider.exec.return_value = ExecResult(0, "---FILES---\n---STAT---\n")
        monkeypatch.setattr(
            module,
            "get_sandbox_execution",
            MagicMock(return_value=(provider, SandboxHandle("e2b", "sb-123", ID, ""))),
        )
    monkeypatch.setattr(module, "get_db_pool", AsyncMock(return_value=pool))
    monkeypatch.setattr(settings, "INTERNAL_API_SECRET", "")
    client = MagicMock()
    response = MagicMock(status_code=200)
    client.return_value.__aenter__.return_value.post = AsyncMock(return_value=response)
    monkeypatch.setattr(httpx, "AsyncClient", client)

    result = await activity(*args)
    assert result[outcome] is (outcome == "skipped")
    assert "INTERNAL_API_SECRET is not configured" in result["reason"]
    client.assert_not_called()


@pytest.mark.parametrize("name", ["AUTH_SECRET", "JWT_SECRET", "ENCRYPTION_KEY", "VAULT_TOKEN"])
def test_development_config_never_supplies_known_secrets(
    monkeypatch: pytest.MonkeyPatch, name: str
) -> None:
    monkeypatch.delenv(name, raising=False)
    assert not getattr(Settings(_env_file=None), name)


@pytest.mark.asyncio
async def test_vault_requests_require_token(monkeypatch: pytest.MonkeyPatch) -> None:
    from app.core.secrets import SecretsManager

    monkeypatch.setattr(settings, "VAULT_TOKEN", "   ")
    client = MagicMock()
    client.return_value.__aenter__.return_value.get = AsyncMock(
        return_value=MagicMock(status_code=403)
    )
    client.return_value.__aenter__.return_value.post = AsyncMock(
        return_value=MagicMock(status_code=403)
    )
    client.return_value.__aenter__.return_value.delete = AsyncMock(
        return_value=MagicMock(status_code=403)
    )
    monkeypatch.setattr(httpx, "AsyncClient", client)
    vault = SecretsManager()

    assert await vault.get_secret_dict("unit/test") == {}
    assert not await vault.set_secret_dict("unit/test", {})
    assert not await vault.delete_secret("unit/test")
    assert not await vault.destroy_secret("unit/test")
    health = await vault.check_health()
    assert health["ok"] is False
    assert health["error"] == "VAULT_TOKEN is not configured"
    client.assert_not_called()
