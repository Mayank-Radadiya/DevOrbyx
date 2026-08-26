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


def co_authored_trailer(name: str, email: str) -> str:
    """Build the Co-authored-by trailer for an approver (Task 85)."""
    safe_name = name.replace("\r", " ").replace("\n", " ").strip()
    return f"Co-authored-by: {safe_name} <{email}>"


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


async def git_commit(
    provider: SandboxProvider,
    handle: SandboxHandle,
    message: str,
    co_author_trailer: str | None = None,
) -> str:
    """Stage everything and commit; appends the approver Co-authored-by
    trailer when provided (Task 85). No approver → no trailer.

    Returns the resulting commit SHA.
    """
    msg = shlex.quote(message)
    cmd = f"git add -A && git commit -m {msg}"
    if co_author_trailer:
        cmd += f" -m {shlex.quote(co_author_trailer)}"
    res = await provider.exec(handle, f"{cmd} && git rev-parse HEAD", timeout_s=60)
    if res.exit_code != 0:
        raise RuntimeError(f"git_commit failed: {res.stderr[:300]}")
    return res.stdout.strip().splitlines()[-1]
