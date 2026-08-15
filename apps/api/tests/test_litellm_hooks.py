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
    extract_request_metadata,
    extract_token_usage,
    proxy_handler_instance,
    record_cost_delta,
)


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


def test_check_budget_cap_stubbed():
    """Test stubbed budget cap validation logic."""
    # 1. Normal metadata passes
    assert check_budget_cap({"org_id": "org_1", "repo_id": "repo_1"}) is True

    # 2. None / empty metadata passes
    assert check_budget_cap(None) is True
    assert check_budget_cap({}) is True

    # 3. simulate_budget_exceeded boolean True triggers rejection
    assert check_budget_cap({"simulate_budget_exceeded": True}) is False

    # 4. simulate_budget_exceeded string 'true' triggers rejection
    assert check_budget_cap({"simulate_budget_exceeded": "true"}) is False
    assert check_budget_cap({"simulate_budget_exceeded": "True"}) is False

    # 5. simulate_budget_exceeded False passes
    assert check_budget_cap({"simulate_budget_exceeded": False}) is True
    assert check_budget_cap({"simulate_budget_exceeded": "false"}) is True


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
