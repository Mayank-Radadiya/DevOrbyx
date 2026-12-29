"""Sandbox provisioning/teardown activities for agent runs (Tasks 82-83, 86)."""

import asyncio
import base64
import json
import logging
import os
import shutil

from temporalio import activity

from app.core.config import settings
from app.core.database import get_db_pool
from app.core.events import emit_event
from app.ingestion.embedder import normalize_uuid
from app.services.sandbox.base import (
    SandboxRefusal,
    SandboxSpec,
    get_sandbox_provider,
    provision_sandbox,
    teardown_sandbox,
)

logger = logging.getLogger(__name__)


def workspace_dir_for(run_id: str) -> str:
    """Deterministic host path for the run's cloned repo (teardown removes it)."""
    import tempfile

    return os.path.join(tempfile.gettempdir(), f"devorbyx-run-{run_id}")


async def _clone_repo(repo_id: str, run_id: str, workspace: str) -> str:
    """Stage a fresh checkout of the requested branch for upload to the remote sandbox."""

    from app.services.github_auth import get_installation_access_token

    pool = await get_db_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT r.full_name, r.default_branch,
                   orgs.github_installation_id
            FROM repos r JOIN orgs ON orgs.id = r.org_id
            WHERE r.id = $1::uuid AND r.is_active
            """,
            normalize_uuid(repo_id),
        )
        run_row = await conn.fetchrow(
            "SELECT branch_name FROM runs WHERE id = $1::uuid",
            normalize_uuid(run_id),
        )
    if not row or not row["github_installation_id"]:
        raise RuntimeError(f"Repo {repo_id} not found or has no GitHub installation")

    token = await get_installation_access_token(str(row["github_installation_id"]))
    default_branch = row["default_branch"] or "main"
    # Task 99/89/94/162: canonical branch name persisted on the run so rollback,
    # cancellation, and re-hydration use the same branch name.
    existing_branch = run_row["branch_name"] if run_row and "branch_name" in run_row else None
    branch = existing_branch or f"devorbit/run-{run_id[:8]}"

    shutil.rmtree(workspace, ignore_errors=True)
    os.makedirs(workspace, exist_ok=True)

    clone_url = f"https://github.com/{row['full_name']}.git"
    # Authenticate via ephemeral git config. The uploaded .git/config only has a public URL.
    auth = base64.b64encode(f"x-access-token:{token}".encode()).decode()
    git_env = {
        **os.environ,
        "GIT_CONFIG_GLOBAL": os.devnull,
        "GIT_CONFIG_SYSTEM": os.devnull,
        "GIT_TERMINAL_PROMPT": "0",
        "GIT_CONFIG_COUNT": "2",
        "GIT_CONFIG_KEY_0": "http.https://github.com/.extraheader",
        "GIT_CONFIG_VALUE_0": f"Authorization: Basic {auth}",
        "GIT_CONFIG_KEY_1": "core.hooksPath",
        "GIT_CONFIG_VALUE_1": os.devnull,
    }

    async def _git(*args: str, cwd: str | None = None) -> str:
        proc = await asyncio.create_subprocess_exec(
            "git",
            *args,
            cwd=cwd,
            env=git_env,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, _ = await proc.communicate()
        if proc.returncode != 0:
            raise RuntimeError(f"git {args[0]} failed")
        return stdout.decode()

    # Task 162: Check if the branch already exists on the remote repository
    remote_branch_exists = False
    try:
        proc = await asyncio.create_subprocess_exec(
            "git",
            "ls-remote",
            "--heads",
            clone_url,
            branch,
            env=git_env,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, _ = await proc.communicate()
        if proc.returncode == 0 and branch in stdout.decode():
            remote_branch_exists = True
    except OSError:
        logger.warning("Failed to check remote branch for run %s", run_id)

    if remote_branch_exists:
        # Re-hydration: clone default branch, fetch and checkout existing branch
        await _git(
            "clone", "--depth", "50", "--branch", default_branch, clone_url, ".", cwd=workspace
        )
        await _git("fetch", "origin", f"{branch}:{branch}", cwd=workspace)
        await _git("checkout", branch, cwd=workspace)
        # Stale branch conflicts: if human merged changes to default_branch while paused,
        # attempt rebase and gracefully catch any merge conflict.
        proc = await asyncio.create_subprocess_exec(
            "git",
            "rebase",
            f"origin/{default_branch}",
            cwd=workspace,
            env=git_env,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        await proc.communicate()
        if proc.returncode != 0:
            logger.warning(
                "Git rebase conflict during branch rehydration for run %s on %s",
                run_id,
                branch,
            )
            await _git("rebase", "--abort", cwd=workspace)
    else:
        # Initial provisioning: clone default branch and create new working branch
        await _git(
            "clone", "--depth", "1", "--branch", default_branch, clone_url, ".", cwd=workspace
        )
        await _git("checkout", "-b", branch, cwd=workspace)
    return branch


@activity.defn(name="provision_sandbox_activity")
async def provision_sandbox_activity(run_id: str, repo_id: str, user_id: str | None) -> dict:
    """Provision an execution sandbox and persist its identity onto the run.

    Task 83: the sandbox starts with the repo cloned on a new working branch.
    """

    provider = get_sandbox_provider()
    workspace = workspace_dir_for(run_id)
    spec = SandboxSpec(run_id=run_id, user_id=user_id or "", image=settings.SANDBOX_IMAGE)
    handle = await provision_sandbox(provider, spec)
    try:
        try:
            branch = await _clone_repo(repo_id, run_id, workspace)
        except Exception:
            raise SandboxRefusal("workspace_setup_failed") from None
        await provider.prepare_workspace(handle, workspace)
        pool = await get_db_pool()
        async with pool.acquire() as conn:
            async with conn.transaction():
                await conn.execute(
                    "UPDATE runs SET sandbox_id = $1, branch_name = $2 WHERE id = $3::uuid",
                    handle.name,
                    branch,
                    normalize_uuid(run_id),
                )
                event_payload = await emit_event(
                    conn,
                    event_type="sandbox_provisioned",
                    summary_text=f"Sandbox provisioned via {provider.name}: {handle.name}",
                    actor_id=user_id,
                    run_id=run_id,
                )
    except BaseException:
        # A workflow can only tear down resources whose identity it has received.
        try:
            await provider.teardown(handle)
        except Exception:
            logger.warning("Failed to remove sandbox after setup error for run %s", run_id)
        shutil.rmtree(workspace, ignore_errors=True)
        raise

    return {
        "sandbox_id": handle.name,
        "provider": handle.provider,
        "branch_name": branch,
        "event_id": event_payload.get("id"),
    }


@activity.defn(name="teardown_sandbox_activity")
async def teardown_sandbox_activity(run_id: str) -> dict:
    """Tear down the run's sandbox if one exists; idempotent."""
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow("SELECT sandbox_id FROM runs WHERE id = $1", run_id)
        sandbox_id = row["sandbox_id"] if row else None
        # The host checkout is only staging data. Legacy worktrees may have been
        # modified by agents, so cleanup must never run git inside them.
        shutil.rmtree(workspace_dir_for(run_id), ignore_errors=True)
        if not sandbox_id:
            return {"torn_down": False, "reason": "no sandbox_id on run"}

        await teardown_sandbox(sandbox_id, run_id)
        result = await conn.execute(
            "UPDATE runs SET sandbox_id = NULL WHERE id = $1 AND sandbox_id = $2",
            run_id,
            sandbox_id,
        )
        if result == "UPDATE 1":
            await emit_event(
                conn,
                event_type="sandbox_teardown",
                summary_text=json.dumps({"sandbox_id": sandbox_id})[:500],
                run_id=run_id,
            )

    return {"torn_down": True, "sandbox_id": sandbox_id}


