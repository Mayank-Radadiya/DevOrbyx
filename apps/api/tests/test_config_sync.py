"""Unit and integration tests for .devorbit.yml config sync and priority (Task 140)."""

import uuid
from pathlib import Path
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.activities.ingestion import (
    sync_incremental_repo_config_activity,
    sync_repo_config_activity,
)
from app.activities.run_planning import get_gate_inputs_activity
from app.activities.run_testing import run_tests_activity
from app.core.litellm import resolve_run_model
from app.schemas.config import BlastRadiusConfig, DevOrbitConfig, ModelConfig, TestingConfig
from app.services.config_sync import (
    load_cached_guardrails_from_db,
    resolve_effective_config,
    sync_devorbit_config_to_db,
)
from app.services.gate_a import evaluate_gate_a
from app.services.gate_b import evaluate_gate_b

REPO_ID = "11111111-1111-1111-1111-111111111111"
ORG_ID = "22222222-2222-2222-2222-222222222222"
USER_ID = "33333333-3333-3333-3333-333333333333"


class _FakeTransaction:
    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False


class _FakeConn:
    def __init__(self):
        self.executed_statements: list[tuple[str, tuple]] = []
        self.fetch_return: list[dict] = []
        self.fetchrow_return: dict | None = None
        self.fetchval_return: Any = None

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    def transaction(self):
        return _FakeTransaction()

    async def execute(self, query: str, *args):
        self.executed_statements.append((query, args))
        return "OK"

    async def fetch(self, query: str, *args):
        self.executed_statements.append((query, args))
        return self.fetch_return

    async def fetchrow(self, query: str, *args):
        self.executed_statements.append((query, args))
        return self.fetchrow_return

    async def fetchval(self, query: str, *args):
        self.executed_statements.append((query, args))
        return self.fetchval_return


class _FakePool:
    def __init__(self, conn: _FakeConn):
        self.conn = conn
        self.acquire = MagicMock(return_value=conn)
        self.release = AsyncMock()


# ---- 1. Database Cache Synchronization Tests --------------------------------


@pytest.mark.asyncio
async def test_sync_devorbit_config_to_db_upserts_all_tables():
    """Verify sync_devorbit_config_to_db updates no_go_zones, blast_radius, repos, model_configs."""
    conn = _FakeConn()
    conn.fetchval_return = uuid.UUID(USER_ID)
    pool = _FakePool(conn)

    config = DevOrbitConfig(
        no_go_zones=["secrets.json", "infra/**"],
        blast_radius=BlastRadiusConfig(max_files=15, max_lines=600),
        testing=TestingConfig(test_command="pytest", lint_command="ruff check ."),
        model=ModelConfig(provider="anthropic", name="claude-3-7-sonnet"),
    )

    result = await sync_devorbit_config_to_db(REPO_ID, config, user_id=USER_ID, pool=pool)

    assert result["no_go_zones_count"] == 2
    assert result["max_files_changed"] == 15
    assert result["max_lines_changed"] == 600
    assert result["test_command"] == "pytest"
    assert result["lint_command"] == "ruff check ."
    assert result["model_name"] == "claude-3-7-sonnet"

    queries = [stmt[0] for stmt in conn.executed_statements]
    assert any("DELETE FROM no_go_zones" in q for q in queries)
    assert any("INSERT INTO no_go_zones" in q for q in queries)
    assert any("INSERT INTO blast_radius_rules" in q for q in queries)
    assert any("UPDATE repos" in q for q in queries)
    assert any("INSERT INTO model_configs" in q for q in queries)


@pytest.mark.asyncio
async def test_load_cached_guardrails_from_db():
    """Verify load_cached_guardrails_from_db returns formatted dictionary."""
    conn = _FakeConn()
    conn.fetch_return = [{"file_pattern": "src/auth.ts"}, {"file_pattern": ".env*"}]
    conn.fetchrow_return = {
        "max_files_changed": 5,
        "max_lines_changed": 100,
        "test_command": "bun test",
        "lint_command": "bun run lint",
        "provider": "openai",
        "model_name": "gpt-4o",
    }
    pool = _FakePool(conn)

    cached = await load_cached_guardrails_from_db(REPO_ID, pool=pool)
    assert cached["no_go_zones"] == ["src/auth.ts", ".env*"]


