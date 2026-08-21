import asyncio
import logging
import uuid
from pathlib import Path
from typing import Any
from urllib.parse import quote

import httpx
from temporalio import activity

from app.core.config import settings
from app.core.database import get_db_pool
from app.ingestion.embedder import normalize_uuid
from app.services.github_auth import get_installation_access_token
from app.services.repo_cloner import clone_repository, mask_git_credentials

logger = logging.getLogger("devorbyx.activities.incremental")

GITHUB_API_BASE = "https://api.github.com"

# Rate-limit governance: fetching files one-by-one via the REST contents API is
# capped; larger pushes fall back to a shallow git clone instead of risking
# secondary rate limits (a 500-file push must never issue 500 HTTP GETs).
FILE_API_MAX_FILES = 50

GITHUB_RAW_ACCEPT = "application/vnd.github.raw"

DELETE_FILE_EMBEDDINGS_SQL = """
    DELETE FROM embeddings
    WHERE repo_id = $1::uuid
      AND (
        file_path = ANY($2)
        OR metadata->>'file_path' = ANY($2)
        OR metadata->>'filePath' = ANY($2)
      )
"""


@activity.defn(name="delete_file_embeddings_activity")
async def delete_file_embeddings_activity(
    repo_id: str,
    file_paths: list[str],
) -> dict[str, Any]:
    """Deletes all embedding rows for the given file paths within a repository.

    Covers both removed files and modified files about to be re-embedded, so
    stale vectors never coexist with fresh ones for the same path.
    """
    clean_paths = sorted({p.strip() for p in file_paths if p and p.strip()})
    if not clean_paths:
        logger.info("delete_file_embeddings_activity called with no paths for repo %s", repo_id)
        return {"repo_id": str(repo_id), "requested": 0, "deleted": 0}

    try:
        activity.heartbeat(f"Deleting embeddings for {len(clean_paths)} file(s)")
    except Exception:
        pass

    repo_uuid = normalize_uuid(repo_id)
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        result = await conn.execute(DELETE_FILE_EMBEDDINGS_SQL, repo_uuid, clean_paths)

    # asyncpg returns a status string like 'DELETE 12'
    deleted = int(result.split()[-1]) if result and result.split() else 0
    logger.info(
        "Deleted %d embedding row(s) for repo %s across %d path(s)",
        deleted,
        repo_id,
        len(clean_paths),
    )

    return {
        "repo_id": str(repo_id),
        "requested": len(clean_paths),
        "deleted": deleted,
    }


def _safe_destination(target_dir: Path, relative_path: str) -> Path | None:
    """Resolves a payload-provided relative path, refusing escapes from target_dir."""
    destination = (target_dir / relative_path).resolve()
    try:
        destination.relative_to(target_dir.resolve())
    except ValueError:
        return None
    return destination


@activity.defn(name="fetch_specific_files_activity")
async def fetch_specific_files_activity(
    repo_id: str,
    repo_full_name: str,
    branch: str = "main",
    installation_id: int | None = None,
    file_paths: list[str] | None = None,
) -> dict[str, Any]:
    """Fetches only the specific added/modified files into an ephemeral directory.

    Small pushes use the GitHub contents API (one raw GET per file); pushes
    exceeding FILE_API_MAX_FILES fall back to a shallow clone to respect API
    rate limits. The returned directory uses the '{repo_id}_' naming convention
    so cleanup_clone_activity can safely wipe it afterwards.
    """
    clean_paths = [p.strip() for p in (file_paths or []) if p and p.strip()]
    if not clean_paths:
        raise ValueError("fetch_specific_files_activity requires at least one file path")

    try:
        activity.heartbeat(f"Fetching {len(clean_paths)} file(s) from {repo_full_name}")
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

    # Fallback: shallow full clone for large pushes instead of N API calls.
    if len(clean_paths) > FILE_API_MAX_FILES:
        logger.info(
            "%d files exceeds contents-API cap (%d); falling back to shallow clone",
            len(clean_paths),
            FILE_API_MAX_FILES,
        )
        clone_path = await asyncio.to_thread(
            clone_repository,
            repo_id=repo_id,
            repo_full_name=repo_full_name,
            branch=branch,
            installation_token=installation_token,
        )
        return {
            "path": str(clone_path),
            "method": "shallow_clone",
            "files_requested": len(clean_paths),
            "files_fetched": [],
            "files_missing": [],
        }

    base_dir = Path(settings.CLONE_BASE_DIR)
    target_dir = base_dir / f"{repo_id}_{uuid.uuid4().hex}"
    await asyncio.to_thread(target_dir.mkdir, parents=True, exist_ok=True)

    headers = {"Accept": GITHUB_RAW_ACCEPT}
    if installation_token:
        headers["Authorization"] = f"Bearer {installation_token}"

    fetched: list[str] = []
    missing: list[str] = []

    async with httpx.AsyncClient(base_url=GITHUB_API_BASE, timeout=30.0, headers=headers) as client:
        for relative_path in clean_paths:
            try:
                activity.heartbeat(f"Fetching {relative_path}")
            except Exception:
                pass

            response = await client.get(
                f"/repos/{repo_full_name}/contents/{quote(relative_path)}",
                params={"ref": branch},
            )

            if response.status_code == 404:
                # File vanished between push event and fetch (e.g. follow-up commit)
                missing.append(relative_path)
                continue
            response.raise_for_status()

            destination = _safe_destination(target_dir, relative_path)
            if destination is None:
                logger.warning("Skipping unsafe path '%s' for repo %s", relative_path, repo_id)
                missing.append(relative_path)
                continue

            await asyncio.to_thread(destination.parent.mkdir, parents=True, exist_ok=True)
            await asyncio.to_thread(destination.write_bytes, response.content)
            fetched.append(relative_path)

    logger.info(
        "Fetched %d/%d file(s) for repo %s via contents API (%d missing)",
        len(fetched),
        len(clean_paths),
        repo_id,
        len(missing),
    )

    return {
        "path": str(target_dir),
        "method": "contents_api",
        "files_requested": len(clean_paths),
        "files_fetched": fetched,
        "files_missing": missing,
    }
