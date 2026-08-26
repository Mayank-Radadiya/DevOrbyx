import logging
import sys
from pathlib import Path

import pytest

# Add repo root to path
root_dir = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(root_dir))
sys.path.insert(0, str(root_dir / "apps" / "api"))

from infra.litellm_hooks import (  # noqa: E402
    REDACTED_PII,
    REDACTED_SECRET,
    BudgetLimitExceededException,
    SecretRedactionHook,
    check_budget_cap,
    close_db_pool,
    extract_request_metadata,
    extract_token_usage,
    get_db_pool,
    proxy_handler_instance,
    record_agent_event_log_db,
    record_cost_db,
    record_cost_delta,
)


async def async_mock_noop(*args: object, **kwargs: object) -> bool:
    """Async no-op mock for DB-persisting hooks in non-live tests."""
    return True


@pytest.fixture
def hook():
    return SecretRedactionHook()


def test_chat_completion_string_redaction(hook, caplog):
    """Test that chat completion messages with secrets and PII are redacted."""
    raw_secret = "ghp_1234567890abcdefghijklmnopqrstuvwxyz"
    raw_email = "developer@devorbyx.io"

    payload = {
        "model": "claude-3-5-sonnet-20240620",
        "messages": [
            {"role": "system", "content": "You are a helpful coding assistant."},
            {
                "role": "user",
                "content": f"Here is my token: {raw_secret} and email: {raw_email}",
            },
        ],
    }

    with caplog.at_level(logging.INFO):
        altered = hook.redact_payload(payload, call_type="completion")

    assert altered is True
    assert payload["messages"][0]["content"] == "You are a helpful coding assistant."
    assert raw_secret not in payload["messages"][1]["content"]
    assert raw_email not in payload["messages"][1]["content"]
    assert REDACTED_SECRET in payload["messages"][1]["content"]
    assert REDACTED_PII in payload["messages"][1]["content"]

    # Verify structured logging does NOT leak secrets or PII
    assert "[SECURITY] Redaction applied" in caplog.text
    assert raw_secret not in caplog.text
    assert raw_email not in caplog.text


def test_chat_completion_multimodal_blocks(hook):
    """Test multimodal messages with content arrays containing text and non-text blocks."""
    raw_token = "ghp_1234567890abcdefghijklmnopqrstuvwxyz"

    payload = {
        "model": "gpt-4o",
        "messages": [
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": f"Check this auth key: {raw_token}"},
                    {
                        "type": "image_url",
                        "image_url": {"url": "https://example.com/screenshot.png"},
                    },
                ],
            }
        ],
    }

    altered = hook.redact_payload(payload, call_type="completion")

    assert altered is True
    text_block = payload["messages"][0]["content"][0]
    image_block = payload["messages"][0]["content"][1]

    assert text_block["text"] == f"Check this auth key: {REDACTED_SECRET}"
    assert image_block["image_url"]["url"] == "https://example.com/screenshot.png"


def test_completion_prompt_string_and_array(hook):
    """Test text completion prompt handling for single string and array of strings."""
    raw_aws_key = "AKIA1234567890ABCDEF"

    # 1. Single string prompt
    payload_single = {
        "model": "gpt-4o",
        "prompt": f"Deploy with AWS key {raw_aws_key}",
    }
    assert hook.redact_payload(payload_single, call_type="text_completion") is True
    assert payload_single["prompt"] == f"Deploy with AWS key {REDACTED_SECRET}"

    # 2. List of prompt strings
    payload_list = {
        "model": "gpt-4o",
        "prompt": [
            f"Key: {raw_aws_key}",
            "Standard text with no secrets",
        ],
    }
    assert hook.redact_payload(payload_list, call_type="text_completion") is True
    assert payload_list["prompt"][0] == f"Key: {REDACTED_SECRET}"
    assert payload_list["prompt"][1] == "Standard text with no secrets"


