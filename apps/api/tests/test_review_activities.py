"""Tests for Task 181: Pre-flight reviewer agent activity and workflow integration."""

import logging
import uuid
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from temporalio import activity
from temporalio.exceptions import ApplicationError
from temporalio.testing import WorkflowEnvironment
from temporalio.worker import Worker

from app.activities.review_activities import (
    PreflightReviewResponse,
    ReviewFinding,
    assemble_review_prompt,
    extract_style_guides,
    get_review_diff,
    preflight_review_activity,
)
from app.core.config import settings
from app.workflows.run_workflow import RunWorkflow, start_run_workflow

RUN_ID = "33333333-3333-3333-3333-333333333333"
REPO_ID = "44444444-4444-4444-4444-444444444444"
ORG_ID = "55555555-5555-5555-5555-555555555555"


def _mock_db_pool(row_override: dict | None = None):
    row = {
        "sandbox_id": "test-sandbox-123",
        "org_id": uuid.UUID(ORG_ID),
        "branch_name": "devorbit/run-test",
        "plan": {"summary": "test plan"},
    }
    if row_override:
        row.update(row_override)

    conn = AsyncMock()
    conn.fetchrow.return_value = row
    conn.fetch.return_value = []
    conn.execute = AsyncMock(return_value="UPDATE 1")

    ctx = MagicMock()
    ctx.__aenter__ = AsyncMock(return_value=conn)
    ctx.__aexit__ = AsyncMock(return_value=False)

    pool = MagicMock()
    pool.acquire.return_value = ctx
    return pool, conn


class TestContextAssembly:
    """The Context Assembly Test (Task 181)."""

    def test_context_assembly_concatenates_style_guides_and_standing_rules(self):
        """Verify both style_guide_paths content and standing rules are concatenated into prompt."""
        style_guides = [
            {
                "path": "docs/styleguide.md",
                "content": (
                    "All functions must have explicit type annotations.\nPrefer const over let."
                ),
            },
            {
                "path": "docs/architecture.md",
                "content": "Services must not directly import controller layer.",
            },
        ]
        standing_rules = [
            {
                "name": "No Console Log",
                "description": "Use app logger instead of console.log",
                "severity": "strict",
            },
            {
                "name": "Database Transactions",
                "description": "Wrap multi-table mutations in transaction",
                "severity": "warning",
            },
        ]
        conventions = [
            {
                "file_path": "src/utils/logger.ts",
                "chunk_text": "export const logger = createLogger({ level: 'info' });",
            }
        ]
        diff_text = """diff --git a/src/app.ts b/src/app.ts
--- a/src/app.ts
+++ b/src/app.ts
@@ -1,3 +1,4 @@
+console.log("Starting server");
"""

        system_prompt, user_prompt = assemble_review_prompt(
            style_guides=style_guides,
            standing_rules=standing_rules,
            conventions=conventions,
            diff_text=diff_text,
        )

        # Verify style guides included
        assert "### Style Guide: docs/styleguide.md" in system_prompt
        assert "All functions must have explicit type annotations." in system_prompt
        assert "### Style Guide: docs/architecture.md" in system_prompt
        assert "Services must not directly import controller layer." in system_prompt

        # Verify standing rules included
        assert "[STRICT] No Console Log: Use app logger instead of console.log" in system_prompt
        assert (
            "[WARNING] Database Transactions: Wrap multi-table mutations in transaction"
            in system_prompt
        )

        # Verify conventions included
        assert "src/utils/logger.ts" in system_prompt
        assert "createLogger" in system_prompt

        # Verify diff included in user prompt
        assert 'console.log("Starting server");' in user_prompt

    def test_context_assembly_handles_empty_inputs_gracefully(self):
        """Verify prompt assembly when no style guides or rules are present."""
        system_prompt, user_prompt = assemble_review_prompt(
            style_guides=[],
            standing_rules=[],
            conventions=[],
            diff_text="diff --git a/a.txt b/a.txt",
        )
        assert "No external style guides configured" in system_prompt
        assert "No custom standing rules or guardrails configured" in system_prompt
        assert "No additional codebase conventions" in system_prompt
        assert "diff --git a/a.txt b/a.txt" in user_prompt


