"""LiteLLM Proxy Custom Hook: Secret and PII Redaction.

Intercepts all outbound prompt and embedding payloads before they leave the
local network, ensuring hardcoded secrets, API keys, credentials, and PII
are sanitized and replaced with redaction placeholders.
"""

import logging
from typing import Any, Final

# Try importing LiteLLM CustomLogger if available in runtime environment
try:
    from litellm.integrations.custom_logger import CustomLogger
except ImportError:  # pragma: no cover

    class CustomLogger:  # type: ignore[no-redef]
        """Fallback base class when litellm package is not directly installed."""

        pass


# Import scanner module (supports direct container path or package import)
try:
    from scanner import REDACTED_PII, REDACTED_SECRET, redact_sensitive_data
except ImportError:
    try:
        from app.security.scanner import (
            REDACTED_PII,
            REDACTED_SECRET,
            redact_sensitive_data,
        )
    except ImportError:  # pragma: no cover
        from security.scanner import (  # type: ignore[no-redef]
            REDACTED_PII,
            REDACTED_SECRET,
            redact_sensitive_data,
        )

logger = logging.getLogger("litellm.hooks.redaction")


class SecretRedactionHook(CustomLogger):
    """LiteLLM proxy pre-call hook that redacts secrets and PII from outgoing payloads."""

    def __init__(self) -> None:
        super().__init__()

    def _redact_text(self, text: str) -> tuple[str, bool]:
        """Redacts text using the scanner module and returns (redacted_text, was_altered)."""
        if not text or not isinstance(text, str):
            return text, False
        redacted = redact_sensitive_data(text)
        return redacted, (redacted != text)

    def _redact_messages(self, messages: list[Any]) -> bool:
        """Redacts messages list in-place (supports plain string and multimodal content blocks)."""
        altered = False
        for msg in messages:
            if not isinstance(msg, dict):
                continue

            content = msg.get("content")
            if isinstance(content, str):
                redacted, changed = self._redact_text(content)
                if changed:
                    msg["content"] = redacted
                    altered = True
            elif isinstance(content, list):
                # Multimodal content parts (e.g. [{"type": "text", "text": "..."}])
                for part in content:
                    if isinstance(part, dict) and "text" in part and isinstance(part["text"], str):
                        redacted, changed = self._redact_text(part["text"])
                        if changed:
                            part["text"] = redacted
                            altered = True
                    elif isinstance(part, str):
                        # Some legacy clients send list of string parts
                        idx = content.index(part)
                        redacted, changed = self._redact_text(part)
                        if changed:
                            content[idx] = redacted
                            altered = True
        return altered

    def _redact_prompt(self, data: dict[str, Any]) -> bool:
        """Redacts completion prompt in-place (supports str or list of str)."""
        altered = False
        prompt = data.get("prompt")
        if isinstance(prompt, str):
            redacted, changed = self._redact_text(prompt)
            if changed:
                data["prompt"] = redacted
                altered = True
        elif isinstance(prompt, list):
            new_prompts: list[Any] = []
            for item in prompt:
                if isinstance(item, str):
                    redacted, changed = self._redact_text(item)
                    if changed:
                        altered = True
                    new_prompts.append(redacted)
                else:
                    new_prompts.append(item)
            data["prompt"] = new_prompts
        return altered

    def _redact_input(self, data: dict[str, Any]) -> bool:
        """Redacts embedding input in-place (supports str or list of str)."""
        altered = False
        inp = data.get("input")
        if isinstance(inp, str):
            redacted, changed = self._redact_text(inp)
            if changed:
                data["input"] = redacted
                altered = True
        elif isinstance(inp, list):
            new_inputs: list[Any] = []
            for item in inp:
                if isinstance(item, str):
                    redacted, changed = self._redact_text(item)
                    if changed:
                        altered = True
                    new_inputs.append(redacted)
                else:
                    # Token integers or structured embedding objects
                    new_inputs.append(item)
            data["input"] = new_inputs
        return altered

    def redact_payload(self, data: dict[str, Any], call_type: str = "unknown") -> bool:
        """Inspects and redacts secrets/PII across messages, prompt, and input fields.

        Returns True if any content was altered, False otherwise.
        """
        if not isinstance(data, dict):
            return False

        altered = False

        # 1. Chat completions messages
        if "messages" in data and isinstance(data["messages"], list):
            if self._redact_messages(data["messages"]):
                altered = True

        # 2. Text completion prompt
        if "prompt" in data:
            if self._redact_prompt(data):
                altered = True

        # 3. Embeddings input
        if "input" in data:
            if self._redact_input(data):
                altered = True

        if altered:
            model = data.get("model", "unknown")
            log_msg = (
                f"INFO: [SECURITY] Redaction applied to outbound {call_type} "
                f"request payload (model: {model})"
            )
            print(log_msg, flush=True)
            logger.info(log_msg)

        return altered

    async def async_pre_call_hook(
        self,
        user_api_key_dict: Any = None,
        cache: Any = None,
        data: dict[str, Any] | None = None,
        call_type: str | None = None,
        **kwargs: Any,
    ) -> dict[str, Any] | None:
        """LiteLLM proxy pre-call hook invoked before outbound LLM requests."""
        if not isinstance(data, dict):
            return data

        self.redact_payload(data, call_type=call_type or "unknown")
        return data


# Instantiate singleton instance for LiteLLM proxy registration
proxy_handler_instance: Final = SecretRedactionHook()
redaction_hook: Final = proxy_handler_instance

__all__ = [
    "REDACTED_PII",
    "REDACTED_SECRET",
    "SecretRedactionHook",
    "proxy_handler_instance",
    "redaction_hook",
]