def test_embedding_input_string_and_array(hook):
    """Test embedding input handling for single string, array of strings, and token arrays."""
    raw_email = "user@test.org"
    raw_secret = "ghp_1234567890abcdefghijklmnopqrstuvwxyz"

    # 1. Single string input
    payload_single = {
        "model": "text-embedding-3-small",
        "input": f"Search document for {raw_email}",
    }
    assert hook.redact_payload(payload_single, call_type="embedding") is True
    assert payload_single["input"] == f"Search document for {REDACTED_PII}"

    # 2. List of strings input
    payload_list = {
        "model": "text-embedding-3-small",
        "input": [
            f"Author: {raw_email}",
            f"Token: {raw_secret}",
            "Clean content chunk",
        ],
    }
    assert hook.redact_payload(payload_list, call_type="embedding") is True
    assert payload_list["input"][0] == f"Author: {REDACTED_PII}"
    assert payload_list["input"][1] == f"Token: {REDACTED_SECRET}"
    assert payload_list["input"][2] == "Clean content chunk"


def test_embedding_integer_tokens_passthrough(hook):
    """Test that integer token arrays pass through without modification or error."""
    token_input = [[101, 2054, 2003, 102], [101, 3055, 102]]
    payload = {
        "model": "text-embedding-3-small",
        "input": token_input,
    }
    assert hook.redact_payload(payload, call_type="embedding") is False
    assert payload["input"] == token_input


@pytest.mark.asyncio
async def test_async_pre_call_hook_success():
    """Test async_pre_call_hook executes redaction and budget check successfully."""
    raw_secret = "ghp_1234567890abcdefghijklmnopqrstuvwxyz"
    payload = {
        "model": "claude-3-5-sonnet-20240620",
        "messages": [{"role": "user", "content": f"My secret: {raw_secret}"}],
        "metadata": {
            "org_id": "org_123",
            "repo_id": "repo_456",
            "issue_id": "issue_789",
        },
    }

    result = await proxy_handler_instance.async_pre_call_hook(
        user_api_key_dict=None,
        cache=None,
        data=payload,
        call_type="completion",
    )

    assert result is payload
    assert payload["messages"][0]["content"] == f"My secret: {REDACTED_SECRET}"


def test_clean_payload_no_alteration(hook, caplog):
    """Test that clean payloads are not altered and do not emit redaction security logs."""
    clean_text = "What is the capital of France?"
    payload = {
        "model": "gemini-1.5-pro",
        "messages": [{"role": "user", "content": clean_text}],
    }

    with caplog.at_level(logging.INFO):
        altered = hook.redact_payload(payload, call_type="completion")

    assert altered is False
    assert payload["messages"][0]["content"] == clean_text
    assert "[SECURITY] Redaction applied" not in caplog.text


def test_extract_request_metadata():
    """Test metadata extraction from standard payload, litellm_metadata, and kwargs."""
    # 1. Standard payload metadata
    data_standard = {
        "metadata": {
            "run_id": "run_123",
            "org_id": "org_abc",
            "repo_id": "repo_def",
            "issue_id": "issue_ghi",
        }
    }
    extracted = extract_request_metadata(data=data_standard)
    assert extracted["run_id"] == "run_123"
    assert extracted["org_id"] == "org_abc"
    assert extracted["repo_id"] == "repo_def"
    assert extracted["issue_id"] == "issue_ghi"

    # 2. Litellm_metadata key in data
    data_litellm = {"litellm_metadata": {"org_id": "org_custom"}}
    extracted_litellm = extract_request_metadata(data=data_litellm)
    assert extracted_litellm["org_id"] == "org_custom"

    # 3. Kwargs extraction
    kwargs = {"litellm_params": {"metadata": {"repo_id": "repo_kw"}}}
    extracted_kw = extract_request_metadata(kwargs=kwargs)
    assert extracted_kw["repo_id"] == "repo_kw"

    # 4. Safe None handling (no TypeError)
    assert extract_request_metadata(data=None, kwargs=None) == {}


def test_missing_metadata_logs_warning(caplog):
    """Test that missing metadata safely fails open and logs a warning."""
    with caplog.at_level(logging.WARNING):
        meta = extract_request_metadata(data={}, kwargs={})

    assert meta == {}
    assert "Request missing budget/cost context metadata" in caplog.text