class TestMissingStyleGuides:
    """Missing Style Guides Edge Case (Task 181)."""

    @pytest.mark.asyncio
    async def test_missing_style_guide_logs_warning_and_proceeds(self, tmp_path: Path, caplog):
        """Missing style_guide_path logs warning and proceeds without crashing."""
        caplog.set_level(logging.WARNING)

        # Create one real file, leave second one missing
        real_file = tmp_path / "docs" / "style.md"
        real_file.parent.mkdir(parents=True, exist_ok=True)
        real_file.write_text("# Real Style Guide Content", encoding="utf-8")

        guides = await extract_style_guides(
            style_guide_paths=["docs/style.md", "docs/missing-guide.md"],
            workspace_path=str(tmp_path),
            sandbox_id=None,
        )

        assert len(guides) == 1
        assert guides[0]["path"] == "docs/style.md"
        assert "# Real Style Guide Content" in guides[0]["content"]

        # Warning logged for missing file
        assert any("docs/missing-guide.md" in record.message for record in caplog.records)


class TestNonBlockingReviewActivity:
    """The Non-Blocking Check Test (Task 181)."""

    @pytest.fixture(autouse=True)
    def mock_context_services(self, monkeypatch):
        monkeypatch.setattr(
            "app.activities.review_activities.resolve_run_model", AsyncMock(return_value="gpt-4o")
        )
        monkeypatch.setattr(
            "app.activities.review_activities.retrieve_codebase_context",
            AsyncMock(return_value=[]),
        )

    @pytest.mark.asyncio
    async def test_non_blocking_check_with_severe_violations(self):
        """Severe style violations complete successfully without raising."""
        mock_findings = [
            ReviewFinding(
                file="src/server.ts",
                line=15,
                suggestion="Use internal logger instead of console.log per standing rules",
                category="convention",
            ),
            ReviewFinding(
                file="src/db.ts",
                line=42,
                suggestion="Missing explicit transaction block for multi-table update",
                category="convention",
            ),
            ReviewFinding(
                file="src/types.ts",
                line=108,
                suggestion="Forbidden any type usage per style guide",
                category="style",
            ),
        ]
        mock_response = PreflightReviewResponse(findings=mock_findings)

        pool, conn = _mock_db_pool()

        with (
            patch("app.activities.review_activities.get_db_pool", return_value=pool),
            patch(
                "app.activities.review_activities.resolve_effective_config",
                new_callable=AsyncMock,
                return_value={"style_guide_paths": ["docs/style.md"]},
            ),
            patch(
                "app.activities.review_activities.extract_style_guides",
                new_callable=AsyncMock,
                return_value=[{"path": "docs/style.md", "content": "Strict typing"}],
            ),
            patch(
                "app.activities.review_activities.fetch_active_guardrails",
                new_callable=AsyncMock,
                return_value=[{"name": "No Any", "description": "No any", "severity": "strict"}],
            ),
            patch(
                "app.activities.review_activities.retrieve_codebase_context",
                new_callable=AsyncMock,
                return_value=[],
            ),
            patch(
                "app.activities.review_activities.get_review_diff",
                new_callable=AsyncMock,
                return_value="diff --git a/src/server.ts b/src/server.ts\n+console.log('hi');",
            ),
            patch(
                "app.activities.review_activities.call_litellm_json",
                new_callable=AsyncMock,
                return_value=(mock_response, {"model": "gpt-4o"}),
            ),
            patch(
                "app.activities.review_activities.emit_event",
                new_callable=AsyncMock,
                return_value={"id": "ev-1"},
            ),
        ):
            result = await preflight_review_activity(RUN_ID, REPO_ID, ORG_ID)

        assert result["status"] == "completed"
        assert len(result["findings"]) == 3
        # Assert findings carry required schema
        assert result["findings"][0]["file"] == "src/server.ts"
        assert result["findings"][0]["line"] == 15
        assert result["findings"][0]["category"] == "convention"
        assert "internal logger" in result["findings"][0]["suggestion"]
        # Assert parity keys populated
        assert result["findings"][0]["file_path"] == "src/server.ts"
        assert result["findings"][0]["line_number"] == 15
        assert result["findings"][0]["message"] == result["findings"][0]["suggestion"]

        # Assert DB update and event emit executed
        assert conn.execute.await_count >= 1

    @pytest.mark.asyncio
    async def test_graceful_degradation_on_llm_failure(self):
        """If LLM call fails, activity catches exception and returns empty findings."""
        pool, _ = _mock_db_pool()

        with (
            patch("app.activities.review_activities.get_db_pool", return_value=pool),
            patch(
                "app.activities.review_activities.resolve_effective_config",
                new_callable=AsyncMock,
                return_value={"style_guide_paths": []},
            ),
            patch(
                "app.activities.review_activities.fetch_active_guardrails",
                new_callable=AsyncMock,
                return_value=[],
            ),
            patch(
                "app.activities.review_activities.get_review_diff",
                new_callable=AsyncMock,
                return_value="diff --git a/test.py b/test.py\n+x = 1",
            ),
            patch(
                "app.activities.review_activities.call_litellm_json",
                new_callable=AsyncMock,
                side_effect=RuntimeError("LiteLLM Proxy timeout 504"),
            ),
        ):
            # Must NOT raise
            result = await preflight_review_activity(RUN_ID, REPO_ID, ORG_ID)

        assert result["findings"] == []
        assert result["status"] == "error"
        assert "504" in result.get("reason", "")

    @pytest.mark.asyncio
    async def test_no_diff_returns_clean_result(self):
        """If no diff detected in workspace or container, return empty findings without LLM call."""
        pool, _ = _mock_db_pool()

        with (
            patch("app.activities.review_activities.get_db_pool", return_value=pool),
            patch(
                "app.activities.review_activities.resolve_effective_config",
                new_callable=AsyncMock,
                return_value={"style_guide_paths": []},
            ),
            patch(
                "app.activities.review_activities.fetch_active_guardrails",
                new_callable=AsyncMock,
                return_value=[],
            ),
            patch(
                "app.activities.review_activities.get_review_diff",
                new_callable=AsyncMock,
                return_value="",
            ),
            patch(
                "app.activities.review_activities.call_litellm_json",
                new_callable=AsyncMock,
            ) as mock_llm,
        ):
            result = await preflight_review_activity(RUN_ID, REPO_ID, ORG_ID)

        assert result["status"] == "completed"
        assert result["findings"] == []
        assert result.get("reason") == "no_diff"
        mock_llm.assert_not_called()


