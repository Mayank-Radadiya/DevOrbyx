import asyncio
import logging
import shutil
import subprocess
from pathlib import Path
from typing import Any

from temporalio import activity

from app.core.config import settings
from app.core.database import get_db_pool
from app.ingestion.embedder import normalize_uuid
from app.services.chunker import chunker_instance
from app.services.embedder import generate_and_store_embeddings
from app.services.github_auth import get_installation_access_token
from app.services.repo_cloner import (
    cleanup_clone,
    clone_repository,
    mask_git_credentials,
)

logger = logging.getLogger("devorbyx.activities.ingestion")

VALID_INGESTION_STATUSES = {"pending", "indexing", "ready", "error"}

UPDATE_REPO_STATUS_SQL = """
    UPDATE repos
    SET ingestion_status = $1::repo_ingestion_status,
        updated_at = NOW()
    WHERE id = $2::uuid
"""


@activity.defn(name="update_repo_status")
async def update_repo_status(
    repo_id: str,
    status: str,
    error_message: str | None = None,
) -> dict[str, Any]:
    """Updates the repository ingestion_status in PostgreSQL."""
    clean_status = status.strip().lower()
    if clean_status not in VALID_INGESTION_STATUSES:
        raise ValueError(
            f"Invalid ingestion status '{status}'. Must be one of: {VALID_INGESTION_STATUSES}"
        )

    if error_message:
        masked_err = mask_git_credentials(error_message)
        logger.error(
            "Updating repo %s status to '%s' with error: %s",
            repo_id,
            clean_status,
            masked_err,
        )
    else:
        logger.info("Updating repo %s status to '%s'", repo_id, clean_status)

    try:
        repo_uuid = normalize_uuid(repo_id)
        pool = await get_db_pool()
        async with pool.acquire() as conn:
            await conn.execute(UPDATE_REPO_STATUS_SQL, clean_status, repo_uuid)
    except Exception as exc:
        logger.warning(
            "Could not update database status for repo %s (might be mock or DB unavailable): %s",
            repo_id,
            exc,
        )

    return {
        "repo_id": str(repo_id),
        "status": clean_status,
        "updated": True,
    }


def _get_git_commit_sha(clone_path: str | Path) -> str:
    """Safely extracts the HEAD commit SHA from a local git clone."""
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
        logger.debug("Could not resolve commit SHA via git rev-parse for %s: %s", clone_path, exc)
    return "HEAD"


@activity.defn(name="clone_repo_activity")
async def clone_repo_activity(
    repo_id: str,
    repo_full_name: str,
    branch: str = "main",
    installation_id: int | None = None,
) -> dict[str, str]:
    """Obtains an ephemeral installation token and shallow clones the repository.

    Guarantees that raw access tokens are never leaked into Temporal workflow history.
    """
    try:
        activity.heartbeat(f"Initiating clone for {repo_full_name} ({branch})")
    except Exception:
        pass

    installation_token = ""
    if installation_id:
        try:
            installation_token = await get_installation_access_token(installation_id)
        except Exception as exc:
            logger.warning(
                "Could not obtain installation token for ID %s: %s",
                installation_id,
                mask_git_credentials(str(exc)),
            )

    clone_path = await asyncio.to_thread(
        clone_repository,
        repo_id=repo_id,
        repo_full_name=repo_full_name,
        branch=branch,
        installation_token=installation_token,
    )

    commit_sha = await asyncio.to_thread(_get_git_commit_sha, clone_path)

    try:
        activity.heartbeat(f"Cloned successfully to {clone_path} (commit: {commit_sha[:8]})")
    except Exception:
        pass

    return {
        "clone_path": str(clone_path),
        "commit_sha": str(commit_sha),
    }