@pytest.mark.asyncio
async def test_check_budget_cap_simulation():
    """Test stubbed budget cap validation logic with simulation flags."""
    # 1. Normal metadata passes
    assert await check_budget_cap({"org_id": "org_1", "repo_id": "repo_1"}) is True

    # 2. None / empty metadata passes
    assert await check_budget_cap(None) is True
    assert await check_budget_cap({}) is True

    # 3. simulate_budget_exceeded boolean True triggers rejection
    assert await check_budget_cap({"simulate_budget_exceeded": True}) is False

    # 4. simulate_budget_exceeded string 'true' triggers rejection
    assert await check_budget_cap({"simulate_budget_exceeded": "true"}) is False
    assert await check_budget_cap({"simulate_budget_exceeded": "True"}) is False

    # 5. simulate_budget_exceeded False passes
    assert await check_budget_cap({"simulate_budget_exceeded": False}) is True
    assert await check_budget_cap({"simulate_budget_exceeded": "false"}) is True


@pytest.mark.asyncio
async def test_check_budget_cap_mock_database(monkeypatch):
    """Test check_budget_cap database querying with mock asyncpg pool."""
    import uuid
    from decimal import Decimal

    test_org_id = str(uuid.uuid4())
    test_repo_id = str(uuid.uuid4())

    mock_rows = []

    class MockConn:
        async def fetch(self, query, *args):
            return mock_rows

    class MockPoolAcquireContext:
        async def __aenter__(self):
            return MockConn()

        async def __aexit__(self, exc_type, exc_val, exc_tb):
            pass

    class MockPool:
        def acquire(self):
            return MockPoolAcquireContext()

    async def mock_get_db_pool():
        return MockPool()

    monkeypatch.setattr("infra.litellm_hooks.get_db_pool", mock_get_db_pool)

    # 1. No caps in DB -> returns True
    mock_rows = []
    assert await check_budget_cap({"org_id": test_org_id, "repo_id": test_repo_id}) is True

    # 2. Spend within budget -> returns True
    mock_rows = [
        {
            "cap_type": "per_repo_monthly",
            "cap_amount": Decimal("10.00"),
            "current_spend": Decimal("4.500000"),
        }
    ]
    assert await check_budget_cap({"org_id": test_org_id, "repo_id": test_repo_id}) is True

    # 3. Spend exceeds budget -> returns False
    mock_rows = [
        {
            "cap_type": "per_repo_monthly",
            "cap_amount": Decimal("5.00"),
            "current_spend": Decimal("5.010000"),
        }
    ]
    assert await check_budget_cap({"org_id": test_org_id, "repo_id": test_repo_id}) is False


@pytest.mark.asyncio
async def test_async_pre_call_hook_blocks_when_budget_exceeded():
    """Test that simulate_budget_exceeded causes immediate pre-call rejection."""
    payload = {
        "model": "gpt-4o",
        "messages": [{"role": "user", "content": "Run analysis"}],
        "metadata": {
            "org_id": "org_blocked",
            "repo_id": "repo_blocked",
            "issue_id": "issue_blocked",
            "simulate_budget_exceeded": True,
        },
    }

    with pytest.raises(BudgetLimitExceededException) as exc_info:
        await proxy_handler_instance.async_pre_call_hook(
            user_api_key_dict=None,
            cache=None,
            data=payload,
            call_type="completion",
        )

    assert exc_info.value.status_code == 400
    assert "Budget limit exceeded for run" in str(exc_info.value)
    assert "org_blocked" in str(exc_info.value)
    # litellm's internal error logging reads .entity_type; its absence would
    # raise AttributeError during the call and mask the real budget denial.
    assert exc_info.value.entity_type == "org"


@pytest.mark.asyncio
async def test_budget_exception_defaults_to_general_entity_type():
    """Regression: BudgetLimitExceededException must expose .entity_type (Task 14)."""
    exc = BudgetLimitExceededException()
    assert exc.entity_type == "general"
    assert exc.current_cost == 0.0
    assert exc.max_budget == 0.0


@pytest.mark.asyncio
async def test_async_pre_call_hook_redacts_before_budget_check():
    """Test that redaction is applied even on requests that pass budget check."""
    raw_secret = "ghp_1234567890abcdefghijklmnopqrstuvwxyz"
    payload = {
        "model": "gpt-4o",
        "messages": [{"role": "user", "content": f"Secret: {raw_secret}"}],
        "metadata": {
            "org_id": "org_ok",
            "simulate_budget_exceeded": False,
        },
    }

    result = await proxy_handler_instance.async_pre_call_hook(
        data=payload,
        call_type="completion",
    )

    assert result is payload
    assert REDACTED_SECRET in payload["messages"][0]["content"]
    assert raw_secret not in payload["messages"][0]["content"]


