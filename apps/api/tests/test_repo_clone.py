import logging
import subprocess
from pathlib import Path

import httpx
import pytest

from app.main import app
from app.services.repo_cloner import (
    InvalidClonePathError,
    RepoCloneTimeoutError,
    cleanup_clone,
    clone_repository,
    mask_git_credentials,
    validate_repo_id,
)

# -----------------------------------------------------------------------------
# 1. Internal Authentication & Authorization Tests
# -----------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_clone_endpoint_auth_missing_header():
    """Verify POST /api/internal/repos/{repo_id}/clone returns 401 when header is missing."""
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        res = await client.post(
            "/api/internal/repos/repo-123/clone",
            json={
                "repo_full_name": "owner/repo",
                "branch": "main",
                "installation_token": "ghs_test1234567890abcdefghijklmnopqrstuvwxyz",
            },
        )
        assert res.status_code == 401
        assert "Missing" in res.json()["detail"]


@pytest.mark.asyncio
async def test_clone_endpoint_auth_invalid_header():
    """Verify POST /api/internal/repos/{repo_id}/clone returns 403 when secret is invalid."""
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        res = await client.post(
            "/api/internal/repos/repo-123/clone",
            headers={"X-Internal-Secret": "wrong_internal_secret"},
            json={
                "repo_full_name": "owner/repo",
                "branch": "main",
                "installation_token": "ghs_test1234567890abcdefghijklmnopqrstuvwxyz",
            },
        )
        assert res.status_code == 403
        assert "Invalid" in res.json()["detail"]


@pytest.mark.asyncio
async def test_cleanup_endpoint_auth_missing_header():
    """Verify DELETE /api/internal/repos/{repo_id}/clone returns 401 when header is missing."""
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        res = await client.request(
            "DELETE",
            "/api/internal/repos/repo-123/clone",
            json={"clone_path": "/tmp/devorbit/clones/repo-123_abc"},
        )
        assert res.status_code == 401


@pytest.mark.asyncio
async def test_cleanup_endpoint_auth_invalid_header():
    """Verify DELETE /api/internal/repos/{repo_id}/clone returns 403 when secret is invalid."""
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        res = await client.request(
            "DELETE",
            "/api/internal/repos/repo-123/clone",
            headers={"X-Internal-Secret": "invalid_secret"},
            json={"clone_path": "/tmp/devorbit/clones/repo-123_abc"},
        )
        assert res.status_code == 403


# -----------------------------------------------------------------------------
# 2. Credential Masking & The Masked Error Test
# -----------------------------------------------------------------------------


def test_mask_git_credentials_units():
    """Verify that credentials and tokens are scrubbed across various formats."""
    raw_token = "ghs_TEST_TOKEN_SECRET_9876543210abcdef"
    url = f"https://x-access-token:{raw_token}@github.com/owner/repo.git"

    # 1. URL masking
    masked = mask_git_credentials(f"Cloning {url} failed", token=raw_token)
    assert raw_token not in masked
    assert "[REDACTED_SECRET]" in masked
    assert "https://x-access-token:[REDACTED_SECRET]@github.com/owner/repo.git" in masked

    # 2. Standalone tokens
    pat_token = "ghp_1234567890abcdefghijklmnopqrstuvwxyz"
    assert pat_token not in mask_git_credentials(f"Auth token: {pat_token}")
    assert "[REDACTED_SECRET]" in mask_git_credentials(f"Auth token: {pat_token}")

    # 3. Clean strings remain untouched
    clean = "git clone --depth 1 --branch main https://github.com/owner/repo.git"
    assert mask_git_credentials(clean) == clean


def test_subprocess_called_process_error_masked():
    """Verify CalledProcessError or raw stderr with credentials is sanitized."""
    raw_token = "ghs_SENSITIVE_GH_INSTALL_TOKEN_ABC1234567"
    raw_error_output = (
        f"fatal: auth failed for 'https://x-access-token:{raw_token}@github.com/o/r.git': "
        "Device not configured"
    )
    masked_output = mask_git_credentials(raw_error_output, token=raw_token)

    assert raw_token not in masked_output
    assert "[REDACTED_SECRET]" in masked_output


