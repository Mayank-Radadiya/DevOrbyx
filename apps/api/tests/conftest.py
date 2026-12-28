import pytest

from app.core.config import settings


@pytest.fixture
def internal_service_credential(monkeypatch: pytest.MonkeyPatch) -> str:
    """Configure the credential for tests that fake internal service calls."""
    secret = "configured-test-internal-service-secret"
    monkeypatch.setenv("INTERNAL_API_SECRET", secret)
    monkeypatch.setattr(settings, "INTERNAL_API_SECRET", secret)
    return secret


@pytest.fixture
def internal_auth_header(internal_service_credential: str) -> dict[str, str]:
    return {"X-Internal-Secret": internal_service_credential}