def test_extract_token_usage_variations():
    """Test extract_token_usage with various response object types and kwargs."""

    # 1. Mock Usage object with attributes
    class MockUsage:
        prompt_tokens = 120
        completion_tokens = 45
        total_tokens = 165

    class MockResponse:
        usage = MockUsage()

    usage = extract_token_usage(response_obj=MockResponse())
    assert usage["prompt_tokens"] == 120
    assert usage["completion_tokens"] == 45
    assert usage["total_tokens"] == 165

    # 2. Dictionary usage structure
    dict_response = {
        "usage": {
            "prompt_tokens": 50,
            "completion_tokens": 25,
            "total_tokens": 75,
        }
    }
    usage_dict = extract_token_usage(response_obj=dict_response)
    assert usage_dict["prompt_tokens"] == 50
    assert usage_dict["completion_tokens"] == 25
    assert usage_dict["total_tokens"] == 75

    # 3. Fallback to kwargs response_usage
    kwargs = {
        "response_usage": {
            "prompt_tokens": 10,
            "completion_tokens": 5,
        }
    }
    usage_kw = extract_token_usage(response_obj=None, kwargs=kwargs)
    assert usage_kw["prompt_tokens"] == 10
    assert usage_kw["completion_tokens"] == 5
    assert usage_kw["total_tokens"] == 15  # Auto-computed

    # 4. None response and None kwargs
    usage_empty = extract_token_usage(response_obj=None, kwargs=None)
    assert usage_empty == {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}


def test_record_cost_delta_output(caplog):
    """Test record_cost_delta logs and formats structured line."""
    metadata = {
        "run_id": "run_999",
        "org_id": "org_abc",
        "repo_id": "repo_def",
        "issue_id": "issue_123",
    }
    usage = {"prompt_tokens": 100, "completion_tokens": 50, "total_tokens": 150}

    with caplog.at_level(logging.INFO):
        line = record_cost_delta(
            metadata=metadata,
            cost_delta=0.003456,
            usage=usage,
            model="claude-3-5-sonnet-20240620",
        )

    expected = (
        "COST_TRACK: run_id=run_999 org_id=org_abc repo_id=repo_def issue_id=issue_123 "
        "model=claude-3-5-sonnet-20240620 prompt_tokens=100 completion_tokens=50 "
        "total_tokens=150 cost=$0.003456"
    )
    assert line == expected
    assert expected in caplog.text


@pytest.mark.asyncio
async def test_async_success_hook_standard(caplog):
    """Test async_success_hook extracts native cost and records structured ledger log."""
    kwargs = {
        "model": "gpt-4o",
        "response_cost": 0.0045,
        "litellm_params": {
            "metadata": {
                "run_id": "run_test_success",
                "org_id": "org_test",
                "repo_id": "repo_test",
                "issue_id": "issue_test",
            }
        },
    }

    response_obj = {
        "model": "gpt-4o",
        "usage": {
            "prompt_tokens": 200,
            "completion_tokens": 80,
            "total_tokens": 280,
        },
    }

    with caplog.at_level(logging.INFO):
        await proxy_handler_instance.async_success_hook(
            kwargs=kwargs,
            response_obj=response_obj,
        )

    assert "COST_TRACK: run_id=run_test_success" in caplog.text
    assert "model=gpt-4o" in caplog.text
    assert "prompt_tokens=200 completion_tokens=80 total_tokens=280" in caplog.text
    assert "cost=$0.004500" in caplog.text


@pytest.mark.asyncio
async def test_async_success_hook_cached_zero_cost(caplog):
    """Test async_success_hook handles None response_cost / cached responses without crashing."""
    kwargs = {
        "model": "gemini-1.5-pro",
        "response_cost": None,  # e.g. cache hit
        "litellm_params": {"metadata": {}},
    }

    with caplog.at_level(logging.INFO):
        await proxy_handler_instance.async_success_hook(
            kwargs=kwargs,
            response_obj=None,
        )

    assert "COST_TRACK:" in caplog.text
    assert "cost=$0.000000" in caplog.text


