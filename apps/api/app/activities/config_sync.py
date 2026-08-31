"""Temporal activities for repository configuration synchronization (Task 140 & Task 142).

Handles automatic change detection and synchronization of .devorbit.yml during full repo
ingestion and incremental push webhooks.
"""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

from temporalio import activity

from app.core.database import get_db_pool
from app.core.events import emit_event
from app.ingestion.embedder import normalize_uuid
from app.schemas.events import AgentEventType
from app.services.config_sync import sync_devorbit_config_to_db
from app.utils.config_parser import (
    DevOrbitConfigError,
    parse_devorbit_config,
    parse_devorbit_config_yaml,
)

logger = logging.getLogger("devorbyx.activities.config_sync")


@activity.defn(name="sync_repo_config_activity")
async def sync_repo_config_activity(
    repo_id: str,
    clone_path: str,
    org_id: str | None = None,
    user_id: str | None = None,
    branch: str = "main",
    default_branch: str = "main",
    config_content: str | None = None,
    pool: Any | None = None,
) -> dict[str, Any]:
    """Parses .devorbit.yml from the local clone and syncs configuration to PostgreSQL tables.

    Acts as a read-through cache sync for default branch ingestion.
    """
    try:
        activity.heartbeat(f"Syncing .devorbit.yml configuration for repo {repo_id}")
    except Exception:
        pass

    repo_uuid = normalize_uuid(repo_id)
    db_pool = pool or await get_db_pool()

    # Resolve repo metadata from DB if org_id or default_branch not passed
    resolved_org_id = org_id
    effective_default_branch = default_branch
    try:
        async with db_pool.acquire() as conn:
            repo_row = await conn.fetchrow(
                "SELECT default_branch, org_id FROM repos WHERE id = $1::uuid",
                repo_uuid,
            )
            if repo_row:
                if repo_row["default_branch"]:
                    effective_default_branch = repo_row["default_branch"]
                if not resolved_org_id and repo_row["org_id"]:
                    resolved_org_id = str(repo_row["org_id"])
    except Exception as exc:
        logger.debug("Could not query repos table in sync_repo_config_activity: %s", exc)

    norm_branch = branch.removeprefix("refs/heads/")
    norm_default = effective_default_branch.removeprefix("refs/heads/")
    if norm_branch != norm_default:
        logger.info(
            "Skipping DB cache sync for full ingestion on non-default branch '%s' (default='%s')",
            branch,
            effective_default_branch,
        )
        return {"synced": False, "reason": "non_default_branch"}

    path = Path(clone_path).resolve()
    if config_content is None and (not path.exists() or not path.is_dir()):
        logger.warning("sync_repo_config_activity: clone path %s does not exist", clone_path)
        return {"synced": False, "reason": "clone_path_missing"}

    try:
        if config_content is not None:
            config = parse_devorbit_config_yaml(config_content)
        else:
            config = parse_devorbit_config(path)

        res = await sync_devorbit_config_to_db(repo_uuid, config, user_id=user_id, pool=db_pool)

        # Emit success event to system event stream
        summary = (
            f"Updated repository configuration from .devorbit.yml "
            f"(zones={len(config.no_go_zones)}, max_files={config.blast_radius.max_files}, "
            f"max_lines={config.blast_radius.max_lines})"
        )
        try:
            async with db_pool.acquire() as conn:
                await emit_event(
                    conn,
                    event_type=AgentEventType.CONFIG_UPDATED,
                    summary_text=summary,
                    org_id=resolved_org_id,
                    repo_id=repo_uuid,
                    actor_id=user_id,
                )
        except Exception as event_err:
            logger.warning("Failed to emit config_updated event: %s", event_err)

        return {"synced": True, "details": res}
    except DevOrbitConfigError as err:
        logger.warning(
            "Malformed .devorbit.yml in %s for repo %s; keeping existing DB cache: %s",
            clone_path,
            repo_id,
            err,
        )
        try:
            async with db_pool.acquire() as conn:
                await emit_event(
                    conn,
                    event_type=AgentEventType.CONFIG_INVALID_WARNING,
                    summary_text=f"Malformed .devorbit.yml: {err}"[:500],
                    org_id=resolved_org_id,
                    repo_id=repo_uuid,
                    actor_id=user_id,
                )
        except Exception as event_err:
            logger.warning("Failed to emit config_invalid_warning event: %s", event_err)

        return {"synced": False, "reason": f"malformed_config: {err}", "error": str(err)}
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
    org_id: str | None = None,
    config_content: str | None = None,
    pool: Any | None = None,
) -> dict[str, Any]:
    """Synchronizes .devorbit.yml during push webhook events if on default branch.

    Detects file additions, modifications, and deletions. On valid changes, updates
    the PostgreSQL cache and logs an event. On malformed configuration (syntax/schema error),
    catches DevOrbitConfigError safely, preserves existing DB rules, and logs a warning event.
    """
    try:
        activity.heartbeat(f"Syncing incremental .devorbit.yml for repo {repo_id}")
    except Exception:
        pass

    repo_uuid = normalize_uuid(repo_id)
    db_pool = pool or await get_db_pool()

    # Query DB to resolve org_id and default_branch if available
    resolved_org_id = org_id
    effective_default_branch = default_branch
    try:
        async with db_pool.acquire() as conn:
            repo_row = await conn.fetchrow(
                "SELECT default_branch, org_id FROM repos WHERE id = $1::uuid",
                repo_uuid,
            )
            if repo_row:
                if repo_row["default_branch"]:
                    effective_default_branch = repo_row["default_branch"]
                if not resolved_org_id and repo_row["org_id"]:
                    resolved_org_id = str(repo_row["org_id"])
    except Exception as exc:
        logger.debug(
            "Could not query repos table in sync_incremental_repo_config_activity: %s",
            exc,
        )

    norm_branch = branch.removeprefix("refs/heads/")
    norm_default = effective_default_branch.removeprefix("refs/heads/")
    if norm_branch != norm_default:
        logger.info(
            "Skipping DB cache sync for push to non-default branch '%s' (default='%s')",
            branch,
            effective_default_branch,
        )
        return {"synced": False, "reason": "non_default_branch"}

    from app.schemas.config import DevOrbitConfig

    removed = removed_files or []
    config_removed = any(f in (".devorbit.yml", ".devorbit.yaml") for f in removed)

    # Check if a config file is present in the sparse clone directory
    path: Path | None = None
    has_config_in_sparse = False
    if sparse_path:
        path = Path(sparse_path).resolve()
        if path.exists() and path.is_dir():
            has_config_in_sparse = (path / ".devorbit.yml").is_file() or (
                path / ".devorbit.yaml"
            ).is_file()

    # Edge Case: File Deletion — clear DB cache back to system defaults
    if config_removed and not has_config_in_sparse and config_content is None:
        try:
            default_cfg = DevOrbitConfig()
            res = await sync_devorbit_config_to_db(
                repo_uuid, default_cfg, user_id=user_id, pool=db_pool
            )
            summary = "Cleared repository configuration to system defaults (.devorbit.yml deleted)"
            try:
                async with db_pool.acquire() as conn:
                    await emit_event(
                        conn,
                        event_type=AgentEventType.CONFIG_DELETED,
                        summary_text=summary,
                        org_id=resolved_org_id,
                        repo_id=repo_uuid,
                        actor_id=user_id,
                    )
            except Exception as event_err:
                logger.warning("Failed to emit config_deleted event: %s", event_err)

            return {"synced": True, "reason": "config_deleted", "details": res}
        except Exception as exc:
            logger.warning(
                "Failed to sync default config on deletion for repo %s: %s",
                repo_id,
                exc,
            )
            return {"synced": False, "reason": str(exc)}

    # If no config content was passed and no file is in the sparse path
    if config_content is None:
        if not sparse_path:
            return {"synced": False, "reason": "no_sparse_path"}
        if path is None or not path.exists() or not path.is_dir():
            return {"synced": False, "reason": "sparse_path_missing"}
        if not has_config_in_sparse:
            return {"synced": False, "reason": "no_config_in_sparse_path"}

    # Re-parse and update cache
    try:
        if config_content is not None:
            config = parse_devorbit_config_yaml(config_content)
        elif path is not None:
            config = parse_devorbit_config(path)
        else:
            return {"synced": False, "reason": "no_config_source"}

        res = await sync_devorbit_config_to_db(repo_uuid, config, user_id=user_id, pool=db_pool)

        # Emit valid config change event to system event stream
        summary = (
            f"Updated repository configuration from .devorbit.yml "
            f"(zones={len(config.no_go_zones)}, max_files={config.blast_radius.max_files}, "
            f"max_lines={config.blast_radius.max_lines})"
        )
        try:
            async with db_pool.acquire() as conn:
                await emit_event(
                    conn,
                    event_type=AgentEventType.CONFIG_UPDATED,
                    summary_text=summary,
                    org_id=resolved_org_id,
                    repo_id=repo_uuid,
                    actor_id=user_id,
                )
        except Exception as event_err:
            logger.warning("Failed to emit config_updated event: %s", event_err)

        return {"synced": True, "details": res}
    except DevOrbitConfigError as err:
        logger.warning(
            "Malformed .devorbit.yml in sparse path for repo %s; keeping existing DB cache: %s",
            repo_id,
            err,
        )
        try:
            async with db_pool.acquire() as conn:
                await emit_event(
                    conn,
                    event_type=AgentEventType.CONFIG_INVALID_WARNING,
                    summary_text=f"Malformed .devorbit.yml: {err}"[:500],
                    org_id=resolved_org_id,
                    repo_id=repo_uuid,
                    actor_id=user_id,
                )
        except Exception as event_err:
            logger.warning("Failed to emit config_invalid_warning event: %s", event_err)

        return {"synced": False, "reason": f"malformed_config: {err}", "error": str(err)}
    except Exception as exc:
        logger.warning(
            "Failed to sync incremental .devorbit.yml config for repo %s: %s",
            repo_id,
            exc,
        )
        return {"synced": False, "reason": str(exc)}
