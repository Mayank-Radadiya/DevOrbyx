"""Configuration synchronization service (Task 140).

Promotes .devorbit.yml to the authoritative source of truth for repository-level
guardrails and execution parameters. Database tables (no_go_zones, blast_radius_rules,
repos test/lint commands, model_configs) act as a read-through cache and fail-safe
fallback.
"""

from __future__ import annotations

import logging
import uuid
from pathlib import Path
from typing import Any

from app.core.database import get_db_pool
from app.ingestion.embedder import normalize_uuid
from app.schemas.config import DevOrbitConfig
from app.utils.config_parser import DevOrbitConfigError, parse_devorbit_config

logger = logging.getLogger("devorbyx.services.config_sync")

VALID_MODEL_PROVIDERS = {"anthropic", "openai", "google", "custom"}


async def _resolve_user_id(
    conn: Any,
    repo_id: uuid.UUID,
    user_id: str | uuid.UUID | None = None,
) -> uuid.UUID:
    """Resolves a valid user UUID for foreign key constraints on guardrail tables."""
    if user_id:
        try:
            return normalize_uuid(user_id)
        except Exception:
            pass

    # Look up org owner or member associated with this repo
    owner_id = await conn.fetchval(
        """
        SELECT om.user_id
        FROM org_memberships om
        JOIN repos r ON r.org_id = om.org_id
        WHERE r.id = $1::uuid
        ORDER BY (CASE WHEN om.role = 'owner' THEN 1 WHEN om.role = 'maintainer' THEN 2 ELSE 3 END)
        LIMIT 1
        """,
        repo_id,
    )
    if owner_id:
        return owner_id

    # Fallback to any user in the database
    any_user = await conn.fetchval("SELECT id FROM users LIMIT 1")
    if any_user:
        return any_user

    # In synthetic test environments where users table might be empty, generate a deterministic UUID
    return uuid.UUID("00000000-0000-0000-0000-000000000001")


