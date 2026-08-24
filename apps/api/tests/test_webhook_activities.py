import json
import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest
from temporalio.exceptions import ApplicationError

from app.activities.webhook_activities import (
    check_and_deactivate_webhook_activity,
    compute_hmac_sha256,
    deliver_webhook_activity,
    is_allowed_webhook_url,
    log_webhook_delivery_activity,
    sign_webhook_payload_activity,
)


def test_hmac_signature_verification_known_vector():
    """The HMAC Signature Verification Test: asserts that computed HMAC SHA-256

    signature for a known secret and payload matches a hardcoded, verified SHA-256 hash.
    """
    mock_secret = "my_test_secret"
    mock_payload = {"event": "guardrail.violated", "data": {"rule": "no-secrets"}}
    serialized_payload = json.dumps(mock_payload, separators=(",", ":"), sort_keys=True)

    # Hardcoded, verified HMAC-SHA256 hash for my_test_secret and payload with sorted keys
    expected_hash = "c5e2b1ff5593816ddf3edf24dad4ef19378c198a60dd5d80caeb8493b53797ad"

    computed = compute_hmac_sha256(mock_secret, serialized_payload)
    assert computed == expected_hash, f"Expected {expected_hash}, got {computed}"


@pytest.mark.asyncio
async def test_sign_webhook_payload_activity():
    """Tests that sign_webhook_payload_activity returns the header and signature."""
    mock_secret = "my_test_secret"
    mock_payload = {"event": "guardrail.violated", "data": {"rule": "no-secrets"}}
    expected_hash = "c5e2b1ff5593816ddf3edf24dad4ef19378c198a60dd5d80caeb8493b53797ad"

    result = await sign_webhook_payload_activity(
        {
            "secret": mock_secret,
            "payload": mock_payload,
            "event_type": "guardrail.violated",
        }
    )

    assert result["signature"] == expected_hash
    assert result["header_signature"] == f"sha256={expected_hash}"
    assert "guardrail.violated" in result["payload_body"]


def test_ssrf_url_validation_blocked_ranges():
    """Verifies that SSRF validation rejects localhost, internal subnets, and cloud metadata."""
    blocked_urls = [
        "http://localhost:8080/webhook",
        "http://127.0.0.1/hook",
        "http://127.0.0.2:3000/api",
        "http://10.0.0.1/hook",
        "http://10.254.1.2/webhook",
        "http://192.168.1.1/hook",
        "http://172.16.0.1/hook",
        "http://172.31.255.255/hook",
        "http://169.254.169.254/latest/meta-data/",
        "http://metadata.google.internal/computeMetadata/v1/",
        "http://[::1]/webhook",
        "http://test.local/hook",
        "http://service.internal/hook",
        "file:///etc/passwd",
        "ftp://example.com/hook",
        "gopher://example.com/",
    ]

    for url in blocked_urls:
        assert not is_allowed_webhook_url(url), f"Expected URL to be blocked: {url}"


def test_ssrf_url_validation_allowed_public_urls():
    """Verifies that public HTTP/HTTPS URLs pass SSRF validation."""
    allowed_urls = [
        "https://hooks.slack.com/services/T000/B000/XYZ",
        "https://discord.com/api/webhooks/123/abc",
        "https://webhook.site/550e8400-e29b-41d4-a716-446655440000",
        "https://api.mycompany.com/devorbit-events",
        "http://example.com/webhook",
    ]

    for url in allowed_urls:
        assert is_allowed_webhook_url(url), f"Expected URL to be allowed: {url}"


@pytest.mark.asyncio
async def test_deliver_webhook_activity_success():
    """Tests successful webhook delivery (200 OK)."""
    mock_response = MagicMock()
    mock_response.status_code = 200
    mock_response.text = '{"status":"ok"}'

    with patch(
        "httpx.AsyncClient.post", new_callable=AsyncMock, return_value=mock_response
    ) as mock_post:
        result = await deliver_webhook_activity(
            {
                "endpoint_url": "https://hooks.slack.com/services/T000/B000/XYZ",
                "event_type": "guardrail.violated",
                "signature": "sha256=abcdef123456",
                "payload_body": '{"test":true}',
            }
        )

        assert result["success"] is True
        assert result["status_code"] == 200
        assert result["response_body"] == '{"status":"ok"}'

        mock_post.assert_called_once()
        _, kwargs = mock_post.call_args
        assert kwargs["headers"]["X-DevOrbit-Event"] == "guardrail.violated"
        assert kwargs["headers"]["X-DevOrbit-Signature"] == "sha256=abcdef123456"
        assert kwargs["headers"]["Content-Type"] == "application/json"


@pytest.mark.asyncio
async def test_deliver_webhook_activity_ssrf_rejection():
    """Tests that SSRF target URLs are blocked with non-retryable ApplicationError."""
    with pytest.raises(ApplicationError) as exc_info:
        await deliver_webhook_activity(
            {
                "endpoint_url": "http://127.0.0.1:8080/hook",
                "event_type": "guardrail.violated",
                "signature": "sha256=abc",
                "payload_body": "{}",
            }
        )

    assert exc_info.value.non_retryable is True
    assert "SSRF Blocked" in str(exc_info.value)


