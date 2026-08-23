"""Sandbox provisioning/teardown activities for agent runs (Tasks 82-83, 86)."""

import json
import logging

from temporalio import activity

from app.core.config import settings
from app.core.database import get_db_pool
from app.services.sandbox.base import (
    SandboxHandle,
    SandboxSpec,
    get_sandbox_provider,
)

logger = logging.getLogger(__name__)


@activity.defn(name="provision_sandbox_activity")
async def provision_sandbox_activity(run_id: str, repo_id: str, user_id: str) -> dict:
    """Provision an execution sandbox and persist its identity onto the run."""
    provider = get_sandbox_provider()
    spec = SandboxSpec(run_id=run_id, user_id=user_id, image=settings.SANDBOX_IMAGE)
    handle = await provider.provision(spec)

    pool = await get_db_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            "UPDATE runs SET sandbox_id = $1 WHERE id = $2",
            handle.name,
            run_id,
        )
        event_id = await conn.fetchval(
            """
            INSERT INTO agent_event_logs (run_id, event_type, summary_text, actor_id, cost_delta)
            VALUES ($1, 'sandbox_provisioned', $2, $3, 0.0)
            RETURNING id
            """,
            run_id,
            f"Sandbox provisioned via {provider.name}: {handle.name}",
            user_id,
        )

    return {
        "sandbox_id": handle.name,
        "provider": handle.provider,
        "event_id": str(event_id) if event_id else None,
    }


@activity.defn(name="teardown_sandbox_activity")
async def teardown_sandbox_activity(run_id: str) -> dict:
    """Tear down the run's sandbox if one exists; idempotent."""
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow("SELECT sandbox_id FROM runs WHERE id = $1", run_id)
        sandbox_id = row["sandbox_id"] if row else None
        if not sandbox_id:
            logger.info("No sandbox to tear down for run %s", run_id)
            return {"torn_down": False, "reason": "no sandbox_id on run"}

        # The docker provider is the only implementation that names containers
        # deterministically; e2b handles are re-resolvable by id the same way.
        handle = SandboxHandle(
            provider="docker",
            name=sandbox_id,
            run_id=run_id,
            user_id="",
            labels={},
        )
        from app.services.sandbox.docker_provider import DockerSandboxProvider

        provider = DockerSandboxProvider()
        await provider.teardown(handle)

        await conn.execute("UPDATE runs SET sandbox_id = NULL WHERE id = $1", run_id)
        await conn.execute(
            """
            INSERT INTO agent_event_logs (run_id, event_type, summary_text, cost_delta)
            VALUES ($1, 'sandbox_teardown', $2, 0.0)
            """,
            run_id,
            json.dumps({"sandbox_id": sandbox_id})[:500],
        )

    return {"torn_down": True, "sandbox_id": sandbox_id}