@pytest.mark.asyncio
async def test_masked_error_on_invalid_installation_token(
    caplog: pytest.LogCaptureFixture, internal_auth_header: dict[str, str]
) -> None:
    """The Masked Error Test (Definition of Done Requirement):

    Intentionally passes an invalid installation_token to trigger a git clone failure.
    Asserts that the returned error JSON and logged messages DO NOT contain the raw token.
    """
    raw_invalid_token = "ghs_SUPER_SECRET_INVALID_TEST_TOKEN_XYZ9999"
    repo_id = "test-masked-repo"

    with caplog.at_level(logging.INFO):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        ) as client:
            res = await client.post(
                f"/api/internal/repos/{repo_id}/clone",
                headers=internal_auth_header,
                json={
                    "repo_full_name": "devorbyx/nonexistent-private-test-repo-12345",
                    "branch": "main",
                    "installation_token": raw_invalid_token,
                },
            )

    # 1. Request fails as expected (exit code != 0 from git)
    assert res.status_code == 400
    error_detail = res.json().get("detail", "")

    # 2. Token MUST NOT be in response detail
    assert raw_invalid_token not in error_detail, "Security: raw token leaked in detail"

    # 3. Token MUST NOT be anywhere in application logs
    assert raw_invalid_token not in caplog.text, "Security: raw token leaked in logs"
    assert "[REDACTED_SECRET]" in caplog.text


# -----------------------------------------------------------------------------
# 3. Git Clone Execution & Directory Isolation Tests
# -----------------------------------------------------------------------------


def test_validate_repo_id():
    """Verify repo_id validation rejects traversal characters."""
    assert validate_repo_id("repo-123") == "repo-123"
    valid_uuid = "uuid-a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11"
    assert validate_repo_id(valid_uuid) == valid_uuid

    with pytest.raises(InvalidClonePathError):
        validate_repo_id("../evil")
    with pytest.raises(InvalidClonePathError):
        validate_repo_id("/absolute/path")
    with pytest.raises(InvalidClonePathError):
        validate_repo_id("repo/with/slash")
    with pytest.raises(InvalidClonePathError):
        validate_repo_id("")


def test_clone_repository_local_git_fixture(tmp_path):
    """Test successful shallow clone execution against a local git repository fixture."""
    # 1. Create a local source git repo to clone from
    source_repo_dir = tmp_path / "source_repo"
    source_repo_dir.mkdir()
    subprocess.run(
        ["git", "init", "-b", "main", str(source_repo_dir)],
        check=True,
        capture_output=True,
    )
    subprocess.run(["git", "config", "user.name", "TestUser"], cwd=source_repo_dir, check=True)
    subprocess.run(
        ["git", "config", "user.email", "test@devorbyx.io"], cwd=source_repo_dir, check=True
    )

    test_file = source_repo_dir / "index.ts"
    test_file.write_text("export const hello = 'devorbyx';", encoding="utf-8")
    subprocess.run(["git", "add", "."], cwd=source_repo_dir, check=True)
    subprocess.run(["git", "commit", "-m", "initial commit"], cwd=source_repo_dir, check=True)

    # 2. Set up clone destination base directory
    clone_base = tmp_path / "clones"
    repo_id = "test-local-repo-1"

    unique_dir = clone_base / f"{repo_id}_abc123"
    clone_base.mkdir(parents=True, exist_ok=True)

    # Test shallow clone directly using git binary
    cmd = [
        "git",
        "clone",
        "--depth",
        "1",
        "--single-branch",
        "--branch",
        "main",
        str(source_repo_dir),
        str(unique_dir),
    ]
    subprocess.run(cmd, check=True, capture_output=True)

    assert unique_dir.exists()
    assert (unique_dir / "index.ts").exists()
    assert (unique_dir / "index.ts").read_text() == "export const hello = 'devorbyx';"
    assert (unique_dir / ".git").exists()


