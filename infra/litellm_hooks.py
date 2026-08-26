"""LiteLLM Proxy Custom Hook: Secret Redaction and Budget Cap Validation.

Intercepts all outbound prompt and embedding payloads before they leave the
local network, ensuring:
1. Hardcoded secrets, API keys, credentials, and PII are sanitized.
2. The run has not exceeded its allocated budget cap before incurring provider costs.
"""

import asyncio
import logging
import os
import uuid as uuid_pkg
from decimal import Decimal
from typing import Any, Final

# Try importing asyncpg for database audit event persistence
try:
    import asyncpg
except ImportError:  # pragma: no cover
    asyncpg = None  # type: ignore[assignment]

# Try importing LiteLLM CustomLogger if available in runtime environment
try:
    from litellm.integrations.custom_logger import CustomLogger
except ImportError:  # pragma: no cover

    class CustomLogger:  # type: ignore[no-redef]
        """Fallback base class when litellm package is not directly installed."""


# Try importing LiteLLM native exceptions / FastAPI HTTPException
try:
    from litellm.exceptions import BudgetExceededError
except ImportError:  # pragma: no cover

    class BudgetExceededError(Exception):  # type: ignore[no-redef]
        """Fallback exception when litellm is not installed."""


try:
    from fastapi import HTTPException
except ImportError:  # pragma: no cover

    class HTTPException(Exception):  # type: ignore[no-redef]
        """Fallback HTTPException when fastapi is not installed."""

        def __init__(self, status_code: int = 400, detail: str = "") -> None:
            super().__init__(detail)
            self.status_code = status_code
            self.detail = detail


class BudgetLimitExceededException(HTTPException, BudgetExceededError):
    """Exception raised when an LLM request exceeds its allocated budget cap."""

    def __init__(
        self,
        detail: str = "Budget limit exceeded for run",
        status_code: int = 400,
        current_cost: float = 0.0,
        max_budget: float = 0.0,
        entity_type: str = "general",
    ) -> None:
        super().__init__(status_code=status_code, detail=detail)
        self.current_cost = current_cost
        self.max_budget = max_budget
        self.entity_type = entity_type  # required by litellm's internal error logging
        self.message = detail


# Import scanner module (supports direct container path or package import)
try:
    from scanner import REDACTED_PII, REDACTED_SECRET, redact_sensitive_data
except ImportError:
    try:
        from app.security.scanner import (
            REDACTED_PII,
            REDACTED_SECRET,
            redact_sensitive_data,
        )
    except ImportError:  # pragma: no cover
        from security.scanner import (  # type: ignore[no-redef]
            REDACTED_PII,
            REDACTED_SECRET,
            redact_sensitive_data,
        )

logger = logging.getLogger("litellm.hooks")


