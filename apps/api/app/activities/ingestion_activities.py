"""Temporal Activities for Initial Repository Sync and Vector Embedding Ingestion (Task 172).

Activities:
1. provision_and_clone_activity: Provisions compute sandbox and clones repo via GitHub App token.
2. parse_and_chunk_activity: Traverses repo, ignores binaries/node_modules/secrets/ignored files,
   handles encoding errors silently, enforces 10,000 files/50MB raw text limits (partial_success),
   and chunks with LangChain RecursiveCharacterTextSplitter.
3. embed_and_upsert_activity: Generates embeddings via LiteLLM with tenant virtual key metering,
   catches budget exhaustion gracefully, and bulk-inserts vectors into pgvector table.
4. teardown_sandbox_and_cleanup_activity: Destroys sandbox compute and wipes clone directory.
5. update_repo_ingestion_status_activity: Updates repos.ingestion_status.
"""

import fnmatch
import logging
import os
import subprocess
from pathlib import Path
from typing import Any

import yaml
from langchain_text_splitters import RecursiveCharacterTextSplitter
from temporalio import activity

from app.core.config import settings
from app.core.database import get_db_pool
from app.ingestion.embedder import (
    DEFAULT_BATCH_SIZE,
    DEFAULT_EMBEDDING_MODEL,
    generate_and_store_embeddings,
    normalize_uuid,
)
from app.services.github_auth import get_installation_access_token
from app.services.repo_cloner import (
    cleanup_clone,
    clone_repository,
    mask_git_credentials,
)
from app.services.sandbox.base import (
    SandboxHandle,
    SandboxSpec,
    get_sandbox_provider,
)

logger = logging.getLogger("devorbyx.activities.ingestion_activities")

# -----------------------------------------------------------------------------
# Governance & Size Limiting Constants (Task 172)
# -----------------------------------------------------------------------------

MAX_FILES_LIMIT: int = 10_000
MAX_TOTAL_BYTES_LIMIT: int = 50 * 1024 * 1024  # 50 MB raw text ceiling
MAX_SINGLE_FILE_BYTES: int = 1024 * 1024  # 1 MB per file ceiling

DEFAULT_CHUNK_SIZE: int = 1000
DEFAULT_CHUNK_OVERLAP: int = 200

IGNORED_DIRECTORIES = frozenset(
    {
        "node_modules",
        ".git",
        ".github",
        ".turbo",
        ".next",
        "dist",
        "build",
        "out",
        "target",
        "__pycache__",
        ".venv",
        "venv",
        "env",
        ".pytest_cache",
        ".ruff_cache",
        ".idea",
        ".vscode",
        "coverage",
        ".husky",
        "tmp",
        ".temp",
        ".cache",
        ".drizzle",
        ".nyc_output",
        "vendor",
    }
)

IGNORED_FILE_NAMES = frozenset(
    {
        "package-lock.json",
        "pnpm-lock.yaml",
        "yarn.lock",
        "bun.lockb",
        "poetry.lock",
        "Pipfile.lock",
        "Cargo.lock",
        "composer.lock",
        "uv.lock",
        "flake.lock",
        ".gitignore",
        ".devorbit.yml",
        ".devorbit.yaml",
        ".DS_Store",
        "Thumbs.db",
    }
)

SECRET_EXACT_NAMES = frozenset(
    {
        ".env",
        ".env.local",
        ".env.development",
        ".env.test",
        ".env.production",
        ".env.staging",
        "secrets.yml",
        "secrets.yaml",
        "credentials.json",
        "id_rsa",
        "id_dsa",
        "id_ecdsa",
        "id_ed25519",
        "server.key",
    }
)

SECRET_NAME_PREFIXES = (".env.",)