@pytest.mark.asyncio
async def test_async_success_hook_exception_safety(monkeypatch, caplog):
    """Test that unexpected exceptions inside the hook never crash the caller."""

    def broken_record(*args, **kwargs):
        raise RuntimeError("Unexpected DB or logging failure")

    monkeypatch.setattr("infra.litellm_hooks.record_cost_delta", broken_record)

    with caplog.at_level(logging.ERROR):
        # Should not raise exception
        await proxy_handler_instance.async_success_hook(
            kwargs={"model": "gpt-4o"},
            response_obj=None,
        )

    assert "ERROR: [COST_TRACK] Exception in async_success_hook" in caplog.text


@pytest.mark.asyncio
async def test_record_agent_event_log_db_validation_and_safety():
    """Test validation checks on record_agent_event_log_db."""
    # 1. Empty run_id
    assert await record_agent_event_log_db("", "LLM_CALL", "Test", 0.001) is False

    # 2. Non-UUID run_id
    assert await record_agent_event_log_db("not-a-uuid", "LLM_CALL", "Test", 0.001) is False

    # 3. None DB pool fallback
    import uuid

    valid_uuid = str(uuid.uuid4())
    import infra.litellm_hooks as hooks_module

    async def mock_none_pool():
        return None

    original_get_pool = hooks_module.get_db_pool
    try:
        hooks_module.get_db_pool = mock_none_pool  # type: ignore[assignment]
        # When pool is None, returns False safely without error
        assert await record_agent_event_log_db(valid_uuid, "LLM_CALL", "Test", 0.001) is False
    finally:
        hooks_module.get_db_pool = original_get_pool


@pytest.mark.asyncio
async def test_record_agent_event_log_db_mock_success(monkeypatch):
    """Test record_agent_event_log_db query execution with mock asyncpg pool."""
    import uuid

    test_run_id = str(uuid.uuid4())
    test_actor_id = str(uuid.uuid4())

    executed_calls = []

    class MockConn:
        async def fetchrow(self, query, *args):
            executed_calls.append({"query": query, "args": args})
            row = {
                "id": uuid.uuid4(),
                "run_id": uuid.UUID(test_run_id),
                "org_id": None,
                "repo_id": None,
                "timestamp": __import__("datetime").datetime.now(
                    __import__("datetime").timezone.utc
                ),
                "event_type": "LLM_CALL",
                "summary_text": "LLM call gpt-4o: 100 tokens, cost $0.002500",
                "actor_id": uuid.UUID(test_actor_id),
                "cost_delta": 0.0025,
            }
            return {k: row[k] for k in row}

    class MockPoolAcquireContext:
        async def __aenter__(self):
            return MockConn()

        async def __aexit__(self, exc_type, exc_val, exc_tb):
            pass

    class MockPool:
        def acquire(self):
            return MockPoolAcquireContext()

    async def mock_get_db_pool():
        return MockPool()

    monkeypatch.setattr("infra.litellm_hooks.get_db_pool", mock_get_db_pool)

    success = await record_agent_event_log_db(
        run_id=test_run_id,
        event_type="LLM_CALL",
        summary_text="LLM call gpt-4o: 100 tokens, cost $0.002500",
        cost_delta=0.0025,
        actor_id=test_actor_id,
    )

    assert success is True
    assert len(executed_calls) == 1
    assert "INSERT INTO agent_event_logs" in executed_calls[0]["query"]
    assert executed_calls[0]["args"][0] == uuid.UUID(test_run_id)
    assert executed_calls[0]["args"][1] is None  # org_id
    assert executed_calls[0]["args"][2] is None  # repo_id
    assert executed_calls[0]["args"][3] == "LLM_CALL"
    assert executed_calls[0]["args"][4] == "LLM call gpt-4o: 100 tokens, cost $0.002500"
    assert executed_calls[0]["args"][5] == uuid.UUID(test_actor_id)