# ---- 2. Effective Configuration Resolution & Priority Tests -----------------


@pytest.mark.asyncio
async def test_resolve_effective_config_prefers_live_yaml(tmp_path: Path):
    """Live .devorbit.yml in workspace must take precedence over DB cache."""
    (tmp_path / ".devorbit.yml").write_text(
        """
no_go_zones:
  - "secrets.json"
blast_radius:
  max_files: 2
  max_lines: 50
testing:
  test_command: "pytest tests/"
  lint_command: "flake8"
model:
  provider: "openai"
  name: "gpt-4o"
""",
        encoding="utf-8",
    )

    resolved = await resolve_effective_config(REPO_ID, repo_path=tmp_path)
    assert resolved["source"] == "yaml"
    assert resolved["no_go_zones"] == ["secrets.json"]
    assert resolved["max_files_changed"] == 2
    assert resolved["max_lines_changed"] == 50
    assert resolved["test_command"] == "pytest tests/"
    assert resolved["lint_command"] == "flake8"
    assert resolved["model_name"] == "gpt-4o"


@pytest.mark.asyncio
async def test_resolve_effective_config_malformed_yaml_fails_safe_to_db(tmp_path: Path):
    """Malformed YAML must log a warning and fall back to database cache without failing open."""
    (tmp_path / ".devorbit.yml").write_text(
        "no_go_zones: [unclosed list",
        encoding="utf-8",
    )

    conn = _FakeConn()
    conn.fetch_return = [{"file_pattern": "src/security.ts"}]
    conn.fetchrow_return = {
        "max_files_changed": 7,
        "max_lines_changed": 250,
        "test_command": "npm test",
        "lint_command": "eslint .",
        "provider": "anthropic",
        "model_name": "claude-3-5-sonnet",
    }
    pool = _FakePool(conn)

    resolved = await resolve_effective_config(REPO_ID, repo_path=tmp_path, pool=pool)
    assert resolved["source"] == "db_fallback_malformed_yaml"
    assert resolved["no_go_zones"] == ["src/security.ts"]
    assert resolved["max_files_changed"] == 7


@pytest.mark.asyncio
async def test_resolve_effective_config_missing_yaml_falls_back_to_db(tmp_path: Path):
    """When .devorbit.yml is missing from workspace, fall back to DB cached rules."""
    conn = _FakeConn()
    conn.fetch_return = [{"file_pattern": "src/db/**"}]
    conn.fetchrow_return = {
        "max_files_changed": 10,
        "max_lines_changed": 500,
        "test_command": None,
        "lint_command": None,
        "provider": "anthropic",
        "model_name": "claude-3-5-sonnet",
    }
    pool = _FakePool(conn)

    resolved = await resolve_effective_config(REPO_ID, repo_path=tmp_path, pool=pool)
    assert resolved["source"] == "db"
    assert resolved["no_go_zones"] == ["src/db/**"]


# ---- 3. The Config Priority Test (Suggested Brief Test) ---------------------


