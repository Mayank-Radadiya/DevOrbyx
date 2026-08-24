"""Unit tests for Python Sentry PII and sensitive data scrubber (Task 121)."""

from app.core.sentry import (
    FILTERED_VALUE,
    is_sensitive_key,
    scrub_dict_or_data,
    scrub_sentry_event_python,
)


def test_is_sensitive_key():
    assert is_sensitive_key("authorization") is True
    assert is_sensitive_key("Authorization") is True
    assert is_sensitive_key("cookie") is True
    assert is_sensitive_key("x-api-key") is True
    assert is_sensitive_key("X-Internal-Secret") is True
    assert is_sensitive_key("user_password") is True
    assert is_sensitive_key("jwt_token") is True
    assert is_sensitive_key("clientSecret") is True
    assert is_sensitive_key("public_id") is False
    assert is_sensitive_key("status") is False


def test_sentry_pii_scrubbing_acceptance_criteria():
    """Exact requirement test: request.headers.authorization and request.cookies are filtered."""
    event = {
        "request": {
            "headers": {
                "authorization": "Bearer do_pat_123",
                "content-type": "application/json",
                "user-agent": "Temporal-Worker/1.0",
            },
            "cookies": "session=abc",
        }
    }

    scrubbed = scrub_sentry_event_python(event)

    assert scrubbed is not None
    assert scrubbed["request"]["headers"]["authorization"] == FILTERED_VALUE
    assert scrubbed["request"]["headers"]["content-type"] == "application/json"
    assert scrubbed["request"]["headers"]["user-agent"] == "Temporal-Worker/1.0"
    assert scrubbed["request"]["cookies"] == FILTERED_VALUE


def test_sentry_pii_scrubbing_dict_cookies_and_headers():
    event = {
        "request": {
            "headers": {
                "Authorization": "Bearer my_secret_token",
                "Cookie": "session_id=12345",
                "Set-Cookie": "session_id=67890",
                "X-Api-Key": "live_key_abcdef",
                "X-Auth-Token": "jwt_token_here",
                "X-Internal-Secret": "internal_secret_999",
                "Proxy-Authorization": "Basic dXNlcjpwYXNz",
                "Accept": "*/*",
            },
            "cookies": {
                "session": "secret_session_token",
                "tracking_id": "track_123",
            },
        }
    }

    scrubbed = scrub_sentry_event_python(event)

    assert scrubbed["request"]["headers"]["Authorization"] == FILTERED_VALUE
    assert scrubbed["request"]["headers"]["Cookie"] == FILTERED_VALUE
    assert scrubbed["request"]["headers"]["Set-Cookie"] == FILTERED_VALUE
    assert scrubbed["request"]["headers"]["X-Api-Key"] == FILTERED_VALUE
    assert scrubbed["request"]["headers"]["X-Auth-Token"] == FILTERED_VALUE
    assert scrubbed["request"]["headers"]["X-Internal-Secret"] == FILTERED_VALUE
    assert scrubbed["request"]["headers"]["Proxy-Authorization"] == FILTERED_VALUE
    assert scrubbed["request"]["headers"]["Accept"] == "*/*"

    assert scrubbed["request"]["cookies"]["session"] == FILTERED_VALUE
    assert scrubbed["request"]["cookies"]["tracking_id"] == FILTERED_VALUE


def test_sentry_pii_scrubbing_request_data_and_extra():
    event = {
        "request": {
            "data": {
                "username": "developer",
                "password": "SuperSecretPassword!",
                "api_key": "sk-proj-12345",
                "nested": {
                    "token": "bearer_token_xyz",
                    "safe_value": 42,
                },
            }
        },
        "extra": {
            "db_password": "postgres_password",
            "task_id": "task-123",
        },
        "contexts": {
            "auth": {
                "jwt_secret": "my_jwt_secret",
                "org_id": "org_123",
            }
        },
        "breadcrumbs": [
            {
                "category": "auth",
                "data": {
                    "auth_token": "token_abc",
                    "status_code": 200,
                },
            }
        ],
        "user": {
            "id": "usr_456",
            "token": "user_auth_token",
        },
    }

    scrubbed = scrub_sentry_event_python(event)

    assert scrubbed["request"]["data"]["username"] == "developer"
    assert scrubbed["request"]["data"]["password"] == FILTERED_VALUE
    assert scrubbed["request"]["data"]["api_key"] == FILTERED_VALUE
    assert scrubbed["request"]["data"]["nested"]["token"] == FILTERED_VALUE
    assert scrubbed["request"]["data"]["nested"]["safe_value"] == 42

    assert scrubbed["extra"]["db_password"] == FILTERED_VALUE
    assert scrubbed["extra"]["task_id"] == "task-123"

    assert scrubbed["contexts"]["auth"]["jwt_secret"] == FILTERED_VALUE
    assert scrubbed["contexts"]["auth"]["org_id"] == "org_123"

    assert scrubbed["breadcrumbs"][0]["data"]["auth_token"] == FILTERED_VALUE
    assert scrubbed["breadcrumbs"][0]["data"]["status_code"] == 200

    assert scrubbed["user"]["id"] == "usr_456"
    assert scrubbed["user"]["token"] == FILTERED_VALUE


def test_sentry_pii_scrubbing_circular_and_empty():
    circular = {"name": "test"}
    circular["self"] = circular

    scrubbed = scrub_dict_or_data(circular)
    assert scrubbed["self"] == "[CIRCULAR]"
    assert scrubbed["name"] == "test"

    assert scrub_sentry_event_python(None) is None
    assert scrub_sentry_event_python({}) == {}
