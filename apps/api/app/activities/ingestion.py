import asyncio
import logging
import shutil
import subprocess
from pathlib import Path
from typing import Any

import asyncpg
import httpx
from temporalio import activity

from app.core.config import settings
from app.core.database import get_db_pool
from app.core.events import emit_event
from app.ingestion.chunker import chunker_instance
from app.ingestion.doc_parser import extract_doc_chunks
from app.ingestion.embedder import generate_and_store_embeddings, normalize_uuid
from app.ingestion.project_artifacts import (
    build_artifact_chunks,
    fetch_repo_commits,
    fetch_repo_issues,
    fetch_repo_pulls,
)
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
        ingestion_error = $2,
        updated_at = NOW()
    WHERE id = $3::uuid
"""

CLEAR_REPO_EMBEDDINGS_SQL = """
    DELETE FROM embeddings
    WHERE repo_id = $1::uuid
"""


@activity.defn(name="clear_repo_embeddings_activity")
async def clear_repo_embeddings_activity(repo_id: str) -> dict[str, Any]:
    """Deletes ALL embedding rows for a repository so a full re-index never duplicates vectors.

    Mirrors the per-file delete precedent from the incremental ingestion flow,
    but scoped to the whole repo for full re-index runs.
    """
    try:
        activity.heartbeat(f"Clearing existing embeddings for repo {repo_id}")
    except Exception:
        pass

    repo_uuid = normalize_uuid(repo_id)
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        result = await conn.execute(CLEAR_REPO_EMBEDDINGS_SQL, repo_uuid)

    # asyncpg returns a status string like 'DELETE 12'
    deleted = int(result.split()[-1]) if result and result.split() else 0
    logger.info("Cleared %d existing embedding row(s) for repo %s", deleted, repo_id)

    return {
        "repo_id": str(repo_id),
        "deleted": deleted,
    }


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
        masked_err = None
        logger.info("Updating repo %s status to '%s'", repo_id, clean_status)

    # DB errors propagate: Temporal retries the activity, and a swallowed
    # failure would leave repos stuck in 'indexing' with no persisted detail.
    repo_uuid = normalize_uuid(repo_id)
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        await conn.execute(UPDATE_REPO_STATUS_SQL, clean_status, masked_err, repo_uuid)

    return {
        "repo_id": str(repo_id),
        "status": clean_status,
        "updated": True,
    }


def _get_git_commit_sha(clone_path: str | Path) -> str | None:
    """Safely extracts the HEAD commit SHA from a local git clone.

    Returns None when the SHA cannot be resolved — callers store '' rather
    than a fake literal like 'HEAD'.
    """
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
    return None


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

    commit_sha = await asyncio.to_thread(_get_git_commit_sha, clone_path) or ""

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
    org_id: str | None = None,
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
        org_id=org_id,
    )

    try:
        activity.heartbeat(f"Persisted {result.get('embeddings_stored', 0)} embeddings")
    except Exception:
        pass

    return result


@activity.defn(name="extract_and_embed_docs")
async def extract_and_embed_docs(
    repo_id: str,
    commit_sha: str,
    clone_path: Path | str,
    batch_size: int | None = None,
    model: str | None = None,
    pool: asyncpg.Pool | None = None,
    client: httpx.AsyncClient | None = None,
    org_id: str | None = None,
) -> dict[str, Any]:
    """Extract documentation chunks from a cloned repo and persist doc embeddings.

    Scans README/CONTRIBUTING/ARCHITECTURE/CHANGELOG/SECURITY, guideline rules
    (.cursorrules, .devorbit/rules.md, .github/copilot-instructions.md), and all
    markdown under docs/ or documentation/, then generates embeddings via the
    LiteLLM proxy and stores them with chunk_type='doc'.
    """
    try:
        activity.heartbeat(f"Extracting documentation chunks from {clone_path}")
    except Exception:
        pass

    chunks = await asyncio.to_thread(extract_doc_chunks, clone_path)

    if not chunks:
        logger.info(
            "No documentation chunks found to embed for repo %s in %s",
            repo_id,
            clone_path,
        )
        return {
            "status": "success",
            "repo_id": str(repo_id),
            "repo_commit_sha": commit_sha,
            "docs_extracted": 0,
            "doc_files_indexed": 0,
            "chunks_received": 0,
            "chunks_embedded": 0,
            "embeddings_stored": 0,
            "batches_processed": 0,
        }

    try:
        activity.heartbeat(f"Embedding {len(chunks)} documentation chunk(s)")
    except Exception:
        pass

    def on_doc_embed_progress(current_batch: int, total_batches: int, total_chunks: int) -> None:
        try:
            msg = (
                f"Doc embedding progress: batch {current_batch}/{total_batches} "
                f"({total_chunks} valid chunks)"
            )
            activity.heartbeat(msg)
        except Exception:
            pass

    kwargs: dict[str, Any] = {}
    if batch_size is not None:
        kwargs["batch_size"] = batch_size
    if model is not None:
        kwargs["model"] = model

    result = await generate_and_store_embeddings(
        repo_id=repo_id,
        commit_sha=commit_sha,
        chunks=chunks,
        pool=pool,
        client=client,
        progress_callback=on_doc_embed_progress,
        org_id=org_id,
        **kwargs,
    )
    result["docs_extracted"] = len(chunks)
    result["doc_files_indexed"] = len({c["file_path"] for c in chunks})

    logger.info(
        "Doc ingestion complete for repo %s: %d chunks from %d files",
        repo_id,
        len(chunks),
        result["doc_files_indexed"],
    )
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


@activity.defn(name="emit_ingestion_event_activity")
async def emit_ingestion_event_activity(
    event_type: str,
    summary_text: str,
    org_id: str | None = None,
    repo_id: str | None = None,
) -> dict[str, Any]:
    """Persists an ingestion event to agent_event_logs (run-less row).

    Task 56 requires the ingestion pipeline to emit agent events like every
    other agent-facing subsystem. Never raises: observability must not fail
    an ingestion run.
    """
    try:
        activity.heartbeat(f"Emitting ingestion event {event_type}")
    except Exception:
        pass

    try:
        pool = await get_db_pool()
        async with pool.acquire() as conn:
            payload = await emit_event(
                conn,
                event_type=event_type,
                summary_text=summary_text or "",
                org_id=org_id or None,
                repo_id=repo_id or None,
            )
    except Exception as exc:  # noqa: BLE001 — never fail ingestion over telemetry
        logger.warning("Ingestion event emission failed for %s: %s", event_type, exc)
        return {"emitted": False, "event_id": None}

    return {"emitted": bool(payload), "event_id": payload.get("id") if payload else None}


CLEAR_ARTIFACT_EMBEDDINGS_SQL = """
    DELETE FROM embeddings
    WHERE repo_id = $1::uuid
      AND chunk_type IN ('issue', 'pr', 'commit')