IGNORED_EXTENSIONS = frozenset(
    {
        # Media & Visual assets
        ".png",
        ".jpg",
        ".jpeg",
        ".gif",
        ".ico",
        ".svg",
        ".webp",
        ".bmp",
        ".tiff",
        ".mp3",
        ".mp4",
        ".wav",
        ".avi",
        ".mov",
        ".mkv",
        # Binaries & Archives
        ".zip",
        ".tar",
        ".gz",
        ".7z",
        ".rar",
        ".exe",
        ".dll",
        ".so",
        ".dylib",
        ".bin",
        ".iso",
        ".pyc",
        ".wasm",
        # Large data files / tabular dumps
        ".csv",
        ".tsv",
        ".parquet",
        ".feather",
        ".arrow",
        ".sqlite",
        ".sqlite3",
        ".db",
        ".dump",
    }
)

UPDATE_REPO_STATUS_SQL = """
    UPDATE repos
    SET ingestion_status = $1::repo_ingestion_status,
        ingestion_error = $2,
        updated_at = NOW()
    WHERE id = $3::uuid
"""

VALID_INGESTION_STATUSES = {
    "pending",
    "indexing",
    "in_progress",
    "ready",
    "completed",
    "error",
    "failed",
    "partial_success",
}


class BudgetExhaustedError(Exception):
    """Raised when organization's LiteLLM virtual key budget is exhausted."""


def _is_secret_file(filename: str) -> bool:
    """Checks whether a filename matches secret blocklist heuristics."""
    clean_name = filename.strip().lower()
    if clean_name in SECRET_EXACT_NAMES:
        return True
    if any(clean_name.startswith(pfx) for pfx in SECRET_NAME_PREFIXES):
        return True
    return False


def _load_ignore_patterns(root_path: Path) -> list[str]:
    """Loads ignore glob patterns from .gitignore and .devorbit.yml/.devorbit.yaml."""
    patterns: list[str] = []

    # 1. Parse .gitignore
    gitignore_file = root_path / ".gitignore"
    if gitignore_file.is_file():
        try:
            with open(gitignore_file, encoding="utf-8", errors="ignore") as f:
                for line in f:
                    stripped = line.strip()
                    if stripped and not stripped.startswith("#"):
                        patterns.append(stripped)
        except Exception as exc:
            logger.debug("Failed to read .gitignore in %s: %s", root_path, exc)

    # 2. Parse .devorbit.yml or .devorbit.yaml
    for yml_name in (".devorbit.yml", ".devorbit.yaml"):
        devorbit_file = root_path / yml_name
        if devorbit_file.is_file():
            try:
                with open(devorbit_file, encoding="utf-8", errors="ignore") as f:
                    data = yaml.safe_load(f)
                    if isinstance(data, dict):
                        custom_ignores = data.get("ignore") or data.get("exclude") or []
                        if isinstance(custom_ignores, list):
                            patterns.extend(str(item).strip() for item in custom_ignores if item)
            except Exception as exc:
                logger.debug("Failed to parse %s in %s: %s", yml_name, root_path, exc)

    return patterns


def _is_path_ignored(rel_path_str: str, ignore_patterns: list[str]) -> bool:
    """Evaluates whether relative path matches ignore glob patterns."""
    norm_path = rel_path_str.replace("\\", "/")
    parts = norm_path.split("/")
    filename = parts[-1]

    for pattern in ignore_patterns:
        clean_pat = pattern.rstrip("/")
        # Check against full relative path
        if fnmatch.fnmatch(norm_path, clean_pat) or fnmatch.fnmatch(norm_path, pattern):
            return True
        # Check against file name or directory name
        if fnmatch.fnmatch(filename, clean_pat) or fnmatch.fnmatch(filename, pattern):
            return True
        # Check any intermediate directory component
        for part in parts:
            if fnmatch.fnmatch(part, clean_pat):
                return True
    return False


def _get_git_commit_sha(clone_path: str | Path) -> str:
    """Extracts the HEAD commit SHA from local repository clone."""
    try:
        res = subprocess.run(
            ["git", "rev-parse", "HEAD"],
            cwd=str(clone_path),
            capture_output=True,
            text=True,
            check=True,
            timeout=10,
        )
        sha = res.stdout.strip()
        if sha and len(sha) >= 7:
            return sha
    except Exception as exc:
        logger.debug("Could not resolve commit SHA: %s", exc)
    return "HEAD"


