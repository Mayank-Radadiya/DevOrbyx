"""Unit tests for the agent execution loop (Task 84/85)."""

import json

import pytest

from app.services.agent_loop import run_agent_loop
from app.services.sandbox.base import ExecResult, SandboxHandle


class FakeProvider:
    """Records exec commands; echoes canned outputs."""

    name = "fake"

    def __init__(self):
        self.commands: list[str] = []

    async def exec(self, handle, command, timeout_s=120):
        self.commands.append(command)
        return ExecResult(exit_code=0, stdout="ok\n")


@pytest.fixture()
def handle():
    return SandboxHandle(
        provider="fake",
        name="devorbyx-run-test",
        run_id="test-run",
        user_id="u1",
        labels={},
    )


def _llm_script(actions: list[str]):
    calls = {"i": 0}

    async def llm(messages):  # noqa: ARG001
        idx = min(calls["i"], len(actions) - 1)
        calls["i"] += 1
        return actions[idx]

    return llm


PLAN = {"summary": "Add a feature", "steps": [{"description": "Edit config"}]}

# Task 193: shared fixtures (kept module-level so assertions stay under 100 cols).
SPECIFIC_SCHEMA_QUESTION = "Is `retry_limit` in `config.yaml` seconds or attempts?"
VAGUE_QUESTION = "What should I do next?"
OAUTH_QUESTION = "Should `auth.ts` use OAuth?"
_VAGUE = {"question": VAGUE_QUESTION}


@pytest.mark.asyncio
async def test_loop_dispatches_tools_then_done(handle):
    provider = FakeProvider()
    seen_steps: list[tuple] = []

    async def on_step(step_idx, action, observation, context=None):
        seen_steps.append((step_idx, action.get("tool"), observation))

    result = await run_agent_loop(
        provider,
        handle,
        PLAN,
        max_steps=5,
        llm_fn=_llm_script(
            [
                json.dumps(
                    {
                        "tool": "write_file",
                        "args": {"path": "/workspace/a.txt", "content": "hi"},
                    }
                ),
                json.dumps({"tool": "create_branch", "args": {"branch": "agent/feature"}}),
                json.dumps({"done": True, "summary": "wrote file and branched"}),
            ]
        ),
        on_step=on_step,
    )

    assert result == {"steps": 2, "summary": "wrote file and branched"}
    # on_step fired for both executed tools AND the done step
    assert [s[1] for s in seen_steps] == ["write_file", "create_branch", None]
    # write_file does mkdir -p + printf redirect; create_branch runs git checkout
    assert any("checkout" in c for c in provider.commands)
    assert any("a.txt" in c for c in provider.commands)


@pytest.mark.asyncio
async def test_loop_stops_at_max_steps_with_fallback_summary(handle):
    provider = FakeProvider()

    async def endless(messages):  # noqa: ARG001
        return json.dumps({"tool": "run_command", "args": {"command": "true"}})

    result = await run_agent_loop(provider, handle, PLAN, max_steps=3, llm_fn=endless)

    assert result["steps"] == 3
    assert result["summary"]


@pytest.mark.asyncio
async def test_tool_error_feeds_error_observation(handle):
    class FailingProvider(FakeProvider):
        async def exec(self, handle, command, timeout_s=120):
            self.commands.append(command)
            if "cat" in command:
                return ExecResult(exit_code=1, stdout="", stderr="No such file")
            return ExecResult(exit_code=0, stdout="ok\n")

    observations: list[str] = []

    async def on_step(step_idx, action, observation, context=None):
        observations.append(observation)

    await run_agent_loop(
        FailingProvider(),
        handle,
        PLAN,
        max_steps=4,
        llm_fn=_llm_script(
            [
                json.dumps({"tool": "read_file", "args": {"path": "/workspace/nope.txt"}}),
                json.dumps({"done": True, "summary": "recovered"}),
            ]
        ),
        on_step=on_step,
    )

    assert any(o.startswith("ERROR:") for o in observations)


