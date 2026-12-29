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

from app.activities.byok_activities import resolve_execution_byok
from app.core.config import settings
from app.core.litellm import byok_request_fields
from app.services import tools
from app.services.sandbox.base import SandboxHandle, SandboxProvider, SandboxRefusal

logger = logging.getLogger(__name__)

MAX_STEPS = 8


class AgentBudgetExceededError(RuntimeError):
    """LLM spend was rejected by the LiteLLM budget pre-hook (Epic 6)."""


class SandboxCommandTimeoutError(RuntimeError):
    """A sandbox command exceeded its per-command timeout (Task 93)."""


class ByokProviderError(RuntimeError):
    """Tenant BYOK key rejected by the provider (401/quota). Never carries key material."""


# Task 193: hard cap on clarification rounds per run (enforced by the
# workflow; the loop re-prompts a vague question at most once per round).
MAX_CLARIFYING_QUESTIONS = 3


# Task 163 Path B: direct provider endpoints for BYOK bypass (no LiteLLM proxy).
OPENAI_API_BASE = "https://api.openai.com/v1"
ANTHROPIC_API_BASE = "https://api.anthropic.com/v1"
ANTHROPIC_VERSION = "2023-06-01"


def _bare_model(model_name: str) -> str:
    """Strip LiteLLM provider prefixes for direct provider calls."""
    for prefix in ("openai/", "anthropic/"):
        if model_name.startswith(prefix):
            return model_name[len(prefix) :]
    return model_name


def _is_byok_auth_failure(status_code: int, body: str) -> bool:
    lowered = body.lower()
    if status_code in (401, 403):
        return True
    if status_code == 429 and any(
        s in lowered for s in ("insufficient", "quota", "billing", "credit")
    ):
        return True
    return False


async def _direct_provider_call(
    messages: list[dict[str, str]],
    *,
    provider: str,
    model_name: str,
    api_key: str,
) -> str:
    """Single direct provider chat call (Task 163 Path B).
    Raises ByokProviderError on key failure.
    """
    bare = _bare_model(model_name)
    async with httpx.AsyncClient(timeout=60) as client:
        if provider == "anthropic":
            system_parts = [m["content"] for m in messages if m.get("role") == "system"]
            convo = [m for m in messages if m.get("role") != "system"]
            payload: dict[str, Any] = {
                "model": bare,
                "max_tokens": 2048,
                "temperature": AGENT_LLM_TEMPERATURE,
                "messages": convo,
            }
            if system_parts:
                payload["system"] = "\n".join(system_parts)
            res = await client.post(
                f"{ANTHROPIC_API_BASE}/messages",
                headers={"x-api-key": api_key, "anthropic-version": ANTHROPIC_VERSION},
                json=payload,
            )
            if _is_byok_auth_failure(res.status_code, res.text):
                raise ByokProviderError(
                    f"BYOK Provider Error ({provider} {res.status_code}): {res.text[:200]}"
                )
            res.raise_for_status()
            blocks = res.json().get("content") or []
            return "".join(b.get("text", "") for b in blocks if b.get("type") == "text")
        res = await client.post(
            f"{OPENAI_API_BASE}/chat/completions",
            headers={"Authorization": f"Bearer {api_key}"},
            json={
                "model": bare,
                "messages": messages,
                "temperature": AGENT_LLM_TEMPERATURE,
            },
        )
        if _is_byok_auth_failure(res.status_code, res.text):
            raise ByokProviderError(
                f"BYOK Provider Error ({provider} {res.status_code}): {res.text[:200]}"
            )
        res.raise_for_status()
        return res.json()["choices"][0]["message"]["content"]


# ponytail: RUN_AGENT_LLM_STUB is a documented test hook — when set it must be a
# JSON array of scripted agent actions returned in order (used to verify gates
# deterministically when the LLM quota is exhausted).
_STUB_STATE: dict[str, object] = {"sig": None, "i": 0}
_BUDGET_SIM: dict[str, bool] = {"fired": False}

