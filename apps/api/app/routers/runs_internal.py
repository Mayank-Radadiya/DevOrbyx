import asyncio
import uuid

from fastapi import APIRouter, Depends

from app.core.database import get_db_pool
from app.security.internal_auth import verify_internal_api_secret
from app.services.sandbox.base import SandboxHandle
from app.services.sandbox.docker_provider import DockerSandboxProvider

router = APIRouter(
    prefix="/api/internal/runs",
    tags=["internal-runs"],
    dependencies=[Depends(verify_internal_api_secret)],
)


@router.post("/{run_id}/teardown")
async def teardown_run_sandbox(run_id: str) -> dict:
    """Host-side sandbox removal (Task 94).

    A cancelled Temporal workflow cannot reliably run cleanup activities —
    activities started after a cancel request are themselves cancelled. The
    web cancel route calls this endpoint instead, so container removal is
    deterministic regardless of workflow state.
    """
    pool = await get_db_pool()
    sandbox_id: str | None = None

    # Brief retry: the cancel may land mid-provision before sandbox_id is set.
    for _ in range(10):
        async with pool.acquire() as conn:
            raw = await conn.fetchval(
                "SELECT sandbox_id FROM runs WHERE id = $1::uuid",
                uuid.UUID(run_id),
            )
        if raw:
            sandbox_id = str(raw)
            break
        await asyncio.sleep(0.5)

    if not sandbox_id:
        return {"torn_down": False, "sandbox_id": None}

    torn_down = True
    try:
        await DockerSandboxProvider().teardown(
            SandboxHandle(provider="docker", name=sandbox_id, run_id=run_id, user_id="")
        )
    except Exception:
        torn_down = False  # ponytail: idempotent retry via re-invocation

    async with pool.acquire() as conn:
        await conn.execute(
            "UPDATE runs SET sandbox_id = NULL, updated_at = now() WHERE id = $1::uuid",
            uuid.UUID(run_id),
        )
        await conn.execute(
            "INSERT INTO agent_event_logs (run_id, event_type, summary_text, actor_id)"
            " VALUES ($1::uuid, 'sandbox_teardown', $2, NULL)",
            uuid.UUID(run_id),
            f"host-side cancel teardown: {sandbox_id}"[:500],
        )

    return {"torn_down": torn_down, "sandbox_id": sandbox_id}