class TestWorkflowIntegration:
    """Temporal workflow integration test for preflight review activity."""

    @pytest.mark.asyncio
    async def test_workflow_runs_preflight_review_and_passes_to_create_pr(self):
        """RunWorkflow executes preflight_review and passes findings forward to create_pr."""
        mock_findings = [
            {"file": "src/app.ts", "line": 42, "suggestion": "Fix style", "category": "style"}
        ]
        review_activity_called = []
        create_pr_called_with_findings = []

        @activity.defn(name="preflight_review_activity")
        async def mock_review(run_id: str, repo_id: str, org_id: str | None = None):
            review_activity_called.append({"run_id": run_id, "repo_id": repo_id})
            return {"findings": mock_findings, "status": "completed"}

        @activity.defn(name="create_pr_activity")
        async def mock_create_pr(
            run_id: str, repo_id: str, preflight_findings: list[dict] | None = None
        ):
            create_pr_called_with_findings.append(preflight_findings)
            return {"pr_url": "https://github.com/org/repo/pull/1", "pr_number": 1}

        @activity.defn(name="generate_work_plan_activity")
        async def mock_generate(*args, **kwargs):
            return {
                "plan": {
                    "summary": "Implement feature",
                    "steps": [{"description": "Do it"}],
                    "testingStrategy": "pytest",
                    "estimatedTotalFiles": 1,
                    "estimatedTotalLines": 10,
                }
            }

        @activity.defn(name="update_run_status_activity")
        async def mock_update(run_id: str, status: str, detail: str | None = None):
            return {"status": status}

        @activity.defn(name="record_run_event_activity")
        async def mock_record_event(run_id: str, event_type: str, summary_text: str):
            return {"id": "ev-1"}

        @activity.defn(name="send_in_app_notification_activity")
        async def mock_notify(payload: dict):
            return {"sent": True}

        @activity.defn(name="get_maintainer_recipients_activity")
        async def mock_recipients(org_id: str):
            return []

        @activity.defn(name="provision_sandbox_activity")
        async def mock_provision(run_id: str, repo_id: str, user_id: str):
            return {"sandbox_id": "sb-1"}

        @activity.defn(name="execute_agent_loop_activity")
        async def mock_loop(
            run_id: str,
            repo_id: str,
            org_id: str,
            plan_payload: dict,
            triggered_by_user_id: str | None = None,
            completed_steps: int = 0,
            *args,
            **kwargs,
        ):
            return {"steps": 1, "summary": "done"}

        @activity.defn(name="teardown_sandbox_activity")
        async def mock_teardown(run_id: str):
            return {"torn_down": True}

        @activity.defn(name="collect_sandbox_diff_activity")
        async def mock_collect_diff(run_id: str):
            return {"has_diff": True, "changed_files": ["src/app.ts"], "shortstat": "1 file"}

        @activity.defn(name="persist_gate_b_rejection_activity")
        async def mock_persist_gb(run_id: str, violations: list[dict]):
            return {"persisted": True}

        @activity.defn(name="rogue_agent_rollback_activity")
        async def mock_rollback(run_id: str, org_id: str):
            return {"rolled_back": True}

        @activity.defn(name="run_tests_activity")
        async def mock_tests(run_id: str):
            return {"passed": True, "output": "all tests passed"}

        @activity.defn(name="regenerate_work_plan_activity")
        async def mock_regen(*args, **kwargs):
            return {}

        @activity.defn(name="get_gate_inputs_activity")
        async def mock_gate_inputs(run_id: str, repo_id: str, workspace_path: str | None = None):
            return {
                "no_go_zones": [],
                "max_files_changed": 10,
                "max_lines_changed": 100,
                "test_command": "pytest",
                "lint_command": "flake8",
                "model_provider": "openai",
                "model_name": "gpt-4o",
            }

        @activity.defn(name="persist_gate_a_rejection_activity")
        async def mock_persist_rejection(run_id: str, violations: list[dict]):
            return {"persisted": True}

        @activity.defn(name="create_issue_comment_activity")
        async def mock_issue_comment_create(
            run_id: str, repo_id: str, body: str, issue_number: int | None = None
        ):
            return {"comment_id": 1, "html_url": "https://x/1"}

        @activity.defn(name="update_issue_comment_activity")
        async def mock_issue_comment_update(run_id: str, repo_id: str, comment_id: int, body: str):
            return {"success": True}

        @activity.defn(name="send_slack_gate_notification_activity")
        async def mock_slack_notify(payload: dict):
            return {"delivered": True}

        async with await WorkflowEnvironment.start_time_skipping() as env:
            task_queue = f"test-run-tq-{uuid.uuid4()}"

            async with Worker(
                env.client,
                task_queue=task_queue,
                workflows=[RunWorkflow],
                activities=[
                    mock_issue_comment_create,
                    mock_issue_comment_update,
                    mock_update,
                    mock_generate,
                    mock_record_event,
                    mock_notify,
                    mock_recipients,
                    mock_provision,
                    mock_loop,
                    mock_teardown,
                    mock_collect_diff,
                    mock_persist_gb,
                    mock_rollback,
                    mock_tests,
                    mock_review,
                    mock_create_pr,
                    mock_regen,
                    mock_gate_inputs,
                    mock_persist_rejection,
                    mock_slack_notify,
                ],
            ):
                handle = await start_run_workflow(
                    env.client,
                    run_id=RUN_ID,
                    repo_id=REPO_ID,
                    org_id=ORG_ID,
                    title="Feature test",
                    body="Test body",
                    triggered_by_user_id=None,
                    task_queue=task_queue,
                )
                await handle.signal("approve", "user-maintainer")
                result = await handle.result()

                assert result["status"] == "approved"
                # Assert preflight review was invoked
                assert len(review_activity_called) == 1
                assert review_activity_called[0]["run_id"] == RUN_ID
                # Assert findings were passed forward to create_pr_activity
                assert len(create_pr_called_with_findings) == 1
                assert create_pr_called_with_findings[0] == mock_findings


@pytest.mark.asyncio
async def test_review_diff_refuses_without_sandbox(tmp_path, monkeypatch):
    (tmp_path / ".git").mkdir()
    monkeypatch.setattr(settings, "SANDBOX_PROVIDER", "")
    with (
        patch("asyncio.create_subprocess_exec", new_callable=AsyncMock) as subprocess,
        patch("app.activities.review_activities.workspace_dir_for", return_value=str(tmp_path)),
    ):
        with pytest.raises(ApplicationError, match="Sandbox execution refused") as exc:
            await get_review_diff(RUN_ID)
    assert exc.value.non_retryable
    subprocess.assert_not_awaited()