TOOL_NAMES = (
    "read_file",
    "write_file",
    "run_command",
    "search_codebase",
    "create_branch",
    "git_commit",
    "ask_clarifying_question",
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
- ask_clarifying_question {"question": str}  (ONLY when blocked: ambiguous
  instructions, missing dependencies, or conflicting context — cite the exact
  file, variable, or symbol you are confused about, never a bare "what next?")

Respond with ONLY a JSON object, one of:
{"tool": "<name>", "args": {…}}        to execute the next step
{"clarifying_question": "<specific question>"}  to pause and ask for help
{"done": true, "summary": "<what you did>"}

Work through the plan step by step; keep changes minimal and focused."""

# Task 107: single source of truth for the request parameters so snapshots
# record exactly what was sent, not a hand-copied guess.
AGENT_LLM_TEMPERATURE = 0.1


async def _default_llm(
    messages: list[dict[str, str]],
    *,
    model_name: str | None = None,
    metadata: dict[str, Any] | None = None,
) -> str:
    """Chat completion via the LiteLLM proxy (same transport as plan_generator)."""
    if getattr(settings, "RUN_SIMULATE_BUDGET_EXCEEDED", ""):
        # Deterministic trigger for the Stage 8 pause/resume verification.
        # Fires once per worker process so the resumed attempt can proceed.
        if not _BUDGET_SIM["fired"]:
            _BUDGET_SIM["fired"] = True
            raise AgentBudgetExceededError("simulated budget rejection")

    if settings.RUN_AGENT_LLM_STUB:
        if _STUB_STATE["sig"] != settings.RUN_AGENT_LLM_STUB:
            # Reset when the scripted payload changes so consecutive runs replay it.
            _STUB_STATE["sig"] = settings.RUN_AGENT_LLM_STUB
            _STUB_STATE["i"] = 0
        actions = json.loads(settings.RUN_AGENT_LLM_STUB)
        idx = _STUB_STATE["i"]
        _STUB_STATE["i"] = idx + 1
        return json.dumps(actions[min(idx, len(actions) - 1)])

    # Task 163 Path B: tenant BYOK key present → direct provider API call,
    # bypassing the LiteLLM proxy and platform budget metering entirely.
    # Provider mismatch falls through to Path A (platform billing) below.
    byok_provider, byok_key = await resolve_execution_byok(
        (metadata or {}).get("org_id"), model_name or settings.RUN_PLAN_MODEL
    )
    if byok_key and byok_provider in ("openai", "anthropic"):
        logger.info("BYOK direct call provider=%s model=%s", byok_provider, model_name)
        last_byok_exc: Exception | None = None
        for attempt in range(3):
            if attempt:
                await asyncio.sleep(min(30, 10 * attempt))
            try:
                return await _direct_provider_call(
                    messages,
                    provider=byok_provider,
                    model_name=model_name or settings.RUN_PLAN_MODEL,
                    api_key=byok_key,
                )
            except ByokProviderError:
                raise
            except (httpx.HTTPStatusError, httpx.TransportError) as exc:
                last_byok_exc = exc
        raise last_byok_exc  # type: ignore[misc]

    base = settings.LITELLM_PROXY_URL or "http://localhost:4000"
    # ponytail: fixed 3-try backoff; swap to tenacity if retry policy grows
    last_exc: Exception | None = None
    for attempt in range(5):
        if attempt:
            await asyncio.sleep(min(30, 10 * attempt))
        try:
            async with httpx.AsyncClient(timeout=60) as client:
                payload: dict[str, Any] = {
                    "model": model_name or settings.RUN_PLAN_MODEL,
                    "messages": messages,
                    "temperature": AGENT_LLM_TEMPERATURE,
                }
                if metadata:
                    # LiteLLM hooks (cost/budget) key off metadata.run_id.
                    payload["metadata"] = metadata
                auth_token, byok_body, key_source = await byok_request_fields(
                    (metadata or {}).get("org_id"), payload["model"]
                )
                logger.info("LiteLLM call key_source=%s model=%s", key_source, payload["model"])
                payload.update(byok_body)
                headers = {"Authorization": f"Bearer {auth_token}"} if auth_token else {}
                res = await client.post(
                    f"{base}/chat/completions",
                    headers=headers,
                    json=payload,
                )
            if res.status_code != 200 and "budget" in res.text.lower():
                # The Epic 6 LiteLLM pre-hook rejected the spend.
                raise AgentBudgetExceededError(res.text[:300])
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


_GENERIC_PLEA_RE = (
    r"^\s*(what (should|do) (i|we) do( next)?"
    r"|how (do|should) (i|we) proceed"
    r"|i['\u2019]m (stuck|blocked|confused|lost|not sure)"
    r"|i (need|dont|don't) know"
    r"|help( me)?"
    r"|what('s| is) next"
    r"|what now)\s*[?.!]*\s*$"
)


def _extract_clarifying_question(action: dict[str, Any]) -> str | None:
    """Return the agent's question when it signals uncertainty, else None."""
    if action.get("tool") == "ask_clarifying_question":
        args = action.get("args") or {}
        q = args.get("question")
        return str(q).strip() if q else ""
    if action.get("clarifying_question"):
        return str(action["clarifying_question"]).strip()
    return None


def _is_vague_question(question: str) -> bool:
    """Only content-free pleas ('what next?') are vague — anything naming the
    actual confusion (e.g. 'Does the user schema require a middle name field?')
    is specific enough to surface to a human."""
    import re

    if len(question) < 20:
        return True
    return re.match(_GENERIC_PLEA_RE, question, re.IGNORECASE) is not None


_VAGUE_REPROMPT = (
    "That question is too vague to answer. Re-ask it citing the exact file path,"
    " variable, or symbol you are confused about (e.g. `src/auth.ts`, `middleName`)."
    " Reply with the JSON format."
)


async def _execute_tool(
    provider: SandboxProvider,
    handle: SandboxHandle,
    name: str,
    args: dict[str, Any],
    co_author_trailer: str | None = None,
    rag_search_fn: Callable[[str], Awaitable[list[dict[str, Any]]]] | None = None,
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
        if res.timed_out:
            # Task 93: a hung command is fatal — the workflow tears the sandbox down.
            raise SandboxCommandTimeoutError(
                f"Command exceeded {args.get('timeout_s', 120)}s: {args['command'][:100]}"
            )
        return f"exit={res.exit_code}\n{res.stdout[:1500]}{res.stderr[:500]}"
    if name == "search_codebase":
        # Task 85: semantic Project-Brain retrieval (Task 59) first; fall back
        # to literal grep inside the sandbox when RAG has no hits / is down.
        if rag_search_fn is not None:
            try:
                hits = await rag_search_fn(str(args.get("query", "")))
            except Exception as exc:  # noqa: BLE001 - RAG is best-effort
                logger.warning("RAG search failed; falling back to grep: %s", exc)
            else:
                if hits:
                    lines = [
                        f"{h.get('file_path', '?')} (sim={float(h.get('similarity', 0)):.2f}): "
                        f"{str(h.get('chunk_text', ''))[:400]}"
                        for h in hits[:8]
                    ]
                    return "semantic matches:\n" + "\n---\n".join(lines)
        return (await tools.search_codebase(provider, handle, args["query"]))[:2000]
    if name == "create_branch":
        await tools.create_branch(provider, handle, args["branch"])
        return f"branch {args['branch']} created"
    if name == "git_commit":
        sha = await tools.git_commit(provider, handle, args["message"], co_author_trailer)
        return f"committed {sha}"
    raise ValueError(f"unknown tool: {name}")


async def run_agent_loop(
    provider: SandboxProvider,
    handle: SandboxHandle,
    plan_payload: dict[str, Any],
    *,
    max_steps: int = MAX_STEPS,
    completed_steps: int = 0,
    model_name: str | None = None,
    llm_metadata: dict[str, Any] | None = None,
    llm_fn: Callable[[list[dict[str, str]]], Awaitable[str]] | None = None,
    on_step: Callable[[int, dict[str, Any], str, dict[str, Any]], Awaitable[None]] | None = None,
    co_authored_by: str | None = None,
    rag_search_fn: Callable[[str], Awaitable[list[dict[str, Any]]]] | None = None,
    clarification_answer: str | None = None,
) -> dict[str, Any]:
    """Drive tool-selection rounds until the model signals done or cap hits.

    Returns {"steps": n, "summary": str} — plus "clarifying_question": str when
    the model asked for help (Task 193: pause, don't execute further).
    `on_step(step_idx, action, observation,
    context)` fires after every executed action (used for events/snapshots/publish);
    context carries system_prompt/user_prompt/messages/rag_chunks/raw_response/model.
    `completed_steps` supports budget-pause resume (Task 92): the loop continues
    from that count instead of restarting its allowance.
    """
    if llm_fn is not None:
        llm = llm_fn
    else:
        resolved = model_name

        async def llm(msgs: list[dict[str, str]]) -> str:
            return await _default_llm(msgs, model_name=resolved, metadata=llm_metadata)

    # Task 107: resolve once so snapshots record the model actually called.
    effective_model = model_name or getattr(settings, "RUN_PLAN_MODEL", None) or ""
    snapshot_params = {"model": effective_model, "temperature": AGENT_LLM_TEMPERATURE}

    steps_text = "\n".join(f"- {s.get('description', '')}" for s in plan_payload.get("steps", []))
    user_prompt = f"Plan summary: {plan_payload.get('summary', '')}\nSteps:\n{steps_text}"
    messages: list[dict[str, str]] = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": user_prompt},
    ]
    if clarification_answer:
        # Task 194: append human answer to context history as new user message
        messages.append(
            {"role": "user", "content": f"Clarification provided: {clarification_answer}"}
        )

    # Snapshot fidelity (Task 107): per-step context threaded to on_step so
    # snapshots store the real prompts/conversation/RAG excerpts, not placeholders.
    rag_chunks: list[dict[str, str]] = []

    def snapshot_context(raw: str) -> dict[str, Any]:
        return {
            "system_prompt": SYSTEM_PROMPT,
            "user_prompt": user_prompt,
            "messages": list(messages),
            "rag_chunks": rag_chunks,
            "raw_response": raw,
            "model": effective_model,
            "model_parameters": dict(snapshot_params),
        }

    executed = completed_steps
    final_summary = ""
    vague_reprompts = 0
    for idx in range(completed_steps, max_steps):
        raw = await llm(messages)
        try:
            action = _parse_action(raw)
        except ValueError as exc:
            logger.warning("agent loop step %d unparseable: %s", idx, exc)
            messages.append({"role": "assistant", "content": raw[:1000]})
            messages.append(
                {"role": "user", "content": "Invalid response. Reply with the JSON format."}
            )
            # Task 107: every LLM call leaves a forensic snapshot, even failed parses.
            if on_step is not None:
                await on_step(
                    idx,
                    {"parse_error": True, "error": str(exc)[:200]},
                    "",
                    snapshot_context(raw),
                )
            continue

        # Task 193: uncertainty signal — pause and surface the question
        # instead of executing further. A vague question earns one re-prompt
        # forcing a specific reference, then pauses as-is.
        question = _extract_clarifying_question(action)
        if question is not None:
            if _is_vague_question(question) and vague_reprompts < 1:
                vague_reprompts += 1
                messages.append({"role": "assistant", "content": raw[:1000]})
                messages.append({"role": "user", "content": _VAGUE_REPROMPT})
                if on_step is not None:
                    await on_step(
                        idx,
                        {"clarifying_question": True, "question": question, "vague": True},
                        "",
                        snapshot_context(raw),
                    )
                continue
            if on_step is not None:
                await on_step(
                    idx,
                    {"clarifying_question": True, "question": question},
                    "",
                    snapshot_context(raw),
                )
            return {
                "steps": executed,
                "summary": f"Paused awaiting clarification: {question[:200]}",
                "clarifying_question": question,
            }

        if action.get("done"):
            final_summary = str(action.get("summary", ""))
            if on_step is not None:
                await on_step(
                    idx, {"done": True, "summary": final_summary}, "", snapshot_context(raw)
                )
            break

        tool_name = str(action.get("tool", ""))
        tool_args = action.get("args") or {}
        messages.append({"role": "assistant", "content": json.dumps(action)})
        try:
            observation = await _execute_tool(
                provider,
                handle,
                tool_name,
                tool_args,
                co_author_trailer=co_authored_by,
                rag_search_fn=rag_search_fn,
            )
        except (SandboxCommandTimeoutError, SandboxRefusal):
            raise  # Task 93: a timed-out command kills the run, not just the step.
        except Exception as exc:  # noqa: BLE001 — feed failure back to the model
            observation = f"ERROR: {exc}"
        if tool_name == "search_codebase":
            rag_chunks.append(
                {"query": str(tool_args.get("query", "")), "excerpt": observation[:2000]}
            )
        executed += 1
        if on_step is not None:
            await on_step(idx, action, observation[:500], snapshot_context(raw))
        messages.append({"role": "user", "content": f"Observation:\n{observation}"})
    else:
        final_summary = f"Stopped at max_steps ({max_steps})"

    return {"steps": executed, "summary": final_summary}
