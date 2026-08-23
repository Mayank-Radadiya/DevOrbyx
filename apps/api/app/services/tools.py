"""Agent tool functions operating inside a sandbox via exec (Task 85).

All tools are plain functions taking (provider, handle, ...) so the agent loop
can drive them without Temporal context. Git operations assume the sandbox
image ships git (SANDBOX_IMAGE defaults to python:3.12, not slim).
"""

from __future__ import annotations

import shlex

from app.services.sandbox.base import (
    ExecResult,
    SandboxHandle,
    SandboxProvider,
)

# Task 85 / Task 99: every agent-authored commit carries this trailer.
CO_AUTHORED_TRAILER = "Co-authored-by: DevOrbyx Agent <noreply@devorbyx.dev>"


async def read_file(provider: SandboxProvider, handle: SandboxHandle, path: str) -> str:
    res = await provider.exec(handle, f"cat {shlex.quote(path)}", timeout_s=30)
    if res.exit_code != 0:
        raise RuntimeError(f"read_file failed ({path}): {res.stderr[:300]}")
    return res.stdout


async def write_file(
    provider: SandboxProvider, handle: SandboxHandle, path: str, content: str
) -> None:
    quoted = shlex.quote(content)
    target = shlex.quote(path)
    res = await provider.exec(
        handle,
        f"mkdir -p \"$(dirname {target})\" && printf '%s' {quoted} > {target}",
        timeout_s=60,
    )
    if res.exit_code != 0:
        raise RuntimeError(f"write_file failed ({path}): {res.stderr[:300]}")


async def run_command(
    provider: SandboxProvider, handle: SandboxHandle, command: str, timeout_s: int = 120
) -> ExecResult:
    return await provider.exec(handle, command, timeout_s=timeout_s)


async def search_codebase(provider: SandboxProvider, handle: SandboxHandle, query: str) -> str:
    """Recursive literal-text search under /workspace, capped output."""
    res = await provider.exec(
        handle,
        f"grep -rn -I -m 5 --exclude-dir=.git {shlex.quote(query)} /workspace "
        "2>/dev/null | head -50",
        timeout_s=60,
    )
    return res.stdout


async def create_branch(provider: SandboxProvider, handle: SandboxHandle, branch: str) -> None:
    safe = shlex.quote(branch)
    res = await provider.exec(handle, f"git checkout -b {safe}", timeout_s=30)
    if res.exit_code != 0:
        raise RuntimeError(f"create_branch failed ({branch}): {res.stderr[:300]}")


async def git_commit(provider: SandboxProvider, handle: SandboxHandle, message: str) -> str:
    """Stage everything and commit with the Co-authored-by trailer.

    Returns the resulting commit SHA.
    """
    msg = shlex.quote(message)
    trailer = shlex.quote(CO_AUTHORED_TRAILER)
    res = await provider.exec(
        handle,
        f"git add -A && git commit -m {msg} -m {trailer} && git rev-parse HEAD",
        timeout_s=60,
    )
    if res.exit_code != 0:
        raise RuntimeError(f"git_commit failed: {res.stderr[:300]}")
    return res.stdout.strip().splitlines()[-1]
