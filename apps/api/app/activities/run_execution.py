"""Sandbox provisioning/teardown activities for agent runs (Tasks 82-83, 86)."""

import json
import logging
import os

from temporalio import activity

from app.core.config import settings
from app.core.database import get_db_pool
from app.core.events import emit_event
from app.ingestion.embedder import normalize_uuid
from app.services.sandbox.base import (
    SandboxHandle,
    SandboxSpec,
    get_sandbox_provider,
)

logger = logging.getLogger(__name__)


def workspace_dir_for(run_id: str) -> str:
    """Deterministic host path for the run's cloned repo (teardown removes it)."""
    import tempfile

    return os.path.join(tempfile.gettempdir(), f"devorbyx-run-{run_id}")


async def _clone_repo(repo_id: str, run_id: str, workspace: str) -> str:
    """Clone the repo host-side into `workspace` and create or restore the run's working
    branch. Returns the branch name. The sandbox itself has no network; cloning happens here.
    Task 162: preserves existing branches & unmerged commits upon waking from pause.
    Handles stale branch conflicts gracefully if main moved forward.
    """
    import asyncio as _asyncio
    import shutil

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

    async def _git(*args: str, cwd: str | None = None) -> str:
        proc = await _asyncio.create_subprocess_exec(
            "git",
            *args,
            cwd=cwd,
            stdout=_asyncio.subprocess.PIPE,
            stderr=_asyncio.subprocess.PIPE,
        )
        stdout, stderr = await proc.communicate()
        if proc.returncode != 0:
            raise RuntimeError(f"git {args[0]} failed: {stderr.decode()[:300]}")
        return stdout.decode()

    # Token only ever lives in the subprocess argv of the host-side clone;
    # never logged, never persisted.
    clone_url = f"https://x-access-token:{token}@github.com/{row['full_name']}.git"

    # Task 162: Check if the branch already exists on the remote repository
    remote_branch_exists = False
    try:
        proc = await _asyncio.create_subprocess_exec(
            "git",
            "ls-remote",
            "--heads",
            clone_url,
            branch,
            stdout=_asyncio.subprocess.PIPE,
            stderr=_asyncio.subprocess.PIPE,
        )
        stdout, _ = await proc.communicate()
        if proc.returncode == 0 and branch in stdout.decode():
            remote_branch_exists = True
    except Exception as exc:
        logger.warning("Failed to check remote branch for run %s: %s", run_id, exc)

    if remote_branch_exists:
        # Re-hydration: clone default branch, fetch and checkout existing branch
        await _git(
            "clone", "--depth", "50", "--branch", default_branch, clone_url, ".", cwd=workspace
        )
        await _git("fetch", "origin", f"{branch}:{branch}", cwd=workspace)
        await _git("checkout", branch, cwd=workspace)
        # Stale branch conflicts: if human merged changes to default_branch while paused,
        # attempt rebase and gracefully catch any merge conflict.
        proc = await _asyncio.create_subprocess_exec(
            "git",
            "rebase",
            f"origin/{default_branch}",
            cwd=workspace,
            stdout=_asyncio.subprocess.PIPE,
            stderr=_asyncio.subprocess.PIPE,
        )
        _, err = await proc.communicate()
        if proc.returncode != 0:
            logger.warning(
                "Git rebase conflict during branch rehydration for run %s on %s; "
                "aborting rebase: %s",
                run_id,
                branch,
                err.decode()[:300],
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
async def provision_sandbox_activity(run_id: str, repo_id: str, user_id: str) -> dict:
    """Provision an execution sandbox and persist its identity onto the run.

    Task 83: the sandbox starts with the repo cloned on a new working branch.
    """

    provider = get_sandbox_provider()
    workspace = workspace_dir_for(run_id)
    spec = SandboxSpec(
        run_id=run_id,
        user_id=user_id,
        image=settings.SANDBOX_IMAGE,
        # e2b ignores this (empty workspace ceiling); docker bind-mounts it.
        workspace_dir=workspace if provider.name == "docker" else None,
    )
    handle = await provider.provision(spec)
    branch = None
    if provider.name == "docker":
        branch = await _clone_repo(repo_id, run_id, workspace)

    pool = await get_db_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            "UPDATE runs SET sandbox_id = $1,"
            " branch_name = COALESCE($2, branch_name)"
            " WHERE id = $3::uuid",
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

    return {
        "sandbox_id": handle.name,
        "provider": handle.provider,
        "branch_name": branch,
        "event_id": event_payload.get("id"),
    }


@activity.defn(name="teardown_sandbox_activity")
async def teardown_sandbox_activity(run_id: str) -> dict:
    """Tear down the run's sandbox if one exists; idempotent."""
    import shutil

    pool = await get_db_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow("SELECT sandbox_id FROM runs WHERE id = $1", run_id)
        sandbox_id = row["sandbox_id"] if row else None
        if not sandbox_id:
            logger.info("No sandbox to tear down for run %s", run_id)
            shutil.rmtree(workspace_dir_for(run_id), ignore_errors=True)
            return {"torn_down": False, "reason": "no sandbox_id on run"}

        # Re-resolve by deterministic name — works for docker containers and
        # e2b sandboxes alike; provider choice follows current config.
        handle = SandboxHandle(
            provider=get_sandbox_provider().name,
            name=sandbox_id,
            run_id=run_id,
            user_id="",
            labels={},
        )
        await get_sandbox_provider().teardown(handle)

        # Task 162: preserve any unpushed commits on the run branch before destroying workspace
        workspace = workspace_dir_for(run_id)
        if os.path.exists(os.path.join(workspace, ".git")):
            try:
                import asyncio as _asyncio

                from app.services.github_auth import get_installation_access_token

                run_info = await conn.fetchrow(
                    """
                    SELECT r.branch_name, repos.full_name, orgs.github_installation_id
                    FROM runs r
                    JOIN repos ON repos.id = r.repo_id
                    JOIN orgs ON orgs.id = repos.org_id
                    WHERE r.id = $1::uuid
                    """,
                    normalize_uuid(run_id),
                )
                if run_info and run_info["branch_name"] and run_info["github_installation_id"]:
                    token = await get_installation_access_token(
                        str(run_info["github_installation_id"])
                    )
                    remote_url = (
                        f"https://x-access-token:{token}@github.com/{run_info['full_name']}.git"
                    )
                    b_name = run_info["branch_name"]
                    push_proc = await _asyncio.create_subprocess_exec(
                        "git",
                        "push",
                        "-u",
                        remote_url,
                        f"{b_name}:{b_name}",
                        cwd=workspace,
                        stdout=_asyncio.subprocess.PIPE,
                        stderr=_asyncio.subprocess.PIPE,
                    )
                    await push_proc.communicate()
            except Exception as push_exc:
                logger.warning(
                    "Branch preservation during teardown failed for run %s: %s", run_id, push_exc
                )

        shutil.rmtree(workspace, ignore_errors=True)

        await conn.execute("UPDATE runs SET sandbox_id = NULL WHERE id = $1", run_id)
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
