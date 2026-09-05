"""Task 128: Full happy path integration test.

Validates:
1. Complete run lifecycle with real PostgreSQL state transitions:
   queued -> plan_generating -> plan_generated -> gate_a_checking ->
   awaiting_approval -> approved -> executing -> gate_b_checking ->
   testing -> pr_opened -> completed.
2. Real LiteLLM hook firing during execution:
   - Egress secret & PII redaction pre-hook
   - Asynchronous cost tracking post-hook persisting LLM_CALL to agent_event_logs.
"""

import sys
import time
from pathlib import Path

import pytest

root_dir = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(root_dir))
sys.path.insert(0, str(root_dir / "apps" / "api"))

from infra.litellm_hooks import (  # noqa: E402
    REDACTED_PII,
    REDACTED_SECRET,
    SecretRedactionHook,
    proxy_handler_instance,
)

from app.activities.run_planning import update_run_status_activity  # noqa: E402
from app.core.database import close_db_pool, get_db_pool  # noqa: E402


@pytest.mark.asyncio
async def test_task_128_full_happy_path_lifecycle_and_hooks():
    pool = await get_db_pool()
    if pool is None:
        pytest.skip("PostgreSQL is not reachable")

    ts = int(time.time() * 1000)
    org_id = None
    user_id = None

    try:
        async with pool.acquire() as conn:
            # 1. Seed real DB entities
            org_id = await conn.fetchval(
                "INSERT INTO orgs (name, slug) VALUES ($1, $2) RETURNING id",
                "Integration Happy Path Org",
                f"happy-path-org-{ts}",
            )
            user_id = await conn.fetchval(
                """
                INSERT INTO users (github_id, github_username, email)
                VALUES ($1, $2, $3) RETURNING id
                """,
                f"gh-user-{ts}",
                "happy_user",
                "happy_user@devorbit.com",
            )
            repo_id = await conn.fetchval(
                """
                INSERT INTO repos (org_id, github_repo_id, full_name, default_branch, is_active)
                VALUES ($1, $2, $3, $4, true) RETURNING id
                """,
                org_id,
                f"gh-repo-{ts}",
                "devorbyx/happy-repo",
                "main",
            )
            issue_id = await conn.fetchval(
                """
                INSERT INTO issues (
                    repo_id, github_issue_id, github_issue_number, title, author_github_username
                ) VALUES ($1, $2, $3, $4, $5) RETURNING id
                """,
                repo_id,
                f"gh-issue-{ts}",
                101,
                "Implement auth feature",
                "happy_user",
            )
            run_id = await conn.fetchval(
                """
                INSERT INTO runs (repo_id, issue_id, triggered_by_user_id, status)
                VALUES ($1, $2, $3, 'queued') RETURNING id
                """,
                repo_id,
                issue_id,
                user_id,
            )

        run_id_str = str(run_id)

        # 2. Drive and assert real DB state transitions
        happy_path_statuses = [
            "plan_generating",
            "plan_generated",
            "gate_a_checking",
            "awaiting_approval",
            "approved",
            "executing",
            "gate_b_checking",
            "testing",
            "pr_opened",
            "completed",
        ]

        for status in happy_path_statuses:
            res = await update_run_status_activity(run_id_str, status)
            assert res["status"] == status

            # Assert directly against PostgreSQL
            async with pool.acquire() as conn:
                current_status = await conn.fetchval(
                    "SELECT status FROM runs WHERE id = $1", run_id
                )
                assert current_status == status, f"DB status mismatch for {status}"

        # 3. Real LiteLLM Hook Firing: Redaction Pre-Hook
        hook = SecretRedactionHook()
        sensitive_payload = {
            "model": "gpt-4o",
            "messages": [
                {
                    "role": "user",
                    "content": (
                        "Deploy with token ghp_111122223333444455556666777788889999 "
                        "and email test@devorbit.com"
                    ),
                }
            ],
        }
        altered = hook.redact_payload(sensitive_payload, call_type="completion")
        assert altered is True
        redacted_msg = sensitive_payload["messages"][0]["content"]
        assert "ghp_111122223333444455556666777788889999" not in redacted_msg
        assert "test@devorbit.com" not in redacted_msg
        assert REDACTED_SECRET in redacted_msg
        assert REDACTED_PII in redacted_msg

        # 4. Real LiteLLM Hook Firing: Cost Tracking Post-Hook
        kwargs = {
            "model": "gpt-4o",
            "response_cost": 0.005500,
            "litellm_params": {
                "metadata": {
                    "run_id": run_id_str,
                    "actor_id": str(user_id),
                    "org_id": str(org_id),
                    "repo_id": str(repo_id),
                }
            },
        }
        response_obj = {
            "model": "gpt-4o",
            "usage": {
                "prompt_tokens": 200,
                "completion_tokens": 100,
                "total_tokens": 300,
            },
        }

        await proxy_handler_instance.async_success_hook(
            kwargs=kwargs,
            response_obj=response_obj,
        )

        # 5. Confirm agent_event_logs row was created in live PostgreSQL
        async with pool.acquire() as conn:
            rows = await conn.fetch(
                "SELECT * FROM agent_event_logs WHERE run_id = $1 ORDER BY timestamp DESC LIMIT 1",
                run_id,
            )
            assert len(rows) == 1, "agent_event_logs row must exist"
            event_row = rows[0]
            assert event_row["event_type"] == "LLM_CALL"
            assert event_row["actor_id"] == user_id
            assert float(event_row["cost_delta"]) == 0.0055
            assert "200 prompt tokens, 100 completion tokens" in event_row["summary_text"]

    finally:
        # Cleanup
        if org_id:
            async with pool.acquire() as conn:
                await conn.execute("DELETE FROM orgs WHERE id = $1", org_id)
        if user_id:
            async with pool.acquire() as conn:
                await conn.execute("DELETE FROM users WHERE id = $1", user_id)
        await close_db_pool()
