import asyncio
import logging
import shutil
import uuid

from fastapi import APIRouter, Depends

from app.activities.run_execution import workspace_dir_for
from app.core.database import get_db_pool
from app.core.events import emit_event
from app.security.internal_auth import verify_internal_api_secret
from app.services.sandbox.base import teardown_sandbox

logger = logging.getLogger(__name__)

router = APIRouter(
    prefix="/api/internal/runs",
    tags=["internal-runs"],
    dependencies=[Depends(verify_internal_api_secret)],
)


@router.post("/{run_id}/teardown")
async def teardown_run_sandbox(run_id: str) -> dict:
    """Remove execution compute after cancellation (Task 94).

    A cancelled Temporal workflow cannot reliably run cleanup activities —
    activities started after a cancel request are themselves cancelled. The
    web cancel route calls this endpoint instead, so container removal is
    deterministic regardless of workflow state.
    """
    run_uuid = uuid.UUID(run_id)
    pool = await get_db_pool()
    sandbox_id: str | None = None

    # Brief retry: the cancel may land mid-provision before sandbox_id is set.
    for _ in range(10):
        async with pool.acquire() as conn:
            raw = await conn.fetchval(
                "SELECT sandbox_id FROM runs WHERE id = $1::uuid",
                run_uuid,
            )
        if raw:
            sandbox_id = str(raw)
            break
        await asyncio.sleep(0.5)

    if not sandbox_id:
        return {"torn_down": False, "sandbox_id": None}

    try:
        await teardown_sandbox(sandbox_id, str(run_uuid))
    except Exception:
        logger.warning("Cancel teardown failed for run %s", run_uuid)
        return {"torn_down": False, "sandbox_id": sandbox_id}

    shutil.rmtree(workspace_dir_for(str(run_uuid)), ignore_errors=True)
    async with pool.acquire() as conn:
        result = await conn.execute(
            "UPDATE runs SET sandbox_id = NULL, updated_at = now() "
            "WHERE id = $1::uuid AND sandbox_id = $2",
            run_uuid,
            sandbox_id,
        )
        if result == "UPDATE 1":
            await emit_event(
                conn,
                event_type="sandbox_teardown",
                summary_text=f"Cancel teardown: {sandbox_id}"[:500],
                run_id=str(run_uuid),
            )

    return {"torn_down": True, "sandbox_id": sandbox_id}