# -----------------------------------------------------------------------------
# Activity 1: Provisioning & Cloning
# -----------------------------------------------------------------------------


@activity.defn(name="provision_and_clone_activity")
async def provision_and_clone_activity(
    repo_id: str,
    repo_full_name: str,
    branch: str = "main",
    installation_id: int | None = None,
    triggered_by_user_id: str | None = None,
    org_id: str | None = None,
) -> dict[str, Any]:
    """Spawns an execution sandbox and performs a shallow clone with GitHub App credentials."""
    logger.info("Provisioning sandbox and cloning repo %s (branch: %s)", repo_full_name, branch)
    run_id = f"ingest-{repo_id}"

    # 1. Provision compute sandbox
    provider = get_sandbox_provider()
    spec = SandboxSpec(
        run_id=run_id,
        user_id=triggered_by_user_id or "system",
        image=settings.SANDBOX_IMAGE,
    )
    sandbox_handle: SandboxHandle | None = None
    try:
        sandbox_handle = await provider.provision(spec)
    except Exception as exc:
        logger.warning(
            "Compute sandbox provisioning failed or unsupported in this environment (%s). "
            "Proceeding with host isolated clone: %s",
            provider.name,
            exc,
        )

    # 2. Resolve installation access token
    token = ""
    if installation_id:
        try:
            token = await get_installation_access_token(installation_id)
        except Exception as auth_err:
            logger.warning(
                "Failed to generate installation token for installation %s: %s",
                installation_id,
                auth_err,
            )

    # 3. Clone repository into isolated clone base directory
    try:
        clone_path = clone_repository(
            repo_id=repo_id,
            repo_full_name=repo_full_name,
            branch=branch,
            installation_token=token,
        )
    except Exception as clone_err:
        masked_err = mask_git_credentials(str(clone_err), token)
        logger.error("Clone failed for %s: %s", repo_full_name, masked_err)
        if sandbox_handle:
            try:
                await provider.teardown(sandbox_handle)
            except Exception:
                pass
        raise RuntimeError(f"Failed to clone repository: {masked_err}") from clone_err

    commit_sha = _get_git_commit_sha(clone_path)

    return {
        "clone_path": str(clone_path),
        "commit_sha": commit_sha,
        "sandbox_id": sandbox_handle.name if sandbox_handle else None,
        "provider": sandbox_handle.provider if sandbox_handle else provider.name,
        "run_id": run_id,
    }


# -----------------------------------------------------------------------------
# Activity 2: Parsing, Filtering & Chunking
# -----------------------------------------------------------------------------