@activity.defn(name="cleanup_run_branch_activity")
async def cleanup_run_branch_activity(run_id: str) -> dict:
    """Tasks 89/94: delete the run's remote branch and close its PR if one
    exists, via the web app's GitHub installation (Octokit). Idempotent and
    best-effort — rollback/cancel must succeed even when GitHub is unreachable.
    """
    import httpx

    pool = await get_db_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT r.branch_name, r.pr_number, repos.id AS repo_id
            FROM runs r JOIN repos ON repos.id = r.repo_id
            WHERE r.id = $1::uuid
            """,
            normalize_uuid(run_id),
        )
    if not row or not row["branch_name"]:
        return {"cleaned": False, "reason": "no branch_name on run"}

    web_base_url = (
        getattr(settings, "NEXT_PUBLIC_APP_URL", None)
        or getattr(settings, "WEB_APP_URL", None)
        or (
            "https://app.devorbit.io"
            if getattr(settings, "ENVIRONMENT", "") == "production"
            else "http://localhost:3000"
        )
    ).rstrip("/")
    try:
        internal_secret = settings.require_internal_api_secret()
        async with httpx.AsyncClient(timeout=30.0) as client:
            res = await client.post(
                f"{web_base_url}/api/internal/repos/{row['repo_id']}/cleanup-run",
                headers={
                    "X-Internal-Secret": internal_secret,
                    "Content-Type": "application/json",
                },
                json={
                    "branchName": row["branch_name"],
                    "prNumber": row["pr_number"],
                },
            )
            res.raise_for_status()
    except Exception as exc:  # noqa: BLE001 - cleanup is best-effort by design
        logger.warning("branch cleanup failed for run %s: %s", run_id, exc)
        return {"cleaned": False, "reason": str(exc)[:300]}

    logger.info("Branch %s cleaned up for run %s", row["branch_name"], run_id)
    return {"cleaned": True, "branch": row["branch_name"]}