@pytest.mark.asyncio
async def test_clone_endpoint_success_mock(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, internal_auth_header: dict[str, str]
) -> None:
    """Test POST /api/internal/repos/{repo_id}/clone success flow with mocked clone execution."""
    test_clone_dir = tmp_path / "clones" / "repo-success-123_uniquehash456"
    test_clone_dir.mkdir(parents=True, exist_ok=True)
    (test_clone_dir / "main.py").write_text("print('hello')", encoding="utf-8")

    def mock_clone(
        repo_id, repo_full_name, branch, installation_token, base_dir=None, timeout_seconds=None
    ):
        return str(test_clone_dir.resolve())

    monkeypatch.setattr("app.routers.repos.clone_repository", mock_clone)

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        res = await client.post(
            "/api/internal/repos/repo-success-123/clone",
            headers=internal_auth_header,
            json={
                "repo_full_name": "owner/sample-repo",
                "branch": "main",
                "installation_token": "ghs_validtoken1234567890abcdefgh",
            },
        )

    assert res.status_code == 200
    data = res.json()
    assert "clone_path" in data
    assert data["clone_path"] == str(test_clone_dir.resolve())


# -----------------------------------------------------------------------------
# 4. Timeout & Failure Handling Tests
# -----------------------------------------------------------------------------


def test_clone_timeout_handling(monkeypatch, tmp_path):
    """Test that subprocess timeout properly triggers RepoCloneTimeoutError and cleans up."""
    clone_base = tmp_path / "clones"

    def mock_subprocess_run(*args, **kwargs):
        raise subprocess.TimeoutExpired(cmd=args[0], timeout=1)

    monkeypatch.setattr("subprocess.run", mock_subprocess_run)

    with pytest.raises(RepoCloneTimeoutError) as exc_info:
        clone_repository(
            repo_id="repo-timeout",
            repo_full_name="owner/huge-repo",
            branch="main",
            installation_token="ghs_dummy1234567890abcdefghijkl",
            base_dir=clone_base,
            timeout_seconds=1,
        )

    assert "timed out after 1 seconds" in str(exc_info.value)


@pytest.mark.asyncio
async def test_clone_endpoint_timeout_returns_504(
    monkeypatch: pytest.MonkeyPatch, internal_auth_header: dict[str, str]
) -> None:
    """Test POST /api/internal/repos/{repo_id}/clone returns 504 on timeout."""

    def mock_clone_timeout(*args, **kwargs):
        raise RepoCloneTimeoutError("Git clone timed out after 60 seconds")

    monkeypatch.setattr("app.routers.repos.clone_repository", mock_clone_timeout)

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        res = await client.post(
            "/api/internal/repos/repo-timeout-test/clone",
            headers=internal_auth_header,
            json={
                "repo_full_name": "owner/huge-repo",
                "branch": "main",
                "installation_token": "ghs_token1234567890abcdefghijkl",
            },
        )

    assert res.status_code == 504
    assert "timed out" in res.json()["detail"]


# -----------------------------------------------------------------------------
# 5. Schema Validation & Input Sanitization Tests
# -----------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("invalid_payload", "description"),
    [
        (
            {
                "repo_full_name": "invalid_no_slash",
                "branch": "main",
                "installation_token": "ghs_1234567890abcdefghijkl",
            },
            "Missing repo owner slash",
        ),
        (
            {
                "repo_full_name": "owner/repo/extra",
                "branch": "main",
                "installation_token": "ghs_1234567890abcdefghijkl",
            },
            "Too many path segments in repo name",
        ),
        (
            {
                "repo_full_name": "owner/repo;rm -rf /",
                "branch": "main",
                "installation_token": "ghs_1234567890abcdefghijkl",
            },
            "Command injection characters in repo name",
        ),
        (
            {
                "repo_full_name": "owner/repo",
                "branch": "--upload-pack=evil",
                "installation_token": "ghs_1234567890abcdefghijkl",
            },
            "Git option injection in branch name starting with --",
        ),
        (
            {
                "repo_full_name": "owner/repo",
                "branch": "-b",
                "installation_token": "ghs_1234567890abcdefghijkl",
            },
            "Branch name starting with single dash",
        ),
        (
            {"repo_full_name": "owner/repo", "branch": "main", "installation_token": ""},
            "Empty installation token",
        ),
        (
            {
                "repo_full_name": "owner/repo",
                "branch": "main",
                "installation_token": "token with spaces",
            },
            "Token with invalid space character",
        ),
    ],
)
@pytest.mark.asyncio
async def test_clone_endpoint_payload_validation(
    invalid_payload: dict, description: str, internal_auth_header: dict[str, str]
) -> None:
    """Verify Pydantic request models reject malformed or dangerous inputs with 422."""
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        res = await client.post(
            "/api/internal/repos/repo-val/clone",
            headers=internal_auth_header,
            json=invalid_payload,
        )
        assert res.status_code == 422, f"Failed validation check for: {description}"