@activity.defn(name="parse_and_chunk_activity")
async def parse_and_chunk_activity(
    clone_path: str,
    repo_id: str = "",
    chunk_size: int = DEFAULT_CHUNK_SIZE,
    chunk_overlap: int = DEFAULT_CHUNK_OVERLAP,
    max_files: int = MAX_FILES_LIMIT,
    max_total_bytes: int = MAX_TOTAL_BYTES_LIMIT,
) -> dict[str, Any]:
    """Traverses repository directory, strictly filters out binaries, secrets, node_modules,
    handles decoding errors silently, applies size limits (truncating if exceeded),
    and chunks eligible source code files with LangChain RecursiveCharacterTextSplitter.
    """
    root_path = Path(clone_path).resolve()
    if not root_path.exists() or not root_path.is_dir():
        raise FileNotFoundError(f"Clone directory does not exist: {clone_path}")

    ignore_patterns = _load_ignore_patterns(root_path)

    text_splitter = RecursiveCharacterTextSplitter(
        chunk_size=chunk_size,
        chunk_overlap=chunk_overlap,
        separators=["\n\n", "\n", " ", ""],
    )

    chunks: list[dict[str, Any]] = []
    total_files_scanned = 0
    total_bytes_scanned = 0
    truncated = False

    # Traverse directory tree
    for current_root, dirs, files in os.walk(str(root_path)):
        # In-place prune ignored directories
        dirs[:] = [
            d
            for d in dirs
            if d not in IGNORED_DIRECTORIES
            and not d.startswith(".")
            and not _is_path_ignored(
                str(Path(current_root, d).relative_to(root_path)), ignore_patterns
            )
        ]

        for file_name in files:
            file_path = Path(current_root, file_name)
            try:
                rel_path = str(file_path.relative_to(root_path)).replace("\\", "/")
            except ValueError:
                rel_path = file_name

            # 1. Filter: Secret files (.env, credentials, private keys)
            if _is_secret_file(file_name):
                logger.debug("Skipping secret file: %s", rel_path)
                continue

            # 2. Filter: Ignored file names (lockfiles, DS_Store)
            if file_name in IGNORED_FILE_NAMES:
                continue

            # 3. Filter: Binary & Media extensions, large data dumps (.csv, .png, etc.)
            ext = file_path.suffix.lower()
            if ext in IGNORED_EXTENSIONS:
                logger.debug("Skipping ignored extension %s: %s", ext, rel_path)
                continue

            # 4. Filter: Respect .gitignore and .devorbit.yml patterns
            if _is_path_ignored(rel_path, ignore_patterns):
                logger.debug("Skipping path matching ignore pattern: %s", rel_path)
                continue

            # 5. Filter: File size heuristics (> 1MB single file ceiling)
            try:
                file_size = file_path.stat().st_size
            except OSError:
                continue

            if file_size <= 0:
                continue

            if file_size > MAX_SINGLE_FILE_BYTES:
                logger.warning(
                    "Skipping oversized file %s (%d bytes > %d limit)",
                    rel_path,
                    file_size,
                    MAX_SINGLE_FILE_BYTES,
                )
                continue

            # 6. Hard limit protection: max 10,000 files or 50MB raw text
            limit_exceeded = (
                total_files_scanned >= max_files
                or (total_bytes_scanned + file_size) > max_total_bytes
            )
            if limit_exceeded:
                logger.warning(
                    "Repository size limit reached (files=%d/%d, bytes=%d/%d). "
                    "Truncating ingestion with partial_success.",
                    total_files_scanned,
                    max_files,
                    total_bytes_scanned,
                    max_total_bytes,
                )
                truncated = True
                break

            # 7. File reading with strict UnicodeDecodeError handling
            content: str = ""
            try:
                with open(file_path, encoding="utf-8") as f:
                    content = f.read()
            except (UnicodeDecodeError, UnicodeError, ValueError, OSError):
                # Silently skip weirdly encoded files or unexpected binary blobs
                logger.debug("Skipping unreadable or non-UTF-8 file: %s", rel_path)
                continue

            if not content.strip():
                continue

            total_files_scanned += 1
            total_bytes_scanned += len(content.encode("utf-8"))

            # 8. LangChain RecursiveCharacterTextSplitter semantic chunking
            try:
                split_texts = text_splitter.split_text(content)
            except Exception as split_err:
                logger.debug("Failed to split text for %s: %s", rel_path, split_err)
                split_texts = [content[:chunk_size]]

            for idx, chunk_text in enumerate(split_texts):
                if not chunk_text.strip():
                    continue
                chunks.append(
                    {
                        "file_path": rel_path,
                        "chunk_text": chunk_text,
                        "chunk_index": idx,
                        "chunk_type": "code",
                        "repo_id": repo_id,
                    }
                )

        if truncated:
            break

    status = "partial_success" if truncated else "completed"
    logger.info(
        "Parsing complete for repo %s: %d files, %d bytes, %d chunks (status=%s)",
        repo_id,
        total_files_scanned,
        total_bytes_scanned,
        len(chunks),
        status,
    )

    return {
        "chunks": chunks,
        "total_files": total_files_scanned,
        "total_bytes": total_bytes_scanned,
        "truncated": truncated,
        "status": status,
    }


# -----------------------------------------------------------------------------
# Activity 3: Embedding Generation & Database Bulk Upsert
# -----------------------------------------------------------------------------