async def sync_devorbit_config_to_db(
    repo_id: str | uuid.UUID,
    config: DevOrbitConfig,
    user_id: str | uuid.UUID | None = None,
    pool: Any | None = None,
) -> dict[str, Any]:
    """Synchronizes a parsed DevOrbitConfig instance into the PostgreSQL cache tables.

    Updates:
    1. no_go_zones: Replaces existing zone patterns for repo_id.
    2. blast_radius_rules: Upserts max_files_changed and max_lines_changed.
    3. repos: Updates test_command and lint_command.
    4. model_configs: Upserts default provider and model_name.

    Args:
        repo_id: Target repository UUID.
        config: Validated DevOrbitConfig object.
        user_id: Optional triggering/actor user ID for created_by_user_id columns.
        pool: Optional asyncpg connection pool.

    Returns:
        dict summarizing the synchronized entities.
    """
    repo_uuid = normalize_uuid(repo_id)
    db_pool = pool or await get_db_pool()

    async with db_pool.acquire() as conn:
        actor_id = await _resolve_user_id(conn, repo_uuid, user_id)

        async with conn.transaction():
            # 1. Synchronize no_go_zones
            await conn.execute(
                "DELETE FROM no_go_zones WHERE repo_id = $1::uuid",
                repo_uuid,
            )
            for pattern in config.no_go_zones:
                clean_pattern = pattern.strip()
                if clean_pattern:
                    await conn.execute(
                        """
                        INSERT INTO no_go_zones (
                            id, repo_id, file_pattern, created_by_user_id, reason, created_at
                        )
                        VALUES (
                            gen_random_uuid(), $1::uuid, $2, $3::uuid,
                            'Synced from .devorbit.yml', NOW()
                        )
                        ON CONFLICT (repo_id, file_pattern) DO NOTHING
                        """,
                        repo_uuid,
                        clean_pattern,
                        actor_id,
                    )

            # 2. Synchronize blast_radius_rules
            max_files = config.blast_radius.max_files
            max_lines = config.blast_radius.max_lines
            await conn.execute(
                """
                INSERT INTO blast_radius_rules (
                    id, repo_id, max_files_changed, max_lines_changed,
                    created_by_user_id, created_at, updated_at
                )
                VALUES (gen_random_uuid(), $1::uuid, $2, $3, $4::uuid, NOW(), NOW())
                ON CONFLICT (repo_id) DO UPDATE
                SET max_files_changed = EXCLUDED.max_files_changed,
                    max_lines_changed = EXCLUDED.max_lines_changed,
                    updated_at = NOW()
                """,
                repo_uuid,
                max_files,
                max_lines,
                actor_id,
            )

            # 3. Synchronize test and lint commands on repos
            test_cmd = config.testing.test_command
            lint_cmd = config.testing.lint_command
            await conn.execute(
                """
                UPDATE repos
                SET test_command = $2,
                    lint_command = $3,
                    updated_at = NOW()
                WHERE id = $1::uuid
                """,
                repo_uuid,
                test_cmd,
                lint_cmd,
            )

            # 4. Synchronize model_configs
            if config.model and config.model.name:
                raw_provider = (config.model.provider or "anthropic").strip().lower()
                provider = raw_provider if raw_provider in VALID_MODEL_PROVIDERS else "custom"
                model_name = config.model.name.strip()

                await conn.execute(
                    """
                    INSERT INTO model_configs (
                        id, repo_id, provider, model_name, is_default, created_at, updated_at
                    )
                    VALUES (
                        gen_random_uuid(), $1::uuid, $2::model_provider, $3, TRUE, NOW(), NOW()
                    )
                    ON CONFLICT (repo_id, provider) DO UPDATE
                    SET model_name = EXCLUDED.model_name,
                        is_default = TRUE,
                        updated_at = NOW()
                    """,
                    repo_uuid,
                    provider,
                    model_name,
                )
                await conn.execute(
                    """
                    UPDATE model_configs
                    SET is_default = FALSE
                    WHERE repo_id = $1::uuid AND provider != $2::model_provider
                    """,
                    repo_uuid,
                    provider,
                )

    # Invalidate in-process LiteLLM model cache
    try:
        from app.core.litellm import _MODEL_CACHE

        _MODEL_CACHE.pop(str(repo_uuid), None)
    except Exception:
        pass

    logger.info(
        "Successfully synchronized .devorbit.yml config into DB cache for repo %s "
        "(zones=%d, blast_radius=%s/%s)",
        repo_uuid,
        len(config.no_go_zones),
        max_files,
        max_lines,
    )

    return {
        "repo_id": str(repo_uuid),
        "no_go_zones_count": len(config.no_go_zones),
        "max_files_changed": max_files,
        "max_lines_changed": max_lines,
        "test_command": test_cmd,
        "lint_command": lint_cmd,
        "model_provider": config.model.provider if config.model else None,
        "model_name": config.model.name if config.model else None,
    }


async def load_cached_guardrails_from_db(
    repo_id: str | uuid.UUID,
    pool: Any | None = None,
) -> dict[str, Any]:
    """Loads cached guardrail rules and execution parameters from database tables."""
    repo_uuid = normalize_uuid(repo_id)
    db_pool = pool or await get_db_pool()

    async with db_pool.acquire() as conn:
        zone_rows = await conn.fetch(
            """
            SELECT file_pattern FROM no_go_zones
            WHERE repo_id = $1::uuid
            ORDER BY created_at ASC
            """,
            repo_uuid,
        )
        rule = await conn.fetchrow(
            """
            SELECT max_files_changed, max_lines_changed FROM blast_radius_rules
            WHERE repo_id = $1::uuid
            """,
            repo_uuid,
        )
        repo_row = await conn.fetchrow(
            """
            SELECT test_command, lint_command FROM repos
            WHERE id = $1::uuid
            """,
            repo_uuid,
        )
        model_row = await conn.fetchrow(
            """
            SELECT provider, model_name FROM model_configs
            WHERE repo_id = $1::uuid AND is_default
            ORDER BY updated_at DESC LIMIT 1
            """,
            repo_uuid,
        )

    return {
        "no_go_zones": [r["file_pattern"] for r in zone_rows],
        "max_files_changed": rule["max_files_changed"] if rule else None,
        "max_lines_changed": rule["max_lines_changed"] if rule else None,
        "test_command": repo_row["test_command"] if repo_row else None,
        "lint_command": repo_row["lint_command"] if repo_row else None,
        "model_provider": model_row["provider"] if model_row else None,
        "model_name": model_row["model_name"] if model_row else None,
        "style_guide_paths": [],
        "auto_request_clarification": False,
    }