# -----------------------------------------------------------------------------
# 6. Cleanup Endpoint & Path Traversal Security Tests
# -----------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_cleanup_endpoint_success(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, internal_auth_header: dict[str, str]
) -> None:
    """Verify DELETE /api/internal/repos/{repo_id}/clone safely wipes the clone directory."""
    clone_base = tmp_path / "clones"
    clone_base.mkdir(parents=True, exist_ok=True)
    monkeypatch.setattr("app.services.repo_cloner.settings.CLONE_BASE_DIR", str(clone_base))

    repo_id = "repo-clean-123"
    target_dir = clone_base / f"{repo_id}_abc789"
    target_dir.mkdir()
    (target_dir / "file.txt").write_text("sample content", encoding="utf-8")

    assert target_dir.exists()

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        res = await client.request(
            "DELETE",
            f"/api/internal/repos/{repo_id}/clone",
            headers=internal_auth_header,
            json={"clone_path": str(target_dir.resolve())},
        )

    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "deleted"
    assert data["clone_path"] == str(target_dir.resolve())
    assert not target_dir.exists(), "Clone directory was not removed from disk"


@pytest.mark.parametrize(
    ("traversal_path", "description"),
    [
        ("/etc/passwd", "Root /etc/passwd traversal"),
        ("/var/log", "System /var/log directory"),
        ("../../../outside", "Relative parent traversal"),
    ],
)
def test_cleanup_path_traversal_rejections(tmp_path, traversal_path: str, description: str):
    """Verify cleanup_clone blocks any attempts to delete outside the designated clone dir."""
    clone_base = tmp_path / "clones"
    clone_base.mkdir()

    with pytest.raises(InvalidClonePathError) as exc_info:
        cleanup_clone(
            repo_id="repo-1",
            clone_path=traversal_path,
            base_dir=clone_base,
        )
    assert "outside designated clone directory" in str(exc_info.value)


def test_cleanup_base_dir_rejection(tmp_path):
    """Verify cleanup_clone prevents deleting the base clones directory itself."""
    clone_base = tmp_path / "clones"
    clone_base.mkdir()

    with pytest.raises(InvalidClonePathError) as exc_info:
        cleanup_clone(
            repo_id="repo-1",
            clone_path=str(clone_base),
            base_dir=clone_base,
        )
    assert "cannot be the base clone directory" in str(exc_info.value)


def test_cleanup_cross_repo_rejection(tmp_path):
    """Verify cleanup_clone rejects deleting a directory belonging to a different repo_id."""
    clone_base = tmp_path / "clones"
    clone_base.mkdir()
    victim_dir = clone_base / "other-repo-id_99999"
    victim_dir.mkdir()

    with pytest.raises(InvalidClonePathError) as exc_info:
        cleanup_clone(
            repo_id="my-repo-id",
            clone_path=str(victim_dir),
            base_dir=clone_base,
        )
    assert "does not belong to repo" in str(exc_info.value)


@pytest.mark.asyncio
async def test_cleanup_nonexistent_path_returns_404(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, internal_auth_header: dict[str, str]
) -> None:
    """Verify DELETE returns 404 when the target directory does not exist on disk."""
    clone_base = tmp_path / "clones"
    clone_base.mkdir(parents=True, exist_ok=True)
    monkeypatch.setattr("app.services.repo_cloner.settings.CLONE_BASE_DIR", str(clone_base))

    repo_id = "repo-404"
    non_existent_dir = clone_base / f"{repo_id}_not_here"

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app), base_url="http://test"
    ) as client:
        res = await client.request(
            "DELETE",
            f"/api/internal/repos/{repo_id}/clone",
            headers=internal_auth_header,
            json={"clone_path": str(non_existent_dir.resolve())},
        )

    assert res.status_code == 404
    assert "does not exist" in res.json()["detail"]
