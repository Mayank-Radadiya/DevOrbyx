"""Agent execution loop (Task 84): LLM selects a tool, we execute it inside
the sandbox and observe. Host-side by design — the sandbox has no network
egress, so only tool effects run in the container; all model calls happen here.
"""

from __future__ import annotations

import asyncio
import json
import logging
from collections.abc import Awaitable, Callable
from typing import Any

import httpx

from app.core.config import settings
from app.services import tools
from app.services.sandbox.base import SandboxHandle, SandboxProvider

logger = logging.getLogger(__name__)

MAX_STEPS = 8

# ponytail: RUN_AGENT_LLM_STUB is a documented test hook — when set it must be a
# JSON array of scripted agent actions returned in order (used to verify gates
# deterministically when the LLM quota is exhausted).
_STUB_STATE: dict[str, object] = {"sig": None, "i": 0}

TOOL_NAMES = (
    "read_file",
    "write_file",
    "run_command",
    "search_codebase",
    "create_branch",
    "git_commit",
)

SYSTEM_PROMPT = """You are DevOrbyx, an autonomous coding agent working inside \
an isolated Linux sandbox at /workspace (a git repository).

Available tools:
- read_file {"path": str}
- write_file {"path": str, "content": str}
- run_command {"command": str}
- search_codebase {"query": str}
- create_branch {"branch": str}  (call once before your first commit)
- git_commit {"message": str}

Respond with ONLY a JSON object, one of:
{"tool": "<name>", "args": {…}}        to execute the next step
{"done": true, "summary": "<what you did>"}

Work through the plan step by step; keep changes minimal and focused."""


async def _default_llm(messages: list[dict[str, str]]) -> str:
    """Chat completion via the LiteLLM proxy (same transport as plan_generator)."""
    if settings.RUN_AGENT_LLM_STUB:
        if _STUB_STATE["sig"] != settings.RUN_AGENT_LLM_STUB:
            # Reset when the scripted payload changes so consecutive runs replay it.
            _STUB_STATE["sig"] = settings.RUN_AGENT_LLM_STUB
            _STUB_STATE["i"] = 0
        actions = json.loads(settings.RUN_AGENT_LLM_STUB)
        idx = _STUB_STATE["i"]
        _STUB_STATE["i"] = idx + 1
        return json.dumps(actions[min(idx, len(actions) - 1)])

    base = settings.LITELLM_PROXY_URL or "http://localhost:4000"
    # ponytail: fixed 3-try backoff; swap to tenacity if retry policy grows
    last_exc: Exception | None = None
    for attempt in range(5):
        if attempt:
            await asyncio.sleep(min(30, 10 * attempt))
        try:
            async with httpx.AsyncClient(timeout=60) as client:
                res = await client.post(
                    f"{base}/chat/completions",
                    headers={"Authorization": f"Bearer {settings.LITELLM_MASTER_KEY}"},
                    json={
                        "model": settings.RUN_PLAN_MODEL,
                        "messages": messages,
                        "temperature": 0.1,
                    },
                )
                res.raise_for_status()
                return res.json()["choices"][0]["message"]["content"]
        except (httpx.HTTPStatusError, httpx.TransportError) as exc:
            last_exc = exc
    raise last_exc  # type: ignore[misc]


def _parse_action(raw: str) -> dict[str, Any]:
    text = raw.strip()
    if text.startswith("```"):
        text = text.strip("`")
        if text.startswith("json"):
            text = text[4:]
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end == -1:
        raise ValueError(f"no JSON object in model output: {raw[:200]}")
    return json.loads(text[start : end + 1])


async def _execute_tool(
    provider: SandboxProvider, handle: SandboxHandle, name: str, args: dict[str, Any]
) -> str:
    if name == "read_file":
        out = await tools.read_file(provider, handle, args["path"])
        return out[:2000]
    if name == "write_file":
        await tools.write_file(provider, handle, args["path"], args["content"])
        return f"wrote {args['path']}"
    if name == "run_command":
        res = await tools.run_command(
            provider, handle, args["command"], timeout_s=int(args.get("timeout_s", 120))
        )
        return f"exit={res.exit_code}\n{res.stdout[:1500]}{res.stderr[:500]}"
    if name == "search_codebase":
        return (await tools.search_codebase(provider, handle, args["query"]))[:2000]
    if name == "create_branch":
        await tools.create_branch(provider, handle, args["branch"])
        return f"branch {args['branch']} created"
    if name == "git_commit":
        sha = await tools.git_commit(provider, handle, args["message"])
        return f"committed {sha}"
    raise ValueError(f"unknown tool: {name}")


async def run_agent_loop(
    provider: SandboxProvider,
    handle: SandboxHandle,
    plan_payload: dict[str, Any],
    *,
    max_steps: int = MAX_STEPS,
    llm_fn: Callable[[list[dict[str, str]]], Awaitable[str]] | None = None,
    on_step: Callable[[int, dict[str, Any], str], Awaitable[None]] | None = None,
) -> dict[str, Any]:
    """Drive tool-selection rounds until the model signals done or cap hits.

    Returns {"steps": n, "summary": str}. `on_step(step_idx, action, observation)`
    fires after every executed action (used for events/snapshots/publish).
    """
    llm = llm_fn or _default_llm
    steps_text = "\n".join(f"- {s.get('description', '')}" for s in plan_payload.get("steps", []))
    messages: list[dict[str, str]] = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {
            "role": "user",
            "content": f"Plan summary: {plan_payload.get('summary', '')}\nSteps:\n{steps_text}",
        },
    ]

    executed = 0
    final_summary = ""
    for idx in range(max_steps):
        raw = await llm(messages)
        try:
            action = _parse_action(raw)
        except ValueError as exc:
            logger.warning("agent loop step %d unparseable: %s", idx, exc)
            messages.append({"role": "assistant", "content": raw[:1000]})
            messages.append(
                {"role": "user", "content": "Invalid response. Reply with the JSON format."}
            )
            continue

        if action.get("done"):
            final_summary = str(action.get("summary", ""))
            if on_step is not None:
                await on_step(idx, {"done": True, "summary": final_summary}, "")
            break

        tool_name = str(action.get("tool", ""))
        tool_args = action.get("args") or {}
        messages.append({"role": "assistant", "content": json.dumps(action)})
        try:
            observation = await _execute_tool(provider, handle, tool_name, tool_args)
        except Exception as exc:  # noqa: BLE001 — feed failure back to the model
            observation = f"ERROR: {exc}"
        executed += 1
        if on_step is not None:
            await on_step(idx, action, observation[:500])
        messages.append({"role": "user", "content": f"Observation:\n{observation}"})
    else:
        final_summary = f"Stopped at max_steps ({max_steps})"

    return {"steps": executed, "summary": final_summary}
