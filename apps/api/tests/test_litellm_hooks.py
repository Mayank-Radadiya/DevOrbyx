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
    SecretRedactionHook,
    proxy_handler_instance,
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
async def test_async_pre_call_hook():
    """Test async_pre_call_hook method executed by LiteLLM proxy."""
    raw_secret = "ghp_1234567890abcdefghijklmnopqrstuvwxyz"
    payload = {
        "model": "claude-3-5-sonnet-20240620",
        "messages": [{"role": "user", "content": f"My secret: {raw_secret}"}],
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
