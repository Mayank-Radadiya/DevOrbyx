import logging
import os
import re
import shutil
import subprocess
import uuid
from pathlib import Path

from app.core.config import settings

logger = logging.getLogger("devorbyx.services.repo_cloner")

# Pattern matching tokens embedded in URLs: https://x-access-token:<token>@github.com/...
# or any https://<user>:<token>@github.com/...
CREDENTIAL_URL_PATTERN = re.compile(r"https?://(?:[^:@\s]+:)?([^:@\s]+)@github\.com", re.IGNORECASE)
# Standalone token patterns (ghs_, ghp_, gho_, etc.)
STANDALONE_TOKEN_PATTERN = re.compile(
    r"(?:ghs|ghp|gho|ghu|ghr|github_pat)_[a-zA-Z0-9_]{16,}", re.IGNORECASE
)


class RepoCloneServiceError(Exception):
    """Base exception for repo cloning operations."""


class RepoCloneTimeoutError(RepoCloneServiceError):
    """Raised when git clone exceeds the configured timeout."""


class RepoCloneExecutionError(RepoCloneServiceError):
    """Raised when git clone fails during subprocess execution."""


class InvalidClonePathError(RepoCloneServiceError):
    """Raised when a clone path fails security/path traversal validation."""


def mask_git_credentials(text: str | None, token: str | None = None) -> str:
    """Safely scrub access tokens and credentials from URLs, logs, and process output."""
    if not text:
        return ""

    masked = str(text)

    # 1. Mask specific token if provided
    if token and token.strip():
        clean_tok = token.strip()
        masked = masked.replace(clean_tok, "[REDACTED_SECRET]")

    # 2. Mask any embedded authentication URLs
    masked = re.sub(
        r"(https?://)([^:@\s]+)(:[^@\s]+)?@github\.com",
        r"\1x-access-token:[REDACTED_SECRET]@github.com",
        masked,
    )

    # 3. Mask any detected GitHub token patterns
    masked = STANDALONE_TOKEN_PATTERN.sub("[REDACTED_SECRET]", masked)

    return masked


def validate_repo_id(repo_id: str) -> str:
    """Ensure repo_id is safe for filesystem path interpolation (prevent path traversal)."""
    if not repo_id or not repo_id.strip():
        raise InvalidClonePathError("repo_id cannot be empty.")
    clean = repo_id.strip()
    if "/" in clean or "\\" in clean or ".." in clean or clean.startswith("."):
        raise InvalidClonePathError(f"Invalid characters in repo_id '{repo_id}'.")
    return clean