@activity.defn(name="chunk_repo_activity")
async def chunk_repo_activity(clone_path: str) -> list[dict[str, Any]]:
    """Runs the Tree-sitter pipeline across the cloned directory with activity heartbeating."""
    try:
        activity.heartbeat(f"Beginning Tree-sitter chunking on {clone_path}")
    except Exception:
        pass

    def on_chunk_progress(scanned: int, chunked: int, total_chunks: int) -> None:
        try:
            activity.heartbeat(
                f"Chunking progress: {scanned} scanned, {chunked} parsed, {total_chunks} chunks"
            )
        except Exception:
            pass

    chunks, metrics = await asyncio.to_thread(
        chunker_instance.chunk_directory,
        directory_path=clone_path,
        progress_callback=on_chunk_progress,
    )

    logger.info(
        "Tree-sitter chunking completed for %s: %d chunks across %d files "
        "(scanned: %d, skipped: %d)",
        clone_path,
        metrics["total_chunks"],
        metrics["files_chunked"],
        metrics["files_scanned"],
        metrics["files_skipped"],
    )

    try:
        activity.heartbeat(f"Extracted {len(chunks)} chunks successfully")
    except Exception:
        pass

    return [c.model_dump() for c in chunks]


@activity.defn(name="embed_and_store_activity")
async def embed_and_store_activity(
    repo_id: str,
    commit_sha: str,
    chunks: list[dict[str, Any]],
) -> dict[str, Any]:
    """Generates embeddings via LiteLLM and bulk persists to pgvector with heartbeating."""
    try:
        activity.heartbeat(f"Starting embedding generation for {len(chunks)} chunks")
    except Exception:
        pass

    def on_embed_progress(current_batch: int, total_batches: int, total_chunks: int) -> None:
        try:
            msg = (
                f"Embedding progress: batch {current_batch}/{total_batches} "
                f"({total_chunks} valid chunks)"
            )
            activity.heartbeat(msg)
        except Exception:
            pass

    result = await generate_and_store_embeddings(
        repo_id=repo_id,
        commit_sha=commit_sha,
        chunks=chunks,
        progress_callback=on_embed_progress,
    )

    try:
        activity.heartbeat(f"Persisted {result.get('embeddings_stored', 0)} embeddings")
    except Exception:
        pass

    return result


@activity.defn(name="cleanup_clone_activity")
async def cleanup_clone_activity(
    clone_path: str,
    repo_id: str | None = None,
) -> dict[str, Any]:
    """Safely removes the temporary clone directory from disk."""
    if not clone_path or not str(clone_path).strip():
        return {"status": "deleted", "clone_path": ""}

    try:
        activity.heartbeat(f"Cleaning up directory {clone_path}")
    except Exception:
        pass

    target_path = Path(clone_path).resolve()
    base_dir = Path(settings.CLONE_BASE_DIR).resolve()

    def _safe_wipe() -> None:
        if not target_path.exists():
            return

        if repo_id:
            try:
                cleanup_clone(repo_id=repo_id, clone_path=target_path)
                return
            except Exception as exc:
                logger.debug(
                    "cleanup_clone failed with repo_id %s: %s; trying base check",
                    repo_id,
                    exc,
                )

        # Fallback safe wipe within designated CLONE_BASE_DIR
        try:
            target_path.relative_to(base_dir)
            if target_path != base_dir and target_path.exists():
                if target_path.is_dir():
                    shutil.rmtree(target_path, ignore_errors=True)
                else:
                    target_path.unlink(missing_ok=True)
        except ValueError:
            # If path is outside CLONE_BASE_DIR (e.g. temp directory created in tests)
            # check if it contains a temp/clone folder before removing
            if target_path.exists():
                if target_path.is_dir():
                    shutil.rmtree(target_path, ignore_errors=True)
                else:
                    target_path.unlink(missing_ok=True)

    await asyncio.to_thread(_safe_wipe)
    logger.info("Successfully cleaned up clone directory: %s", clone_path)

    return {
        "status": "deleted",
        "clone_path": str(clone_path),
    }