@pytest.mark.asyncio
async def test_deliver_webhook_activity_client_error_404():
    """Tests that 4xx client errors return non-retryable failure status."""
    mock_response = MagicMock()
    mock_response.status_code = 404
    mock_response.text = "Not Found"

    with patch("httpx.AsyncClient.post", new_callable=AsyncMock, return_value=mock_response):
        result = await deliver_webhook_activity(
            {
                "endpoint_url": "https://api.example.com/not-found",
                "event_type": "guardrail.violated",
                "signature": "sha256=abc",
                "payload_body": "{}",
            }
        )

        assert result["success"] is False
        assert result["status_code"] == 404


@pytest.mark.asyncio
async def test_deliver_webhook_activity_server_error_500_retries():
    """Tests that 5xx server errors raise retryable ApplicationError."""
    mock_response = MagicMock()
    mock_response.status_code = 500
    mock_response.text = "Internal Server Error"

    with patch("httpx.AsyncClient.post", new_callable=AsyncMock, return_value=mock_response):
        with pytest.raises(ApplicationError) as exc_info:
            await deliver_webhook_activity(
                {
                    "endpoint_url": "https://api.example.com/error",
                    "event_type": "guardrail.violated",
                    "signature": "sha256=abc",
                    "payload_body": "{}",
                }
            )

        assert exc_info.value.non_retryable is False
        assert "server error" in str(exc_info.value)


@pytest.mark.asyncio
async def test_deliver_webhook_activity_timeout_retries():
    """Tests that network timeouts raise retryable ApplicationError."""
    timeout_err = httpx.TimeoutException("Connection timed out")
    with patch("httpx.AsyncClient.post", side_effect=timeout_err):
        with pytest.raises(ApplicationError) as exc_info:
            await deliver_webhook_activity(
                {
                    "endpoint_url": "https://api.example.com/timeout",
                    "event_type": "guardrail.violated",
                    "signature": "sha256=abc",
                    "payload_body": "{}",
                }
            )

        assert exc_info.value.non_retryable is False
        assert "timed out" in str(exc_info.value)


@pytest.mark.asyncio
async def test_log_webhook_delivery_activity():
    """Tests persisting delivery results to the database."""
    wh_id = str(uuid.uuid4())
    mock_conn = AsyncMock()
    mock_pool = MagicMock()
    mock_pool.acquire.return_value.__aenter__.return_value = mock_conn

    with patch(
        "app.activities.webhook_activities.get_db_pool",
        new_callable=AsyncMock,
        return_value=mock_pool,
    ):
        result = await log_webhook_delivery_activity(
            {
                "webhook_id": wh_id,
                "event_type": "guardrail.violated",
                "success": True,
                "status_code": 200,
                "response_body": "OK",
                "payload": {"key": "value"},
            }
        )

        assert result["success"] is True
        assert "delivery_id" in result
        mock_conn.execute.assert_called_once()


@pytest.mark.asyncio
async def test_check_and_deactivate_webhook_10_consecutive_failures():
    """Tests that reaching 10 consecutive delivery failures automatically deactivates webhook."""
    wh_id = str(uuid.uuid4())
    org_id = str(uuid.uuid4())
    mock_conn = AsyncMock()

    # 10 failed deliveries in history
    mock_conn.fetch.side_effect = [
        [{"success": False} for _ in range(10)],  # webhook_deliveries
        [{"user_id": uuid.uuid4()}],  # org_memberships
    ]
    mock_conn.fetchrow.return_value = {"org_id": org_id, "url": "https://failing.com/hook"}

    mock_pool = MagicMock()
    mock_pool.acquire.return_value.__aenter__.return_value = mock_conn

    with patch(
        "app.activities.webhook_activities.get_db_pool",
        new_callable=AsyncMock,
        return_value=mock_pool,
    ):
        result = await check_and_deactivate_webhook_activity(
            {
                "webhook_id": wh_id,
                "org_id": org_id,
                "endpoint_url": "https://failing.com/hook",
                "threshold": 10,
            }
        )

        assert result["deactivated"] is True
        assert result["consecutive_failures"] == 10
        # UPDATE webhooks SET is_active = FALSE called
        executed_sqls = [str(call) for call in mock_conn.execute.call_args_list]
        assert any("UPDATE webhooks SET is_active = FALSE" in s for s in executed_sqls)


@pytest.mark.asyncio
async def test_check_and_deactivate_webhook_under_threshold():
    """Tests that webhook remains active when consecutive failures are below threshold."""
    wh_id = str(uuid.uuid4())
    mock_conn = AsyncMock()
    # Only 5 failed deliveries
    mock_conn.fetch.return_value = [{"success": False} for _ in range(5)]

    mock_pool = MagicMock()
    mock_pool.acquire.return_value.__aenter__.return_value = mock_conn

    with patch(
        "app.activities.webhook_activities.get_db_pool",
        new_callable=AsyncMock,
        return_value=mock_pool,
    ):
        result = await check_and_deactivate_webhook_activity(
            {
                "webhook_id": wh_id,
                "threshold": 10,
            }
        )

        assert result["deactivated"] is False
        assert result["consecutive_failures"] == 5