def clone_repository(
    repo_id: str,
    repo_full_name: str,
    branch: str = "main",
    installation_token: str = "",
    base_dir: str | Path | None = None,
    timeout_seconds: int | None = None,
) -> str:
    """Perform a secure shallow git clone of a GitHub repository into an isolated directory.

    Args:
        repo_id: Internal repository identifier.
        repo_full_name: GitHub repository full name (e.g. 'owner/repo').
        branch: Target branch to clone.
        installation_token: Short-lived GitHub App installation token for auth.
        base_dir: Optional base directory override for clones.
        timeout_seconds: Subprocess timeout in seconds (defaults to settings).

    Returns:
        Absolute string path to the shallow-cloned directory.
    """
    clean_repo_id = validate_repo_id(repo_id)
    base_path = Path(base_dir or settings.CLONE_BASE_DIR).resolve()
    base_path.mkdir(parents=True, exist_ok=True)

    # Ensure secure directory permissions (user-only read/write/exec)
    try:
        os.chmod(base_path, 0o700)
    except OSError:
        pass

    # Ensure unique directory to avoid collisions during concurrent webhook triggers
    unique_suffix = uuid.uuid4().hex
    clone_dir = (base_path / f"{clean_repo_id}_{unique_suffix}").resolve()

    timeout = timeout_seconds or settings.REPO_CLONE_TIMEOUT_SECONDS

    # Validate branch name to prevent flag injection
    clean_branch = branch.strip() if branch else "main"
    if clean_branch.startswith("-"):
        raise RepoCloneExecutionError(
            f"Invalid branch name '{branch}': branch cannot start with '-'."
        )

    # Assemble authenticated clone URL
    auth_url = f"https://x-access-token:{installation_token}@github.com/{repo_full_name}.git"

    # Assemble git command list (NO shell=True to prevent command injection)
    cmd = [
        "git",
        "clone",
        "--depth",
        "1",
        "--single-branch",
        "--branch",
        clean_branch,
        auth_url,
        str(clone_dir),
    ]

    masked_cmd_str = (
        f"git clone --depth 1 --single-branch --branch {clean_branch} "
        f"https://x-access-token:[REDACTED_SECRET]@github.com/{repo_full_name}.git {clone_dir}"
    )
    logger.info("Executing git shallow clone: %s", masked_cmd_str)

    try:
        res = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout,
            shell=False,
            check=False,
            env={
                **os.environ,
                "GIT_CONFIG_GLOBAL": os.devnull,
                "GIT_CONFIG_SYSTEM": os.devnull,
                "GIT_CONFIG_COUNT": "1",
                "GIT_CONFIG_KEY_0": "core.hooksPath",
                "GIT_CONFIG_VALUE_0": os.devnull,
                "GIT_TERMINAL_PROMPT": "0",
            },
        )
    except subprocess.TimeoutExpired as exc:
        if clone_dir.exists():
            shutil.rmtree(clone_dir, ignore_errors=True)
        logger.error(
            "Git clone timed out after %d seconds for repo '%s' (repo_id: %s)",
            timeout,
            repo_full_name,
            clean_repo_id,
        )
        raise RepoCloneTimeoutError(
            f"Git clone operation timed out after {timeout} seconds for repo '{repo_full_name}'."
        ) from exc
    except Exception as exc:
        if clone_dir.exists():
            shutil.rmtree(clone_dir, ignore_errors=True)
        masked_err = mask_git_credentials(str(exc), token=installation_token)
        logger.error(
            "Unexpected error during git clone for repo '%s': %s",
            repo_full_name,
            masked_err,
        )
        raise RepoCloneExecutionError(f"Git clone failed: {masked_err}") from exc

    if res.returncode != 0:
        if clone_dir.exists():
            shutil.rmtree(clone_dir, ignore_errors=True)
        masked_stderr = mask_git_credentials(res.stderr, token=installation_token)
        masked_stdout = mask_git_credentials(res.stdout, token=installation_token)
        combined_err = f"{masked_stderr} {masked_stdout}".strip()
        logger.error(
            "Git clone failed (exit code %d) for repo '%s': %s",
            res.returncode,
            repo_full_name,
            combined_err,
        )
        raise RepoCloneExecutionError(f"Git clone failed: {combined_err}")

    return str(clone_dir)


def cleanup_clone(
    repo_id: str,
    clone_path: str | Path,
    base_dir: str | Path | None = None,
) -> str:
    """Safely delete a cloned repository directory with strict path traversal validation.

    Args:
        repo_id: Internal repository identifier that owns the clone.
        clone_path: Absolute path to the directory to remove.
        base_dir: Optional base directory override for validation.

    Returns:
        Absolute string path of the removed directory.
    """
    clean_repo_id = validate_repo_id(repo_id)
    base_path = Path(base_dir or settings.CLONE_BASE_DIR).resolve()
    target_path = Path(clone_path).resolve()

    # 1. Security Check: Target must be strictly inside the clone base directory
    try:
        target_path.relative_to(base_path)
    except ValueError as exc:
        raise InvalidClonePathError(
            f"Path traversal detected: '{clone_path}' is outside designated clone directory."
        ) from exc

    # 2. Security Check: Cannot wipe the base directory itself
    if target_path == base_path:
        raise InvalidClonePathError("Target path cannot be the base clone directory.")

    # 3. Security Check: Target directory name must belong to this repo_id
    expected_prefix = f"{clean_repo_id}_"
    if not target_path.name.startswith(expected_prefix):
        raise InvalidClonePathError(
            f"Target path '{target_path.name}' does not belong to repo '{clean_repo_id}'."
        )

    # 4. Check existence
    if not target_path.exists():
        raise FileNotFoundError(f"Clone directory '{clone_path}' does not exist.")

    # 5. Perform deletion
    if target_path.is_dir():
        shutil.rmtree(target_path)
    else:
        target_path.unlink()

    logger.info("Successfully cleaned up clone directory: %s", target_path)
    return str(target_path)