@pytest.mark.asyncio
async def test_gate_a_and_b_config_priority_ignores_stale_db_cache(tmp_path: Path):
    """The Config Priority Test:
    Seed database with No-Go Zone for `src/auth.ts`.
    Mock .devorbit.yml in sandbox with `secrets.json` (no `src/auth.ts`).
    Assert Gate A and Gate B respect the YAML file:
    - `secrets.json` is BLOCKED.
    - `src/auth.ts` is ALLOWED (stale DB cache is ignored).
    """
    # 1. Mock YAML in workspace
    (tmp_path / ".devorbit.yml").write_text(
        """
no_go_zones:
  - "secrets.json"
blast_radius:
  max_files: 5
  max_lines: 200
""",
        encoding="utf-8",
    )

    # 2. Database contains stale No-Go Zone "src/auth.ts"
    conn = _FakeConn()
    conn.fetch_return = [{"file_pattern": "src/auth.ts"}]
    conn.fetchrow_return = {"max_files_changed": 20, "max_lines_changed": 1000}
    pool = _FakePool(conn)

    with (
        patch("app.core.database.get_db_pool", new=AsyncMock(return_value=pool)),
        patch("app.activities.run_execution.workspace_dir_for", return_value=str(tmp_path)),
    ):
        gate_inputs = await get_gate_inputs_activity(
            REPO_ID, run_id="test-run-1", workspace_path=str(tmp_path)
        )

    assert gate_inputs["source"] == "yaml"
    assert gate_inputs["no_go_zones"] == ["secrets.json"]
    assert "src/auth.ts" not in gate_inputs["no_go_zones"]

    # 3. Gate A Plan Evaluation
    # Plan touching stale DB rule src/auth.ts -> PASSES
    plan_touching_auth = {
        "summary": "Update auth helper",
        "steps": [{"id": "s1", "description": "edit auth", "files": ["src/auth.ts"]}],
        "testingStrategy": "run unit tests",
        "estimatedTotalFiles": 1,
        "estimatedTotalLines": 10,
    }
    res_auth = evaluate_gate_a(
        plan_touching_auth,
        gate_inputs["no_go_zones"],
        gate_inputs["max_files_changed"],
        gate_inputs["max_lines_changed"],
    )
    assert res_auth.passed is True

    # Plan touching YAML rule secrets.json -> BLOCKED
    plan_touching_secrets = {
        "summary": "Update secrets",
        "steps": [{"id": "s1", "description": "edit secrets", "files": ["secrets.json"]}],
        "testingStrategy": "run unit tests",
        "estimatedTotalFiles": 1,
        "estimatedTotalLines": 10,
    }
    res_secrets = evaluate_gate_a(
        plan_touching_secrets,
        gate_inputs["no_go_zones"],
        gate_inputs["max_files_changed"],
        gate_inputs["max_lines_changed"],
    )
    assert res_secrets.passed is False
    assert res_secrets.violations[0].code == "no_go_zone"
    assert res_secrets.violations[0].file_path == "secrets.json"

    # 4. Gate B Diff Evaluation
    gb_auth = evaluate_gate_b(
        "src/auth.ts",
        "1 file changed, 5 insertions(+)",
        gate_inputs["no_go_zones"],
        gate_inputs["max_files_changed"],
        gate_inputs["max_lines_changed"],
    )
    assert gb_auth.passed is True

    gb_secrets = evaluate_gate_b(
        "secrets.json",
        "1 file changed, 2 insertions(+)",
        gate_inputs["no_go_zones"],
        gate_inputs["max_files_changed"],
        gate_inputs["max_lines_changed"],
    )
    assert gb_secrets.passed is False
    assert gb_secrets.violations[0].code == "gate_b_no_go_zone"


# ---- 4. Model Selection Priority Tests --------------------------------------


@pytest.mark.asyncio
async def test_model_selection_prefers_yaml_over_db(tmp_path: Path):
    """resolve_run_model must prioritize .devorbit.yml model over DB model_configs."""
    (tmp_path / ".devorbit.yml").write_text(
        """
model:
  provider: "openai"
  name: "gpt-4o-2024-08-06"
""",
        encoding="utf-8",
    )

    conn = _FakeConn()
    conn.fetchrow_return = {"model_name": "claude-3-5-sonnet-db"}
    pool = _FakePool(conn)

    with (
        patch("app.core.litellm.get_db_pool", new=AsyncMock(return_value=pool)),
        patch("app.core.litellm.settings") as mock_settings,
    ):
        mock_settings.RUN_PLAN_MODEL = "gpt-4o-mini"
        resolved = await resolve_run_model(ORG_ID, REPO_ID, workspace_path=tmp_path)

    assert resolved == "gpt-4o-2024-08-06"


@pytest.mark.asyncio
async def test_model_selection_explicit_override_beats_yaml(tmp_path: Path):
    """Explicit run model override beats .devorbit.yml."""
    (tmp_path / ".devorbit.yml").write_text(
        """
model:
  provider: "openai"
  name: "gpt-4o"
""",
        encoding="utf-8",
    )

    resolved = await resolve_run_model(
        ORG_ID,
        REPO_ID,
        explicit="claude-3-opus",
        workspace_path=tmp_path,
    )
    assert resolved == "claude-3-opus"