@pytest.mark.asyncio
async def test_async_success_hook_invokes_db_persistence(monkeypatch):
    """Test async_success_hook delegates to record_agent_event_log_db."""
    import uuid

    test_run_id = str(uuid.uuid4())
    test_actor_id = str(uuid.uuid4())
    db_calls = []

    async def mock_record_db(
        run_id, event_type, summary_text, cost_delta, actor_id=None, org_id=None, repo_id=None
    ):
        db_calls.append(
            {
                "run_id": run_id,
                "event_type": event_type,
                "summary_text": summary_text,
                "cost_delta": cost_delta,
                "actor_id": actor_id,
                "org_id": org_id,
                "repo_id": repo_id,
            }
        )
        return True

    monkeypatch.setattr("infra.litellm_hooks.record_agent_event_log_db", mock_record_db)
    # record_cost_db must be mocked too — an unpached real call would touch the
    # DB pool from a non-live test and contaminate later live-postgres tests.
    monkeypatch.setattr("infra.litellm_hooks.record_cost_db", async_mock_noop)

    kwargs = {
        "model": "claude-3-5-sonnet-20240620",
        "response_cost": 0.006450,
        "litellm_params": {
            "metadata": {
                "run_id": test_run_id,
                "actor_id": test_actor_id,
            }
        },
    }

    response_obj = {
        "model": "claude-3-5-sonnet-20240620",
        "usage": {
            "prompt_tokens": 150,
            "completion_tokens": 75,
            "total_tokens": 225,
        },
    }

    await proxy_handler_instance.async_success_hook(
        kwargs=kwargs,
        response_obj=response_obj,
    )

    assert len(db_calls) == 1
    assert db_calls[0]["run_id"] == test_run_id
    assert db_calls[0]["actor_id"] == test_actor_id
    assert db_calls[0]["event_type"] == "LLM_CALL"
    assert db_calls[0]["cost_delta"] == 0.00645
    assert (
        "LLM call claude-3-5-sonnet-20240620: 150 prompt tokens, "
        "75 completion tokens, cost $0.006450"
    ) in db_calls[0]["summary_text"]


@pytest.mark.asyncio
async def test_async_success_hook_live_postgres_insertion():
    """Live PostgreSQL test: inserts hierarchy, calls hook, queries agent_event_logs."""
    pool = await get_db_pool()
    if pool is None:
        pytest.skip("PostgreSQL database is not reachable")

    import time

    ts = int(time.time() * 1000)

    try:
        async with pool.acquire() as conn:
            # 1. Create org, repo, user, issue, run
            org_id = await conn.fetchval(
                "INSERT INTO orgs (name, slug) VALUES ($1, $2) RETURNING id",
                "Hook Test Org",
                f"hook-test-org-{ts}",
            )
            repo_id = await conn.fetchval(
                """
                INSERT INTO repos (org_id, github_repo_id, full_name, default_branch)
                VALUES ($1, $2, $3, $4) RETURNING id
                """,
                org_id,
                f"gh-hook-repo-{ts}",
                "devorbyx/hook-repo",
                "main",
            )
            user_id = await conn.fetchval(
                """
                INSERT INTO users (github_id, github_username, email)
                VALUES ($1, $2, $3) RETURNING id
                """,
                f"gh-hook-user-{ts}",
                "hook_user",
                "hook@devorbyx.io",
            )
            issue_id = await conn.fetchval(
                """
                INSERT INTO issues (
                    repo_id, github_issue_id, github_issue_number, title, author_github_username
                ) VALUES ($1, $2, $3, $4, $5) RETURNING id
                """,
                repo_id,
                f"gh-hook-issue-{ts}",
                1,
                "Hook issue",
                "hook_user",
            )
            run_id = await conn.fetchval(
                """
                INSERT INTO runs (repo_id, issue_id, triggered_by_user_id)
                VALUES ($1, $2, $3) RETURNING id
                """,
                repo_id,
                issue_id,
                user_id,
            )

        # 2. Invoke async_success_hook with live run_id
        kwargs = {
            "model": "gpt-4o",
            "response_cost": 0.003125,
            "litellm_params": {
                "metadata": {
                    "run_id": str(run_id),
                    "actor_id": str(user_id),
                }
            },
        }
        response_obj = {
            "model": "gpt-4o",
            "usage": {"prompt_tokens": 120, "completion_tokens": 40, "total_tokens": 160},
        }

        await proxy_handler_instance.async_success_hook(
            kwargs=kwargs,
            response_obj=response_obj,
        )

        # 3. Query agent_event_logs directly from PostgreSQL
        async with pool.acquire() as conn:
            rows = await conn.fetch(
                "SELECT * FROM agent_event_logs WHERE run_id = $1 ORDER BY timestamp ASC",
                run_id,
            )

            assert len(rows) == 1
            row = rows[0]
            assert row["run_id"] == run_id
            assert row["actor_id"] == user_id
            assert row["event_type"] == "LLM_CALL"
            assert float(row["cost_delta"]) == 0.003125
            assert "LLM call gpt-4o: 120 prompt tokens, 40 completion tokens" in row["summary_text"]
            assert row["timestamp"] is not None

            # 4. Clean up org (cascades deletion)
            await conn.execute("DELETE FROM orgs WHERE id = $1", org_id)
            await conn.execute("DELETE FROM users WHERE id = $1", user_id)

    finally:
        await close_db_pool()