@activity.defn(name="ingest_embed_and_upsert_activity")
async def embed_and_upsert_activity(
    repo_id: str,
    commit_sha: str,
    chunks: list[dict[str, Any]],
    org_id: str | None = None,
    batch_size: int = DEFAULT_BATCH_SIZE,
    model: str = DEFAULT_EMBEDDING_MODEL,
) -> dict[str, Any]:
    """Generates dense vector embeddings via LiteLLM with tenant virtual key metering,

    and bulk-inserts vectors into PostgreSQL pgvector `embeddings` table.
    """
    if not chunks:
        logger.info("No chunks to embed for repo %s", repo_id)
        return {"chunks_indexed": 0, "status": "completed"}

    logger.info(
        "Generating embeddings for %d chunks of repo %s (org_id: %s, model: %s)",
        len(chunks),
        repo_id,
        org_id,
        model,
    )

    try:
        result = await generate_and_store_embeddings(
            repo_id=repo_id,
            commit_sha=commit_sha,
            chunks=chunks,
            batch_size=batch_size,
            model=model,
            org_id=org_id,
        )
        return {
            "status": "completed",
            "repo_id": repo_id,
            "chunks_indexed": result.get("chunks_stored", len(chunks)),
            "batches_processed": result.get("batches_processed", 1),
        }
    except Exception as exc:
        err_str = str(exc).lower()
        # Detect LiteLLM virtual key budget exhaustion (Task 161)
        if "budget" in err_str or "exceeded" in err_str or "max_budget" in err_str:
            logger.error(
                "LiteLLM tenant virtual key budget exhausted during ingestion for org %s: %s",
                org_id,
                exc,
            )
            raise BudgetExhaustedError(f"Organization embedding budget exhausted: {exc}") from exc

        logger.error("Embedding generation failed for repo %s: %s", repo_id, exc)
        raise exc


# -----------------------------------------------------------------------------
# Activity 4: Teardown & Directory Cleanup
# -----------------------------------------------------------------------------


@activity.defn(name="teardown_sandbox_and_cleanup_activity")
async def teardown_sandbox_and_cleanup_activity(
    sandbox_id: str | None = None,
    provider_name: str | None = None,
    run_id: str = "",
    clone_path: str | None = None,
) -> dict[str, Any]:
    """Destroys execution sandbox compute and deletes ephemeral clone directory."""
    logger.info("Tearing down sandbox %s and cleaning clone %s", sandbox_id, clone_path)

    # 1. Teardown sandbox compute
    if sandbox_id:
        try:
            handle = SandboxHandle(
                provider=provider_name or "docker",
                name=sandbox_id,
                run_id=run_id,
                user_id="",
            )
            provider = get_sandbox_provider()
            await provider.teardown(handle)
        except Exception as exc:
            logger.warning("Sandbox teardown failed for %s: %s", sandbox_id, exc)

    # 2. Cleanup clone directory
    if clone_path:
        try:
            cleanup_clone(clone_path)
        except Exception as exc:
            logger.warning("Clone directory cleanup failed for %s: %s", clone_path, exc)

    return {"cleaned": True, "cleaned_up": True}


# -----------------------------------------------------------------------------
# Activity 5: Update Repo Status
# -----------------------------------------------------------------------------


@activity.defn(name="update_repo_ingestion_status_activity")
async def update_repo_ingestion_status_activity(
    repo_id: str,
    status: str,
    error_message: str | None = None,
) -> dict[str, Any]:
    """Persists repo ingestion_status and optional error details into PostgreSQL."""
    clean_status = status.strip().lower()
    if clean_status not in VALID_INGESTION_STATUSES:
        raise ValueError(
            f"Invalid ingestion status '{status}'. Must be one of: {VALID_INGESTION_STATUSES}"
        )

    masked_err = mask_git_credentials(error_message) if error_message else None
    logger.info("Updating repo %s status to '%s' (err: %s)", repo_id, clean_status, masked_err)

    repo_uuid = normalize_uuid(repo_id)
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        await conn.execute(UPDATE_REPO_STATUS_SQL, clean_status, masked_err, repo_uuid)

    return {
        "repo_id": str(repo_id),
        "status": clean_status,
        "updated": True,
    }