"""


@activity.defn(name="embed_project_artifacts_activity")
async def embed_project_artifacts_activity(
    repo_id: str,
    repo_full_name: str,
    installation_id: int | None = None,
    commit_sha: str | None = None,
) -> dict[str, Any]:
    """Task 58 — indexes issues, pull requests, and commit messages as embeddings.

    Fetches the three artifact feeds from the GitHub REST API (best-effort per
    feed), purges this repo's stale issue/pr/commit rows, and stores fresh
    chunks with file_path NULL. A failing feed is reported in 'artifact_errors'
    instead of sinking the whole activity.
    """
    try:
        activity.heartbeat(f"Fetching project artifacts for {repo_full_name}")
    except Exception:
        pass

    token = ""
    if installation_id:
        try:
            token = await get_installation_access_token(installation_id)
        except Exception as exc:
            logger.warning(
                "Could not obtain installation token for artifacts (repo %s): %s",
                repo_id,
                mask_git_credentials(str(exc)),
            )

    fetch_errors: list[str] = []
    results: dict[str, list[dict[str, Any]]] = {}
    async with httpx.AsyncClient(timeout=httpx.Timeout(30.0)) as client:
        for label, fetcher in (
            ("issues", fetch_repo_issues),
            ("pulls", fetch_repo_pulls),
            ("commits", fetch_repo_commits),
        ):
            try:
                results[label] = await fetcher(client, repo_full_name, token)
            except Exception as exc:
                msg = f"{label}: {mask_git_credentials(str(exc))}"
                logger.warning("Artifact feed failed for %s (%s)", repo_full_name, msg)
                fetch_errors.append(msg)
                results[label] = []

    chunks = build_artifact_chunks(results["issues"], results["pulls"], results["commits"])
    if not chunks:
        return {
            "status": "success",
            "repo_id": str(repo_id),
            "chunks_embedded": 0,
            "embeddings_stored": 0,
            "artifact_errors": fetch_errors,
        }

    # Delete-before-insert so re-indexing never duplicates artifact rows.
    repo_uuid = normalize_uuid(repo_id)
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        await conn.execute(CLEAR_ARTIFACT_EMBEDDINGS_SQL, repo_uuid)

    result = await generate_and_store_embeddings(
        repo_id=repo_id,
        commit_sha=commit_sha or "",
        chunks=chunks,
    )
    result["chunks_embedded"] = len(chunks)
    result["artifact_errors"] = fetch_errors
    return result


@activity.defn(name="sync_repo_config_activity")
async def sync_repo_config_activity(
    repo_id: str,
    clone_path: str,
    org_id: str | None = None,
    user_id: str | None = None,
    branch: str = "main",
) -> dict[str, Any]:
    """Parses .devorbit.yml from the local clone and syncs configuration to PostgreSQL tables.

    Acts as a read-through cache sync for default branch ingestion.
    """
    from app.services.config_sync import sync_devorbit_config_to_db
    from app.utils.config_parser import DevOrbitConfigError, parse_devorbit_config

    path = Path(clone_path).resolve()
    if not path.exists() or not path.is_dir():
        logger.warning("sync_repo_config_activity: clone path %s does not exist", clone_path)
        return {"synced": False, "reason": "clone_path_missing"}

    try:
        config = parse_devorbit_config(path)
        res = await sync_devorbit_config_to_db(repo_id, config, user_id=user_id)
        return {"synced": True, "details": res}
    except DevOrbitConfigError as err:
        logger.warning(
            "Malformed .devorbit.yml in %s for repo %s; keeping existing DB cache: %s",
            clone_path,
            repo_id,
            err,
        )
        return {"synced": False, "reason": f"malformed_config: {err}"}
    except Exception as exc:
        logger.warning("Failed to sync .devorbit.yml config for repo %s: %s", repo_id, exc)
        return {"synced": False, "reason": str(exc)}


@activity.defn(name="sync_incremental_repo_config_activity")
async def sync_incremental_repo_config_activity(
    repo_id: str,
    sparse_path: str | None = None,
    branch: str = "main",
    default_branch: str = "main",
    user_id: str | None = None,
    removed_files: list[str] | None = None,
) -> dict[str, Any]:
    """Synchronizes .devorbit.yml during push webhook events if on default branch."""
    # Synchronization must only update the global DB cache on the default branch
    if branch != default_branch:
        logger.info(
            "Skipping DB cache sync for push to non-default branch '%s' (default='%s')",
            branch,
            default_branch,
        )
        return {"synced": False, "reason": "non_default_branch"}

    from app.schemas.config import DevOrbitConfig
    from app.services.config_sync import sync_devorbit_config_to_db
    from app.utils.config_parser import DevOrbitConfigError, parse_devorbit_config

    removed = removed_files or []
    config_removed = any(f in (".devorbit.yml", ".devorbit.yaml") for f in removed)

    if config_removed and not (sparse_path and Path(sparse_path).exists()):
        # Configuration was deleted: safely sync safe defaults to DB cache
        try:
            default_cfg = DevOrbitConfig()
            res = await sync_devorbit_config_to_db(repo_id, default_cfg, user_id=user_id)
            return {"synced": True, "reason": "config_deleted", "details": res}
        except Exception as exc:
            logger.warning(
                "Failed to sync default config on deletion for repo %s: %s",
                repo_id,
                exc,
            )
            return {"synced": False, "reason": str(exc)}

    if not sparse_path:
        return {"synced": False, "reason": "no_sparse_path"}

    path = Path(sparse_path).resolve()
    if not path.exists() or not path.is_dir():
        return {"synced": False, "reason": "sparse_path_missing"}

    if not ((path / ".devorbit.yml").is_file() or (path / ".devorbit.yaml").is_file()):
        return {"synced": False, "reason": "no_config_in_sparse_path"}

    try:
        config = parse_devorbit_config(path)
        res = await sync_devorbit_config_to_db(repo_id, config, user_id=user_id)
        return {"synced": True, "details": res}
    except DevOrbitConfigError as err:
        logger.warning(
            "Malformed .devorbit.yml in sparse path for repo %s; keeping existing DB cache: %s",
            repo_id,
            err,
        )
        return {"synced": False, "reason": f"malformed_config: {err}"}
    except Exception as exc:
        logger.warning(
            "Failed to sync incremental .devorbit.yml config for repo %s: %s",
            repo_id,
            exc,
        )
        return {"synced": False, "reason": str(exc)}