@pytest.mark.asyncio
async def test_record_cost_db_live_postgres_increments_spend():
    """Live PostgreSQL test: Task 15 — record_cost_db increments counters."""
    pool = await get_db_pool()
    if pool is None:
        pytest.skip("PostgreSQL database is not reachable")

    import time
    from decimal import Decimal

    ts = int(time.time() * 1000)

    try:
        async with pool.acquire() as conn:
            org_id = await conn.fetchval(
                "INSERT INTO orgs (name, slug) VALUES ($1, $2) RETURNING id",
                "Spend Test Org",
                f"spend-test-org-{ts}",
            )
            repo_id = await conn.fetchval(
                """
                INSERT INTO repos (org_id, github_repo_id, full_name, default_branch)
                VALUES ($1, $2, $3, $4) RETURNING id
                """,
                org_id,
                f"gh-spend-repo-{ts}",
                "devorbyx/spend-repo",
                "main",
            )
            user_id = await conn.fetchval(
                """
                INSERT INTO users (github_id, github_username, email)
                VALUES ($1, $2, $3) RETURNING id
                """,
                f"gh-spend-user-{ts}",
                "spend_user",
                "spend@devorbyx.io",
            )
            issue_id = await conn.fetchval(
                """
                INSERT INTO issues (
                    repo_id, github_issue_id, github_issue_number, title, author_github_username
                ) VALUES ($1, $2, $3, $4, $5) RETURNING id
                """,
                repo_id,
                f"gh-spend-issue-{ts}",
                1,
                "Spend issue",
                "spend_user",
            )
            run_id = await conn.fetchval(
                """
                INSERT INTO runs (repo_id, issue_id, triggered_by_user_id)
                VALUES ($1, $2, $3) RETURNING id
                """,
                repo_id,
                issue_id,
                user_id,
            )
            cap_id = await conn.fetchval(
                """
                INSERT INTO budget_caps (
                    org_id, repo_id, cap_type, cap_amount, current_spend, created_by_user_id
                ) VALUES ($1, $2, 'per_repo_monthly', $3, $4, $5) RETURNING id
                """,
                org_id,
                repo_id,
                Decimal("100.00"),
                Decimal("0.000000"),
                user_id,
            )

            # Invoke the Task 15 hook with a known cost delta.
            result = await record_cost_db(
                metadata={
                    "run_id": str(run_id),
                    "org_id": str(org_id),
                    "repo_id": str(repo_id),
                },
                cost_delta=0.003125,
            )
            assert result is True

            run_cost = await conn.fetchval("SELECT total_cost FROM runs WHERE id = $1", run_id)
            assert float(run_cost) == 0.003125

            spend = await conn.fetchval(
                "SELECT current_spend FROM budget_caps WHERE id = $1", cap_id
            )
            assert float(spend) == 0.003125

            # Increment again to confirm accumulation, not overwrite.
            await record_cost_db(
                metadata={"run_id": str(run_id), "org_id": str(org_id), "repo_id": str(repo_id)},
                cost_delta=0.000375,
            )
            run_cost = await conn.fetchval("SELECT total_cost FROM runs WHERE id = $1", run_id)
            assert float(run_cost) == 0.0035

            # 4. Clean up (cascade)
            await conn.execute("DELETE FROM orgs WHERE id = $1", org_id)
            await conn.execute("DELETE FROM users WHERE id = $1", user_id)

    finally:
        await close_db_pool()


