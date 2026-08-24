"""Heuristic pre-flight cost estimation for a work plan.

# ponytail: tokens are approximated as lines x K with a fixed input/output
# split; replace with real usage from agent_event_logs.cost_delta once
# LLM_CALL events flow (P2 pipeline already records them).
"""

from __future__ import annotations

from typing import Any

TOKENS_PER_LINE = 150
INPUT_SHARE = 0.7
MIN_FACTOR = 0.6
MAX_FACTOR = 1.6
FALLBACK_LINES_PER_STEP = 200

PRICING_TABLE: dict[str, dict[str, float]] = {
    "claude-3-5-sonnet-20240620": {"input_per_1k_usd": 0.003, "output_per_1k_usd": 0.015},
    "gpt-4o": {"input_per_1k_usd": 0.0025, "output_per_1k_usd": 0.01},
    "gpt-4o-mini": {"input_per_1k_usd": 0.00015, "output_per_1k_usd": 0.0006},
    "text-embedding-3-small": {"input_per_1k_usd": 0.00002, "output_per_1k_usd": 0.00002},
}

DEFAULT_PRICING = PRICING_TABLE["gpt-4o"]


def _pricing(model_name: str | None) -> dict[str, float]:
    return PRICING_TABLE.get(model_name or "", DEFAULT_PRICING)


def _plan_lines(plan: dict[str, Any]) -> int:
    total = plan.get("estimatedTotalLines")
    if isinstance(total, (int, float)) and total > 0:
        return int(total)
    steps = plan.get("steps") or []
    if not isinstance(steps, list):
        return FALLBACK_LINES_PER_STEP
    if not steps:
        return 0
    files = sum(
        len(s.get("files") or []) if isinstance(s, dict) else 0 for s in steps
    )
    return files * 80 or len(steps) * FALLBACK_LINES_PER_STEP


def _step_share(step: dict[str, Any], total_files: int) -> float:
    n = len(step.get("files") or [])
    return (n / total_files) if total_files > 0 else 1.0


def _cost_for_tokens(tokens: int, price: dict[str, float]) -> float:
    input_cost = (tokens * INPUT_SHARE / 1000) * price["input_per_1k_usd"]
    output_cost = (tokens * (1 - INPUT_SHARE) / 1000) * price["output_per_1k_usd"]
    return round(input_cost + output_cost, 4)


def estimate_run_cost(plan: dict[str, Any] | None, model_name: str | None) -> dict[str, Any]:
    """Estimate USD cost of executing a persisted work plan (camelCase payload)."""
    empty = {"model": model_name or "gpt-4o", "steps": [], "totalMinUsd": 0.0, "totalMaxUsd": 0.0}
    if not plan or not isinstance(plan, dict):
        return empty

    lines = _plan_lines(plan)
    if lines <= 0:
        return empty

    price = _pricing(model_name)
    tokens = lines * TOKENS_PER_LINE
    mid = _cost_for_tokens(tokens, price)

    steps_out = []
    plan_steps = [s for s in (plan.get("steps") or []) if isinstance(s, dict)]
    total_files = sum(len(s.get("files") or []) for s in plan_steps)
    for idx, step in enumerate(plan_steps):
        share = _step_share(step, total_files)
        step_mid = round(mid * share, 4)
        steps_out.append(
            {
                "id": str(step.get("id") or f"step-{idx + 1}"),
                "minUsd": round(step_mid * MIN_FACTOR, 4),
                "maxUsd": round(step_mid * MAX_FACTOR, 4),
            }
        )

    return {
        "model": model_name or "gpt-4o",
        "steps": steps_out,
        "totalMinUsd": round(mid * MIN_FACTOR, 2),
        "totalMaxUsd": round(mid * MAX_FACTOR, 2),
    }