def extract_request_metadata(
    data: dict[str, Any] | None = None,
    kwargs: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Extracts metadata dictionary from request payload or kwargs.

    Checks standard OpenAI payload 'metadata', 'litellm_metadata', and kwargs.
    Safely handles None inputs without raising TypeErrors.
    """
    metadata: dict[str, Any] = {}

    if isinstance(data, dict):
        if isinstance(data.get("metadata"), dict):
            metadata.update(data["metadata"])
        if isinstance(data.get("litellm_metadata"), dict):
            metadata.update(data["litellm_metadata"])

    if isinstance(kwargs, dict):
        if isinstance(kwargs.get("metadata"), dict):
            metadata.update(kwargs["metadata"])
        litellm_params = kwargs.get("litellm_params")
        if isinstance(litellm_params, dict) and isinstance(
            litellm_params.get("metadata"), dict
        ):
            metadata.update(litellm_params["metadata"])
        if isinstance(kwargs.get("litellm_metadata"), dict):
            metadata.update(kwargs["litellm_metadata"])

    # Validate presence of context IDs
    run_id = metadata.get("run_id")
    org_id = metadata.get("org_id")
    repo_id = metadata.get("repo_id")
    issue_id = metadata.get("issue_id")

    if not metadata or not (run_id or org_id or repo_id or issue_id):
        logger.warning(
            "WARN: Request missing budget/cost context metadata "
            "(run_id: %s, org_id: %s, repo_id: %s, issue_id: %s)",
            run_id,
            org_id,
            repo_id,
            issue_id,
        )

    return metadata


def extract_token_usage(
    response_obj: Any = None,
    kwargs: dict[str, Any] | None = None,
) -> dict[str, int]:
    """Safely extracts token usage numbers from response_obj or kwargs."""
    usage_data: dict[str, int] = {
        "prompt_tokens": 0,
        "completion_tokens": 0,
        "total_tokens": 0,
    }

    usage = None
    if response_obj is not None:
        if isinstance(response_obj, dict):
            usage = response_obj.get("usage")
        else:
            usage = getattr(response_obj, "usage", None)

    if usage is None and isinstance(kwargs, dict):
        usage = kwargs.get("response_usage")

    if usage is not None:
        if isinstance(usage, dict):
            usage_data["prompt_tokens"] = int(usage.get("prompt_tokens") or 0)
            usage_data["completion_tokens"] = int(usage.get("completion_tokens") or 0)
            usage_data["total_tokens"] = int(usage.get("total_tokens") or 0)
        else:
            usage_data["prompt_tokens"] = int(getattr(usage, "prompt_tokens", 0) or 0)
            usage_data["completion_tokens"] = int(
                getattr(usage, "completion_tokens", 0) or 0
            )
            usage_data["total_tokens"] = int(getattr(usage, "total_tokens", 0) or 0)

    if usage_data["total_tokens"] == 0:
        usage_data["total_tokens"] = (
            usage_data["prompt_tokens"] + usage_data["completion_tokens"]
        )

    return usage_data


def record_cost_delta(
    metadata: dict[str, Any] | None,
    cost_delta: float,
    usage: dict[str, int],
    model: str = "unknown",
) -> str:
    """Formats and logs structured cost tracking entry to stdout/logger.

    Stubbed for Task 15. In Tasks 23, 24, 28 this will persist entries
    into agent_event_logs, budget_caps, and runs database tables.
    """
    meta = metadata if isinstance(metadata, dict) else {}
    run_id = meta.get("run_id", "unknown")
    org_id = meta.get("org_id", "unknown")
    repo_id = meta.get("repo_id", "unknown")
    issue_id = meta.get("issue_id", "unknown")

    prompt_tokens = usage.get("prompt_tokens", 0)
    completion_tokens = usage.get("completion_tokens", 0)
    total_tokens = usage.get("total_tokens", 0)

    log_line = (
        f"COST_TRACK: run_id={run_id} org_id={org_id} repo_id={repo_id} issue_id={issue_id} "
        f"model={model} prompt_tokens={prompt_tokens} completion_tokens={completion_tokens} "
        f"total_tokens={total_tokens} cost=${cost_delta:.6f}"
    )
    print(log_line, flush=True)
    logger.info(log_line)
    return log_line


_db_pool: Any = None
_pool_lock = asyncio.Lock()


async def get_db_pool() -> Any:
    """Returns or lazily creates a singleton asyncpg connection pool for audit logging."""
    global _db_pool
    if asyncpg is None:
        return None

    if _db_pool is None:
        async with _pool_lock:
            if _db_pool is None:
                db_url = os.getenv(
                    "HOOK_DATABASE_URL",
                    os.getenv(
                        "DATABASE_URL",
                        "postgresql://devorbyx:devorbyx@localhost:5432/devorbyx",
                    ),
                )
                if db_url.startswith("postgres://"):
                    db_url = "postgresql://" + db_url[len("postgres://") :]
                # LiteLLM proxy appends Prisma connection params
                # (e.g. ?connection_limit=...) to DATABASE_URL at startup;
                # asyncpg rejects those as unknown server params.
                db_url = db_url.split("?", 1)[0]
                try:
                    _db_pool = await asyncio.wait_for(
                        asyncpg.create_pool(
                            dsn=db_url,
                            min_size=1,
                            max_size=5,
                            command_timeout=10,
                            statement_cache_size=0,
                        ),
                        timeout=15,
                    )
                except Exception as exc:  # noqa: BLE001 — fail-safe for proxy stability
                    logger.warning(
                        "Failed to initialize asyncpg pool for litellm hooks: %s", exc
                    )
                    return None
    return _db_pool


async def close_db_pool() -> None:
    """Closes the asyncpg connection pool if active."""
    global _db_pool
    if _db_pool is not None:
        try:
            await _db_pool.close()
        except Exception:  # noqa: BLE001, S110 — best-effort teardown
            pass
        _db_pool = None


_redis_client: Any = None


async def _get_redis() -> Any:
    """Lazy shared Redis client for best-effort SSE event publishing."""
    global _redis_client
    if _redis_client is None:
        import redis.asyncio as aioredis

        _redis_client = aioredis.from_url(
            os.environ.get("REDIS_URL", "redis://localhost:6379"),
            decode_responses=True,
        )
    return _redis_client


async def _publish_event(payload: dict[str, Any]) -> None:
    """Best-effort publish of an agent_event_logs row to its run's SSE channel."""
    run_id = payload.get("run_id")
    if not run_id:
        return
    try:
        import json as json_pkg

        await (await _get_redis()).publish(
            f"run:{run_id}:events", json_pkg.dumps(payload, default=str)
        )
    except Exception:  # noqa: BLE001 — publish must never break cost tracking
        logger.debug("SSE publish failed for run %s", run_id)


async def record_agent_event_log_db(
    run_id: str | None,
    event_type: str,
    summary_text: str,
    cost_delta: float,
    actor_id: str | None = None,
    org_id: str | None = None,
    repo_id: str | None = None,
) -> bool:
    """Asynchronously inserts an audit row into agent_event_logs in PostgreSQL.

    Accepts events scoped by run_id OR just org_id (non-run LLM spend).
    Publishes the persisted row to ``run:{id}:events`` for SSE consumers.
    Fail-safe: Returns False on any validation/DB error and never raises exceptions to callers.
    """
    if run_id is None and not org_id:
        return False

    def _uuid(val: str | None) -> Any:
        if not val:
            return None
        try:
            return uuid_pkg.UUID(str(val))
        except (ValueError, TypeError, AttributeError):
            return None

    run_uuid = _uuid(run_id)
    org_uuid = _uuid(org_id)
    repo_uuid = _uuid(repo_id)
    actor_uuid = _uuid(actor_id)

    # agent_event_logs.run_id is NOT NULL (Epic 2 spec): every persisted audit
    # event must belong to a run. Cost accounting for run-less calls still
    # happens in record_cost_db; only the event-log row is skipped.
    if run_uuid is None:
        logger.debug(
            "Skipping agent_event_logs write: no valid run_id (org_id=%s)",
            org_id,
        )
        return False

    pool = await get_db_pool()
    if pool is None:
        logger.warning(
            "Database pool unavailable, skipping agent_event_logs write for run_id %s",
            run_id,
        )
        return False

    try:
        async with pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                INSERT INTO agent_event_logs (
                    run_id,
                    org_id,
                    repo_id,
                    event_type,
                    summary_text,
                    actor_id,
                    cost_delta,
                    timestamp
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, clock_timestamp())
                RETURNING id, run_id, org_id, repo_id, timestamp, event_type,
                          summary_text, actor_id, cost_delta
                """,
                run_uuid,
                org_uuid,
                repo_uuid,
                event_type,
                summary_text,
                actor_uuid,
                Decimal(f"{cost_delta:.6f}"),
            )
        if row:
            await _publish_event(
                {
                    "id": str(row["id"]),
                    "run_id": str(row["run_id"]) if row["run_id"] else None,
                    "org_id": str(row["org_id"]) if row["org_id"] else None,
                    "repo_id": str(row["repo_id"]) if row["repo_id"] else None,
                    "timestamp": row["timestamp"].isoformat(),
                    "event_type": row["event_type"],
                    "summary_text": row["summary_text"],
                    "actor_id": str(row["actor_id"]) if row["actor_id"] else None,
                    "cost_delta": float(row["cost_delta"]),
                }
            )
        return True
    except Exception:
        logger.exception("Failed to insert agent_event_log for run_id %s", run_id)
        return False


async def record_cost_db(metadata: dict[str, Any] | None, cost_delta: float) -> bool:
    """Increments live spend counters for Task 15 (replaces the Task 15 stub).

    Updates budget_caps.current_spend (matching org_id/repo_id) and
    runs.total_cost (matching run_id). Fail-safe: returns False and never
    raises on validation/DB errors.
    """
    if not isinstance(metadata, dict) or cost_delta <= 0:
        return False

    run_id = metadata.get("run_id")
    org_id = metadata.get("org_id")
    repo_id = metadata.get("repo_id")
    issue_id = metadata.get("issue_id")

    run_uuid = None
    if run_id:
        try:
            run_uuid = uuid_pkg.UUID(str(run_id))
        except (ValueError, TypeError, AttributeError):
            run_uuid = None

    org_uuid = None
    if org_id:
        try:
            org_uuid = uuid_pkg.UUID(str(org_id))
        except (ValueError, TypeError, AttributeError):
            org_uuid = None

    repo_uuid = None
    if repo_id:
        try:
            repo_uuid = uuid_pkg.UUID(str(repo_id))
        except (ValueError, TypeError, AttributeError):
            repo_uuid = None

    issue_uuid = None
    if issue_id:
        try:
            issue_uuid = uuid_pkg.UUID(str(issue_id))
        except (ValueError, TypeError, AttributeError):
            issue_uuid = None

    if not run_uuid and not org_uuid and not repo_uuid and not issue_uuid:
        return False

    pool = await get_db_pool()
    if pool is None:
        logger.warning(
            "Database pool unavailable, skipping spend increment for run %s", run_id
        )
        return False

    cost = Decimal(f"{cost_delta:.6f}")
    try:
        async with pool.acquire() as conn:
            if org_uuid or repo_uuid:
                # Org/repo-scope caps (never per_issue — those accrue only for
                # their own issue's spend, matched below).
                await conn.execute(
                    """
                    UPDATE budget_caps
                    SET current_spend = current_spend + $1,
                        updated_at = clock_timestamp()
                    WHERE ($2::uuid IS NULL OR org_id = $2)
                      AND ($3::uuid IS NULL OR repo_id = $3)
                      AND ($4::uuid IS NOT NULL OR issue_id IS NULL)
                      AND cap_type <> 'per_issue'
                    """,
                    cost,
                    org_uuid,
                    repo_uuid,
                    issue_uuid,
                )
            if org_uuid and issue_uuid:
                # Per-issue cap accrual: only the exact issue's spend counts.
                await conn.execute(
                    """
                    UPDATE budget_caps
                    SET current_spend = current_spend + $1,
                        updated_at = clock_timestamp()
                    WHERE org_id = $2 AND issue_id = $3 AND cap_type = 'per_issue'
                    """,
                    cost,
                    org_uuid,
                    issue_uuid,
                )
            if run_uuid:
                await conn.execute(
                    """
                    UPDATE runs
                    SET total_cost = total_cost + $1
                    WHERE id = $2::uuid
                    """,
                    cost,
                    run_uuid,
                )
        return True
    except Exception:
        logger.exception("Failed to increment spend counters for run %s", run_id)
        return False


async def check_budget_cap(metadata: dict[str, Any] | None) -> bool:
    """Checks whether the requested run has exceeded its allocated budget cap.

    1. Checks simulation flag: 'simulate_budget_exceeded': True (or 'true') returns False.
    2. Queries Postgres budget_caps table for active caps matching org_id and/or repo_id.
    3. If any relevant cap has current_spend >= cap_amount, returns False to reject call.
    4. If no caps are exceeded, returns True.
    """
    if not isinstance(metadata, dict):
        return True

    # 1. Simulation flag check
    simulate_exceeded = metadata.get("simulate_budget_exceeded")
    if simulate_exceeded is True or (
        isinstance(simulate_exceeded, str)
        and simulate_exceeded.strip().lower() == "true"
    ):
        logger.info(
            "INFO: [BUDGET] Simulated budget exceeded triggered for metadata: %s",
            metadata,
        )
        return False

    org_id = metadata.get("org_id")
    repo_id = metadata.get("repo_id")
    issue_id = metadata.get("issue_id")

    # If no identifiers provided, pass through safely
    if not org_id and not repo_id and not issue_id:
        return True

    # Validate UUIDs
    org_uuid = None
    if org_id:
        try:
            org_uuid = uuid_pkg.UUID(str(org_id))
        except (ValueError, TypeError, AttributeError):
            org_uuid = None

    repo_uuid = None
    if repo_id:
        try:
            repo_uuid = uuid_pkg.UUID(str(repo_id))
        except (ValueError, TypeError, AttributeError):
            repo_uuid = None

    issue_uuid = None
    if issue_id:
        try:
            issue_uuid = uuid_pkg.UUID(str(issue_id))
        except (ValueError, TypeError, AttributeError):
            issue_uuid = None

    if not org_uuid and not repo_uuid and not issue_uuid:
        logger.debug(
            "Skipping budget_caps check for non-UUID org_id=%s, repo_id=%s",
            org_id,
            repo_id,
        )
        return True

    pool = await get_db_pool()
    if pool is None:
        logger.warning(
            "Database pool unavailable, skipping budget_caps check for org_id=%s, repo_id=%s",
            org_id,
            repo_id,
        )
        return True

    try:
        async with pool.acquire() as conn:
            # Query all relevant caps:
            # - Org-level caps: org_id = $1 AND repo_id IS NULL (never per_issue rows)
            # - Repo-level caps: repo_id = $2
            # - Per-issue caps: org_id = $1 AND issue_id = $3 — matched ONLY when the
            #   request metadata carries the same issue_id; never falls back to
            #   repo-wide/org-wide scope.
            query = """
                SELECT cap_type, cap_amount, current_spend, issue_id
                FROM budget_caps
                WHERE (
                    (
                        $1::uuid IS NOT NULL AND org_id = $1 AND repo_id IS NULL
                        AND cap_type <> 'per_issue'
                    )
                    OR ($2::uuid IS NOT NULL AND repo_id = $2 AND cap_type <> 'per_issue')
                    OR (
                        cap_type = 'per_issue'
                        AND $1::uuid IS NOT NULL AND org_id = $1
                        AND $3::uuid IS NOT NULL AND issue_id = $3
                    )
                )
            """
            rows = await conn.fetch(query, org_uuid, repo_uuid, issue_uuid)
            for row in rows:
                cap_amount = Decimal(str(row["cap_amount"]))
                current_spend = Decimal(str(row["current_spend"]))
                if current_spend >= cap_amount:
                    logger.warning(
                        "WARN: [BUDGET] Budget cap exceeded (type: %s, cap: %s, current: %s) "
                        "for org_id: %s, repo_id: %s",
                        row.get("cap_type"),
                        cap_amount,
                        current_spend,
                        org_id,
                        repo_id,
                    )
                    return False
        return True
    except Exception:
        logger.exception("Error checking budget cap in database")
        # Fail closed on unexpected DB query errors when enforcing limits
        return False


class SecretRedactionHook(CustomLogger):
    """LiteLLM proxy pre-call hook that redacts secrets/PII and validates budget caps."""

    def __init__(self) -> None:
        super().__init__()

    def _redact_text(self, text: str) -> tuple[str, bool]:
        """Redacts text using the scanner module and returns (redacted_text, was_altered)."""
        if not text or not isinstance(text, str):
            return text, False
        redacted = redact_sensitive_data(text)
        return redacted, (redacted != text)

    def _redact_messages(self, messages: list[Any]) -> bool:
        """Redacts messages list in-place (supports plain string and multimodal content blocks)."""
        altered = False
        for msg in messages:
            if not isinstance(msg, dict):
                continue

            content = msg.get("content")
            if isinstance(content, str):
                redacted, changed = self._redact_text(content)
                if changed:
                    msg["content"] = redacted
                    altered = True
            elif isinstance(content, list):
                # Multimodal content parts (e.g. [{"type": "text", "text": "..."}])
                for part in content:
                    if (
                        isinstance(part, dict)
                        and "text" in part
                        and isinstance(part["text"], str)
                    ):
                        redacted, changed = self._redact_text(part["text"])
                        if changed:
                            part["text"] = redacted
                            altered = True
                    elif isinstance(part, str):
                        # Some legacy clients send list of string parts
                        idx = content.index(part)
                        redacted, changed = self._redact_text(part)
                        if changed:
                            content[idx] = redacted
                            altered = True
        return altered

    def _redact_prompt(self, data: dict[str, Any]) -> bool:
        """Redacts completion prompt in-place (supports str or list of str)."""
        altered = False
        prompt = data.get("prompt")
        if isinstance(prompt, str):
            redacted, changed = self._redact_text(prompt)
            if changed:
                data["prompt"] = redacted
                altered = True
        elif isinstance(prompt, list):
            new_prompts: list[Any] = []
            for item in prompt:
                if isinstance(item, str):
                    redacted, changed = self._redact_text(item)
                    if changed:
                        altered = True
                    new_prompts.append(redacted)
                else:
                    new_prompts.append(item)
            data["prompt"] = new_prompts
        return altered

    def _redact_input(self, data: dict[str, Any]) -> bool:
        """Redacts embedding input in-place (supports str or list of str)."""
        altered = False
        inp = data.get("input")
        if isinstance(inp, str):
            redacted, changed = self._redact_text(inp)
            if changed:
                data["input"] = redacted
                altered = True
        elif isinstance(inp, list):
            new_inputs: list[Any] = []
            for item in inp:
                if isinstance(item, str):
                    redacted, changed = self._redact_text(item)
                    if changed:
                        altered = True
                    new_inputs.append(redacted)
                else:
                    # Token integers or structured embedding objects
                    new_inputs.append(item)
            data["input"] = new_inputs
        return altered

    def redact_payload(self, data: dict[str, Any], call_type: str = "unknown") -> bool:
        """Inspects and redacts secrets/PII across messages, prompt, and input fields.

        Returns True if any content was altered, False otherwise.
        """
        if not isinstance(data, dict):
            return False

        altered = False

        # 1. Chat completions messages
        if (
            "messages" in data
            and isinstance(data["messages"], list)
            and self._redact_messages(data["messages"])
        ):
            altered = True

        # 2. Text completion prompt
        if "prompt" in data and self._redact_prompt(data):
            altered = True

        # 3. Embeddings input
        if "input" in data and self._redact_input(data):
            altered = True

        if altered:
            model = data.get("model", "unknown")
            log_msg = (
                f"INFO: [SECURITY] Redaction applied to outbound {call_type} "
                f"request payload (model: {model})"
            )
            print(log_msg, flush=True)
            logger.info(log_msg)

        return altered

    async def async_pre_call_hook(
        self,
        user_api_key_dict: Any = None,
        cache: Any = None,
        data: dict[str, Any] | None = None,
        call_type: str | None = None,
        **kwargs: Any,
    ) -> dict[str, Any] | None:
        """LiteLLM proxy pre-call hook invoked before outbound LLM requests.

        Executes:
        1. Sensitive secret and PII redaction on the request payload.
        2. Budget cap validation for the target run.
        """
        if not isinstance(data, dict):
            return data

        # Stage 1: Redaction of Secrets and PII
        self.redact_payload(data, call_type=call_type or "unknown")

        # Stage 2: Budget Cap Validation
        metadata = extract_request_metadata(data=data, kwargs=kwargs)
        if not await check_budget_cap(metadata):
            org_id = metadata.get("org_id", "unknown")
            repo_id = metadata.get("repo_id", "unknown")
            issue_id = metadata.get("issue_id", "unknown")
            err_msg = (
                f"BudgetLimitExceededException: Budget limit exceeded for run "
                f"(org_id={org_id}, repo_id={repo_id}, issue_id={issue_id})"
            )
            logger.error("ERROR: [BUDGET] %s", err_msg)
            raise BudgetLimitExceededException(detail=err_msg, entity_type="org")

        return data

    async def async_success_hook(
        self,
        kwargs: dict[str, Any],
        response_obj: Any,
        start_time: Any = None,
        end_time: Any = None,
    ) -> None:
        """LiteLLM proxy post-call hook invoked after a successful LLM provider response.

        Extracts native cost calculation and token usage, logs them, and persists
        the audit record into PostgreSQL agent_event_logs.
        """
        try:
            raw_cost = kwargs.get("response_cost") if isinstance(kwargs, dict) else None
            cost_delta = float(raw_cost) if raw_cost is not None else 0.0

            usage = extract_token_usage(response_obj=response_obj, kwargs=kwargs)
            metadata = extract_request_metadata(kwargs=kwargs)

            model = "unknown"
            if isinstance(kwargs, dict):
                model = kwargs.get("model") or "unknown"
            if model == "unknown" and response_obj is not None:
                if isinstance(response_obj, dict):
                    model = response_obj.get("model", "unknown")
                else:
                    model = getattr(response_obj, "model", "unknown")

            record_cost_delta(
                metadata=metadata,
                cost_delta=cost_delta,
                usage=usage,
                model=model,
            )

            # Un-stubbed: Persist LLM_CALL audit log into agent_event_logs table
            md = metadata if isinstance(metadata, dict) else {}
            run_id = md.get("run_id")
            actor_id = md.get("actor_id")
            org_id = md.get("org_id")
            repo_id = md.get("repo_id")
            if run_id or org_id:
                prompt_tokens = usage.get("prompt_tokens", 0)
                completion_tokens = usage.get("completion_tokens", 0)
                summary_text = (
                    f"LLM call {model}: {prompt_tokens} prompt tokens, "
                    f"{completion_tokens} completion tokens, cost ${cost_delta:.6f}"
                )
                await record_agent_event_log_db(
                    run_id=str(run_id) if run_id else None,
                    event_type="LLM_CALL",
                    summary_text=summary_text,
                    cost_delta=cost_delta,
                    actor_id=str(actor_id) if actor_id else None,
                    org_id=str(org_id) if org_id else None,
                    repo_id=str(repo_id) if repo_id else None,
                )

            # Task 15: increment live spend counters (budget_caps, runs).
            await record_cost_db(metadata=metadata, cost_delta=cost_delta)
        except Exception:
            # Guarantee cost tracking errors never crash proxy response pipeline
            logger.exception("ERROR: [COST_TRACK] Exception in async_success_hook")

    async def async_log_success_event(
        self,
        kwargs: dict[str, Any],
        response_obj: Any,
        start_time: Any = None,
        end_time: Any = None,
    ) -> None:
        """LiteLLM logging pipeline success handler."""
        await self.async_success_hook(
            kwargs=kwargs,
            response_obj=response_obj,
            start_time=start_time,
            end_time=end_time,
        )

    def log_success_event(
        self,
        kwargs: dict[str, Any],
        response_obj: Any,
        start_time: Any = None,
        end_time: Any = None,
    ) -> None:
        """Synchronous fallback logger success handler."""
        try:
            raw_cost = kwargs.get("response_cost") if isinstance(kwargs, dict) else None
            cost_delta = float(raw_cost) if raw_cost is not None else 0.0

            usage = extract_token_usage(response_obj=response_obj, kwargs=kwargs)
            metadata = extract_request_metadata(kwargs=kwargs)
            model = (
                kwargs.get("model", "unknown")
                if isinstance(kwargs, dict)
                else "unknown"
            )

            record_cost_delta(
                metadata=metadata,
                cost_delta=cost_delta,
                usage=usage,
                model=model,
            )
        except Exception:
            logger.exception("ERROR: [COST_TRACK] Exception in sync log_success_event")


# Instantiate singleton instance for LiteLLM proxy registration
proxy_handler_instance: Final = SecretRedactionHook()
redaction_hook: Final = proxy_handler_instance

__all__ = [
    "REDACTED_PII",
    "REDACTED_SECRET",
    "BudgetLimitExceededException",
    "SecretRedactionHook",
    "check_budget_cap",
    "close_db_pool",
    "extract_request_metadata",
    "extract_token_usage",
    "get_db_pool",
    "proxy_handler_instance",
    "record_agent_event_log_db",
    "record_cost_db",
    "record_cost_delta",
    "redaction_hook",
]