@pytest.mark.asyncio
async def test_record_cost_db_noop_on_invalid_input():
    """Task 15: record_cost_db is a no-op without parseable ids or non-positive cost."""
    assert await record_cost_db(metadata={}, cost_delta=0.0) is False
    assert await record_cost_db(metadata={"run_id": "not-a-uuid"}, cost_delta=1.0) is False
    assert await record_cost_db(metadata=None, cost_delta=1.0) is False


@pytest.mark.asyncio
async def test_async_pre_call_hook_live_postgres_budget_enforcement():
    """Live PostgreSQL test: validates hard budget cap enforcement via check_budget_cap."""
    pool = await get_db_pool()
    if pool is None:
        pytest.skip("PostgreSQL database is not reachable")

    import time
    from decimal import Decimal

    ts = int(time.time() * 1000)

    try:
        async with pool.acquire() as conn:
            # 1. Create org, repo, user
            org_id = await conn.fetchval(
                "INSERT INTO orgs (name, slug) VALUES ($1, $2) RETURNING id",
                "Budget Test Org",
                f"budget-test-org-{ts}",
            )
            repo_id = await conn.fetchval(
                """
                INSERT INTO repos (org_id, github_repo_id, full_name, default_branch)
                VALUES ($1, $2, $3, $4) RETURNING id
                """,
                org_id,
                f"gh-budget-repo-{ts}",
                "devorbyx/budget-repo",
                "main",
            )
            user_id = await conn.fetchval(
                """
                INSERT INTO users (github_id, github_username, email)
                VALUES ($1, $2, $3) RETURNING id
                """,
                f"gh-budget-user-{ts}",
                "budget_user",
                "budget@devorbyx.io",
            )

            # 2. Insert budget cap with cap_amount=5.00, current_spend=5.01 (EXCEEDED)
            cap_id = await conn.fetchval(
                """
                INSERT INTO budget_caps (
                    org_id, repo_id, cap_type, cap_amount, current_spend, created_by_user_id
                ) VALUES ($1, $2, 'per_repo_monthly', $3, $4, $5) RETURNING id
                """,
                org_id,
                repo_id,
                Decimal("5.00"),
                Decimal("5.010000"),
                user_id,
            )
            assert cap_id is not None

        # 3. Verify check_budget_cap returns False
        meta = {"org_id": str(org_id), "repo_id": str(repo_id)}
        assert await check_budget_cap(meta) is False

        # 4. Verify async_pre_call_hook immediately raises BudgetLimitExceededException
        payload = {
            "model": "gpt-4o",
            "messages": [{"role": "user", "content": "Write a feature"}],
            "metadata": meta,
        }

        with pytest.raises(BudgetLimitExceededException) as exc_info:
            await proxy_handler_instance.async_pre_call_hook(
                data=payload,
                call_type="completion",
            )

        assert exc_info.value.status_code == 400
        assert "Budget limit exceeded" in str(exc_info.value)
        assert str(org_id) in str(exc_info.value)

        # 5. Update spend to within budget: current_spend=2.50
        async with pool.acquire() as conn:
            await conn.execute(
                "UPDATE budget_caps SET current_spend = $1 WHERE id = $2",
                Decimal("2.500000"),
                cap_id,
            )

        assert await check_budget_cap(meta) is True

        # Pre-call hook should now pass through cleanly
        res = await proxy_handler_instance.async_pre_call_hook(
            data=payload,
            call_type="completion",
        )
        assert res is payload

        # 6. Test org-wide cap (repo_id IS NULL)
        async with pool.acquire() as conn:
            await conn.execute(
                """
                INSERT INTO budget_caps (
                    org_id, repo_id, cap_type, cap_amount, current_spend, created_by_user_id
                ) VALUES ($1, NULL, 'per_org_monthly', $2, $3, $4)
                """,
                org_id,
                Decimal("100.00"),
                Decimal("100.500000"),
                user_id,
            )

        # Org-level check should now trigger budget exceeded
        org_only_meta = {"org_id": str(org_id)}
        assert await check_budget_cap(org_only_meta) is False

        # 7. Clean up org (cascades deletion across budget_caps and repos)
        async with pool.acquire() as conn:
            await conn.execute("DELETE FROM orgs WHERE id = $1", org_id)
            await conn.execute("DELETE FROM users WHERE id = $1", user_id)

    finally:
        await close_db_pool()