# ---- 5. Testing Guardrail Runner Priority Tests ------------------------------


@pytest.mark.asyncio
async def test_run_tests_activity_prefers_yaml_commands(tmp_path: Path):
    """run_tests_activity uses testing commands from .devorbit.yml."""
    (tmp_path / ".devorbit.yml").write_text(
        """
testing:
  test_command: "pytest --override"
  lint_command: "ruff --override"
""",
        encoding="utf-8",
    )

    conn = _FakeConn()
    conn.fetchrow_return = {
        "sandbox_id": "sb-123",
        "repo_id": uuid.UUID(REPO_ID),
        "test_command": "stale test cmd",
        "lint_command": "stale lint cmd",
    }
    pool = _FakePool(conn)

    mock_sandbox = AsyncMock()
    mock_res = MagicMock(exit_code=0, timed_out=False, stdout="all passed", stderr="")
    mock_sandbox.exec = AsyncMock(return_value=mock_res)

    with (
        patch("app.activities.run_testing.get_db_pool", new=AsyncMock(return_value=pool)),
        patch("app.activities.run_execution.workspace_dir_for", return_value=str(tmp_path)),
        patch("app.activities.run_testing.DockerSandboxProvider", return_value=mock_sandbox),
        patch("app.activities.run_testing.emit_event", new=AsyncMock()),
    ):
        result = await run_tests_activity("run-123")

    assert result["passed"] is True
    executed_commands = [call.args[1] for call in mock_sandbox.exec.call_args_list]
    assert "cd /workspace && ruff --override" in executed_commands
    assert "cd /workspace && pytest --override" in executed_commands


# ---- 6. Ingestion & Push Webhook Activities Tests ----------------------------


@pytest.mark.asyncio
async def test_sync_repo_config_activity_ingestion(tmp_path: Path):
    """Full repo ingestion syncs valid .devorbit.yml into DB cache."""
    (tmp_path / ".devorbit.yml").write_text(
        """
no_go_zones:
  - "dist/**"
blast_radius:
  max_files: 8
  max_lines: 300
""",
        encoding="utf-8",
    )

    conn = _FakeConn()
    conn.fetchval_return = uuid.UUID(USER_ID)
    pool = _FakePool(conn)

    with patch("app.services.config_sync.get_db_pool", new=AsyncMock(return_value=pool)):
        result = await sync_repo_config_activity(
            REPO_ID, str(tmp_path), org_id=ORG_ID, branch="main"
        )

    assert result["synced"] is True
    assert result["details"]["no_go_zones_count"] == 1


@pytest.mark.asyncio
async def test_sync_incremental_repo_config_activity_ignores_feature_branch(tmp_path: Path):
    """Push to feature branch must not update global database cache."""
    (tmp_path / ".devorbit.yml").write_text("no_go_zones: ['feature-zone']\n", encoding="utf-8")

    result = await sync_incremental_repo_config_activity(
        repo_id=REPO_ID,
        sparse_path=str(tmp_path),
        branch="feature/experiment",
        default_branch="main",
    )
    assert result["synced"] is False
    assert result["reason"] == "non_default_branch"


@pytest.mark.asyncio
async def test_sync_incremental_repo_config_activity_syncs_on_default_branch(tmp_path: Path):
    """Push to default branch updates global database cache."""
    (tmp_path / ".devorbit.yml").write_text("no_go_zones: ['main-zone']\n", encoding="utf-8")

    conn = _FakeConn()
    conn.fetchval_return = uuid.UUID(USER_ID)
    pool = _FakePool(conn)

    with patch("app.services.config_sync.get_db_pool", new=AsyncMock(return_value=pool)):
        result = await sync_incremental_repo_config_activity(
            repo_id=REPO_ID,
            sparse_path=str(tmp_path),
            branch="main",
            default_branch="main",
        )
    assert result["synced"] is True
    assert result["details"]["no_go_zones_count"] == 1