@pytest.mark.asyncio
async def test_git_commit_returns_sha_observation(handle):
    provider = FakeProvider()

    async def exec_sha(handle_, command, timeout_s=120):  # noqa: ARG002
        provider.commands.append(command)
        if "rev-parse" in command:
            return ExecResult(exit_code=0, stdout="abc123def4567890\n")
        return ExecResult(exit_code=0, stdout="")

    provider.exec = exec_sha  # type: ignore[method-assign]

    result = await run_agent_loop(
        provider,
        handle,
        PLAN,
        max_steps=3,
        llm_fn=_llm_script(
            [
                json.dumps({"tool": "git_commit", "args": {"message": "add feature"}}),
                json.dumps({"done": True, "summary": "committed"}),
            ]
        ),
    )

    assert result["steps"] == 1
    commit_cmd = next(c for c in provider.commands if "commit" in c)
    # No approver resolved → trailer omitted, never a blank attribution.
    assert "Co-authored-by" not in commit_cmd

    trailer = "Co-authored-by: Ada <1+ada@users.noreply.github.com>"
    provider.commands.clear()
    await run_agent_loop(
        provider,
        handle,
        PLAN,
        max_steps=3,
        llm_fn=_llm_script(
            [
                json.dumps({"tool": "git_commit", "args": {"message": "add feature"}}),
                json.dumps({"done": True, "summary": "committed"}),
            ]
        ),
        co_authored_by=trailer,
    )
    commit_cmd = next(c for c in provider.commands if "commit" in c)
    assert trailer in commit_cmd


@pytest.mark.asyncio
async def test_loop_returns_clarifying_pause_on_ask_tool(handle):
    """Task 193 Uncertainty Intercept: ask_clarifying_question breaks the loop,
    extracts the question, and executes nothing further."""
    provider = FakeProvider()
    seen: list[dict] = []

    async def on_step(step_idx, action, observation, context=None):
        seen.append(action)

    result = await run_agent_loop(
        provider,
        handle,
        PLAN,
        max_steps=5,
        llm_fn=_llm_script(
            [
                json.dumps(
                    {
                        "tool": "ask_clarifying_question",
                        "args": {"question": "Does the user schema require a middle name field?"},
                    }
                ),
                json.dumps({"tool": "write_file", "args": {"path": "x", "content": "y"}}),
            ]
        ),
        on_step=on_step,
    )

    assert result["clarifying_question"] == "Does the user schema require a middle name field?"
    assert result["steps"] == 0
    assert provider.commands == [], "paused loop must not touch the sandbox"
    assert seen and seen[-1].get("question") == result["clarifying_question"]


@pytest.mark.asyncio
async def test_loop_accepts_clarifying_question_schema(handle):
    """Task 193: bare {"clarifying_question": ...} JSON is also an ask signal."""
    provider = FakeProvider()
    result = await run_agent_loop(
        provider,
        handle,
        PLAN,
        max_steps=5,
        llm_fn=_llm_script([json.dumps({"clarifying_question": SPECIFIC_SCHEMA_QUESTION})]),
    )
    assert result["clarifying_question"] == SPECIFIC_SCHEMA_QUESTION
    assert provider.commands == []


@pytest.mark.asyncio
async def test_loop_reprompts_vague_question_once(handle):
    """Task 193: a generic plea earns one specificity re-prompt."""
    provider = FakeProvider()
    calls = {"i": 0}

    async def llm(messages):  # noqa: ARG001
        calls["i"] += 1
        ask = {"tool": "ask_clarifying_question", "args": {"question": VAGUE_QUESTION}}
        if calls["i"] == 1:
            return json.dumps(ask)
        return json.dumps({"tool": "ask_clarifying_question", "args": {"question": OAUTH_QUESTION}})

    result = await run_agent_loop(provider, handle, PLAN, max_steps=5, llm_fn=llm)
    assert calls["i"] == 2
    assert result["clarifying_question"] == OAUTH_QUESTION
    assert provider.commands == []


@pytest.mark.asyncio
async def test_loop_pauses_on_persistently_vague_question(handle):
    """Task 193: still vague after the re-prompt → pause as-is, never hang."""
    provider = FakeProvider()
    result = await run_agent_loop(
        provider,
        handle,
        PLAN,
        max_steps=5,
        llm_fn=_llm_script([json.dumps({"tool": "ask_clarifying_question", "args": _VAGUE})]),
    )
    assert result["clarifying_question"] == VAGUE_QUESTION
    assert provider.commands == []


@pytest.mark.asyncio
async def test_step_context_carries_fidelity(handle):
    """Task 107: on_step context exposes real prompts, RAG excerpts and raw output."""
    provider = FakeProvider()
    contexts: list[dict] = []

    async def on_step(step_idx, action, observation, context=None):  # noqa: ARG001
        contexts.append(context)

    await run_agent_loop(
        provider,
        handle,
        PLAN,
        max_steps=2,
        llm_fn=_llm_script(
            [
                json.dumps({"tool": "search_codebase", "args": {"query": "config"}}),
                json.dumps({"done": True, "summary": "ok"}),
            ]
        ),
        on_step=on_step,
    )

    assert contexts[0]["system_prompt"].startswith("You are DevOrbyx")
    assert "Plan summary" in contexts[0]["user_prompt"]
    assert contexts[0]["rag_chunks"][0]["query"] == "config"
    assert json.loads(contexts[0]["raw_response"])["tool"] == "search_codebase"