def _has_devorbit_config_file(directory: Path) -> bool:
    """Checks if .devorbit.yml or .devorbit.yaml exists in the given directory."""
    return (directory / ".devorbit.yml").is_file() or (directory / ".devorbit.yaml").is_file()


async def resolve_effective_config(
    repo_id: str | uuid.UUID,
    repo_path: str | Path | None = None,
    pool: Any | None = None,
) -> dict[str, Any]:
    """Resolves the authoritative configuration for a repository.

    Priority:
    1. Read and parse `.devorbit.yml` (or `.devorbit.yaml`) directly from `repo_path` if present.
    2. If the file is malformed (syntax error / validation error), log a warning and FAIL-SAFE
       fallback to the last known good database cache.
    3. If the file is missing from `repo_path` (or `repo_path` is not provided), fallback to
       cached database rules.
    4. If database cache has no rules, return safe system defaults.

    Args:
        repo_id: Repository UUID.
        repo_path: Local filesystem path where the repo is cloned (e.g. sandbox workspace).
        pool: Optional asyncpg connection pool.

    Returns:
        Dictionary with resolved configuration fields and a 'source' identifier.
    """
    repo_uuid = normalize_uuid(repo_id)

    # 1. Attempt live filesystem read
    if repo_path:
        path = Path(repo_path).resolve()
        if path.exists() and path.is_dir() and _has_devorbit_config_file(path):
            try:
                config = parse_devorbit_config(path)
                return {
                    "no_go_zones": config.no_go_zones,
                    "max_files_changed": config.blast_radius.max_files,
                    "max_lines_changed": config.blast_radius.max_lines,
                    "test_command": config.testing.test_command,
                    "lint_command": config.testing.lint_command,
                    "model_provider": config.model.provider,
                    "model_name": config.model.name,
                    "style_guide_paths": config.style_guide_paths,
                    "auto_request_clarification": config.auto_request_clarification,
                    "source": "yaml",
                }
            except DevOrbitConfigError as err:
                logger.warning(
                    "Malformed .devorbit.yml in %s (%s); failing safe to database cache: %s",
                    repo_path,
                    repo_uuid,
                    err,
                )
                cached = await load_cached_guardrails_from_db(repo_uuid, pool=pool)
                cached["source"] = "db_fallback_malformed_yaml"
                return cached
            except Exception as exc:
                logger.warning(
                    "Unexpected error reading .devorbit.yml in %s (%s); falling back to DB: %s",
                    repo_path,
                    repo_uuid,
                    exc,
                )
                cached = await load_cached_guardrails_from_db(repo_uuid, pool=pool)
                cached["source"] = "db_fallback_error"
                return cached

    # 2. Live file missing or no local repo path: load cached rules from database
    try:
        cached = await load_cached_guardrails_from_db(repo_uuid, pool=pool)
        cached["source"] = "db"
        return cached
    except Exception as exc:
        logger.warning(
            "Failed to load cached guardrails from database for repo %s: %s",
            repo_uuid,
            exc,
        )
        return {
            "no_go_zones": [],
            "max_files_changed": 10,
            "max_lines_changed": 500,
            "test_command": None,
            "lint_command": None,
            "model_provider": "anthropic",
            "model_name": "claude-3-5-sonnet",
            "style_guide_paths": [],
            "auto_request_clarification": False,
            "source": "default",
        }
