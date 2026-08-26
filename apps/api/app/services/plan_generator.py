"""AI work-plan generation service (Task 67)."""

import json
import logging

import httpx

from app.core.config import settings
from app.core.litellm import byok_request_fields
from app.schemas.run import WorkPlanResult, WorkPlanStep

logger = logging.getLogger("devorbyx.services.plan_generator")

PLAN_SYSTEM_PROMPT = (
    "You are a senior software engineer producing an implementation work plan for a GitHub "
    "issue. Respond ONLY with JSON matching the requested schema. The 'testing_strategy' "
    "field MUST always be populated with a concrete verification approach — plans without "
    "one are rejected. Estimate scope realistically in estimated_total_files / "
    "estimated_total_lines and per-step estimated_lines. Keep steps small and ordered; for "
    "each step list every repo-relative path in files_to_modify."
)

RETRY_POLICY_ATTEMPTS = 2


class PlanValidationError(ValueError):
    """Raised when the LLM returns a plan missing required fields (Task 67)."""


def _litellm_base_url() -> str:
    return getattr(settings, "LITELLM_PROXY_URL", None) or "http://localhost:4000"


async def call_litellm_plan(
    title: str,
    body: str,
    repo_context: str,
    steering_instruction: str | None = None,
    previous_summary: str | None = None,
    model_name: str | None = None,
    metadata: dict | None = None,
    extra_context: str | None = None,
) -> tuple[WorkPlanResult, dict]:
    """Call the LiteLLM proxy for a structured work plan (issue_triage pattern).

    Returns (plan, meta) where meta carries model/raw usage for snapshot logging.
    Raises PlanValidationError when the LLM omits testing_strategy.
    """
    user_content = (
        f"Issue title: {title}\n\nIssue body:\n{body}\n\nRepository context:\n{repo_context}"
    )
    if extra_context:
        user_content += f"\n\n{extra_context}"
    if steering_instruction:
        user_content += (
            f"\n\nThe user steers this regeneration with the following instruction:\n"
            f"{steering_instruction}\n"
            + (f"Previous plan summary: {previous_summary}\n" if previous_summary else "")
            + "Produce a NEW plan honoring the steering instruction."
        )

    messages = [
        {"role": "system", "content": PLAN_SYSTEM_PROMPT},
        {"role": "user", "content": user_content},
    ]
    response_format = {
        "type": "json_schema",
        "json_schema": {
            "name": "work_plan",
            "schema": {
                "type": "object",
                "properties": {
                    "summary": {"type": "string"},
                    "steps": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "id": {"type": "string"},
                                "description": {"type": "string"},
                                "files_to_modify": {
                                    "type": "array",
                                    "items": {"type": "string"},
                                },
                                "estimated_lines": {"type": "integer", "minimum": 0},
                            },
                            "required": [
                                "id",
                                "description",
                                "files_to_modify",
                                "estimated_lines",
                            ],
                        },
                    },
                    "risk_assessment": {
                        "type": "object",
                        "properties": {
                            "blast_radius": {
                                "type": "string",
                                "enum": ["low", "medium", "high"],
                            },
                            "modified_files_count": {"type": "integer", "minimum": 0},
                            "critical_files_count": {"type": "integer", "minimum": 0},
                        },
                    },
                    "confidence": {"type": "number", "minimum": 0, "maximum": 1},
                    "testing_strategy": {"type": "string"},
                    "estimated_total_files": {"type": "integer", "minimum": 0},
                    "estimated_total_lines": {"type": "integer", "minimum": 0},
                },
                "required": [
                    "summary",
                    "steps",
                    "testing_strategy",
                    "estimated_total_files",
                    "estimated_total_lines",
                ],
            },
        },
    }

    payload = {
        "model": model_name or getattr(settings, "RUN_PLAN_MODEL", None) or "gpt-4o-mini",
        "messages": messages,
        "response_format": response_format,
        "temperature": 0.2,
    }
    if metadata:
        # LiteLLM hooks (cost/budget) key off metadata.run_id.
        payload["metadata"] = metadata
    auth_token, byok_body, key_source = await byok_request_fields(
        (metadata or {}).get("org_id"), payload["model"]
    )
    logger.info("LiteLLM call key_source=%s model=%s", key_source, payload["model"])
    payload.update(byok_body)
    headers = {}
    if auth_token:
        headers["Authorization"] = f"Bearer {auth_token}"

    base = _litellm_base_url()
    last_error: Exception | None = None
    for endpoint in ("/chat/completions", "/v1/chat/completions"):
        try:
            async with httpx.AsyncClient(timeout=60) as client:
                resp = await client.post(f"{base}{endpoint}", json=payload, headers=headers)
                if resp.status_code == 404:
                    last_error = RuntimeError(f"{endpoint} not found")
                    continue
                resp.raise_for_status()
                data = resp.json()
                choice = data["choices"][0]
                content = choice["message"]["content"]
                parsed = WorkPlanResult.model_validate(json.loads(content))
                # Task 67 acceptance: testing_strategy is NOT optional — a plan
                # without one is a hard error (never a null-strategy plan).
                if not (parsed.testing_strategy or "").strip():
                    raise PlanValidationError("LLM returned a work plan without testing_strategy")
                usage = data.get("usage") or {}
                meta = {
                    "model": data.get("model") or payload["model"],
                    "raw_content": content,
                    "prompt_tokens": int(usage.get("prompt_tokens") or 0),
                    "completion_tokens": int(usage.get("completion_tokens") or 0),
                }
                return parsed, meta
        except (httpx.HTTPError, httpx.TimeoutException, KeyError, ValueError, TypeError) as exc:
            last_error = exc
            logger.warning("Plan generation attempt via %s failed: %s", endpoint, exc)
            continue

    raise RuntimeError(f"All plan-generation endpoints failed: {last_error}")


def create_safe_fallback_plan(title: str) -> WorkPlanResult:
    """Deterministic minimal plan when the LLM call fails."""
    return WorkPlanResult(
        summary=f"Fallback plan for '{title}'. Automatic generation failed; review manually.",
        steps=[
            WorkPlanStep(
                id="step-1",
                description="Investigate the issue and implement a fix manually.",
                files_to_modify=[],
            )
        ],
        risk_assessment=None,
        confidence=0.0,
        testing_strategy=(
            "Manual verification required: run existing test suite and validate "
            "behavior against the issue description."
        ),
        estimated_total_files=1,
        estimated_total_lines=10,
    )


async def generate_work_plan(
    title: str,
    body: str,
    repo_context: str,
    steering_instruction: str | None = None,
    previous_summary: str | None = None,
    model_name: str | None = None,
    metadata: dict | None = None,
    extra_context: str | None = None,
) -> tuple[WorkPlanResult, dict | None]:
    """Generate a work plan; never raises — falls back deterministically.

    Returns (plan, meta) — meta is None when the deterministic fallback was used.
    A missing testing_strategy from the LLM is a PlanValidationError inside
    call_litellm_plan; the fallback below always carries a strategy.
    """
    try:
        result, meta = await call_litellm_plan(
            title,
            body,
            repo_context,
            steering_instruction=steering_instruction,
            previous_summary=previous_summary,
            model_name=model_name,
            metadata=metadata,
            extra_context=extra_context,
        )
        return result, meta
    except Exception as exc:
        logger.error("Work-plan generation failed, using fallback: %s", exc)
        return create_safe_fallback_plan(title), None
