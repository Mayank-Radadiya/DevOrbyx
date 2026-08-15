"""LiteLLM Proxy Custom Hook: Secret Redaction and Budget Cap Validation.

Intercepts all outbound prompt and embedding payloads before they leave the
local network, ensuring:
1. Hardcoded secrets, API keys, credentials, and PII are sanitized.
2. The run has not exceeded its allocated budget cap before incurring provider costs.
"""

import logging
from typing import Any, Final

# Try importing LiteLLM CustomLogger if available in runtime environment
try:
    from litellm.integrations.custom_logger import CustomLogger
except ImportError:  # pragma: no cover

    class CustomLogger:  # type: ignore[no-redef]
        """Fallback base class when litellm package is not directly installed."""


# Try importing LiteLLM native exceptions / FastAPI HTTPException
try:
    from litellm.exceptions import BudgetExceededError
except ImportError:  # pragma: no cover

    class BudgetExceededError(Exception):  # type: ignore[no-redef]
        """Fallback exception when litellm is not installed."""


try:
    from fastapi import HTTPException
except ImportError:  # pragma: no cover

    class HTTPException(Exception):  # type: ignore[no-redef]
        """Fallback HTTPException when fastapi is not installed."""

        def __init__(self, status_code: int = 400, detail: str = "") -> None:
            super().__init__(detail)
            self.status_code = status_code
            self.detail = detail


class BudgetLimitExceededException(HTTPException, BudgetExceededError):
    """Exception raised when an LLM request exceeds its allocated budget cap."""

    def __init__(
        self,
        detail: str = "Budget limit exceeded for run",
        status_code: int = 400,
        current_cost: float = 0.0,
        max_budget: float = 0.0,
    ) -> None:
        super().__init__(status_code=status_code, detail=detail)
        self.current_cost = current_cost
        self.max_budget = max_budget
        self.message = detail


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

logger = logging.getLogger("litellm.hooks")


def extract_request_metadata(
    data: dict[str, Any] | None = None,
    kwargs: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Extracts metadata dictionary from request payload or kwargs.

    Checks standard OpenAI payload 'metadata', 'litellm_metadata', and kwargs.
    Safely handles None inputs without raising TypeErrors.
    """
    metadata: dict[str, Any] = {}

    if isinstance(data, dict):
        if isinstance(data.get("metadata"), dict):
            metadata.update(data["metadata"])
        if isinstance(data.get("litellm_metadata"), dict):
            metadata.update(data["litellm_metadata"])

    if isinstance(kwargs, dict):
        if isinstance(kwargs.get("metadata"), dict):
            metadata.update(kwargs["metadata"])
        litellm_params = kwargs.get("litellm_params")
        if isinstance(litellm_params, dict) and isinstance(litellm_params.get("metadata"), dict):
            metadata.update(litellm_params["metadata"])
        if isinstance(kwargs.get("litellm_metadata"), dict):
            metadata.update(kwargs["litellm_metadata"])

    # Validate presence of context IDs
    org_id = metadata.get("org_id")
    repo_id = metadata.get("repo_id")
    issue_id = metadata.get("issue_id")

    if not metadata or not (org_id or repo_id or issue_id):
        logger.warning(
            "WARN: Request missing budget context metadata (org_id: %s, repo_id: %s, issue_id: %s)",
            org_id,
            repo_id,
            issue_id,
        )

    return metadata


def check_budget_cap(metadata: dict[str, Any] | None) -> bool:
    """Checks whether the requested run has exceeded its allocated budget cap.

    Currently stubbed for Task 14:
    - If metadata has 'simulate_budget_exceeded': True (or 'true'), returns False (budget exceeded).
    - Otherwise returns True (pass-through).
    Database checks against Postgres budget_caps table will be added in Task 28.
    """
    if not isinstance(metadata, dict):
        return True

    simulate_exceeded = metadata.get("simulate_budget_exceeded")
    if simulate_exceeded is True or (
        isinstance(simulate_exceeded, str) and simulate_exceeded.strip().lower() == "true"
    ):
        logger.info(
            "INFO: [BUDGET] Simulated budget exceeded triggered for metadata: %s",
            metadata,
        )
        return False

    return True


class SecretRedactionHook(CustomLogger):
    """LiteLLM proxy pre-call hook that redacts secrets/PII and validates budget caps."""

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
        if (
            "messages" in data
            and isinstance(data["messages"], list)
            and self._redact_messages(data["messages"])
        ):
            altered = True

        # 2. Text completion prompt
        if "prompt" in data and self._redact_prompt(data):
            altered = True

        # 3. Embeddings input
        if "input" in data and self._redact_input(data):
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
        """LiteLLM proxy pre-call hook invoked before outbound LLM requests.

        Executes:
        1. Sensitive secret and PII redaction on the request payload.
        2. Budget cap validation for the target run.
        """
        if not isinstance(data, dict):
            return data

        # Stage 1: Redaction of Secrets and PII
        self.redact_payload(data, call_type=call_type or "unknown")

        # Stage 2: Budget Cap Validation
        metadata = extract_request_metadata(data=data, kwargs=kwargs)
        if not check_budget_cap(metadata):
            org_id = metadata.get("org_id", "unknown")
            repo_id = metadata.get("repo_id", "unknown")
            issue_id = metadata.get("issue_id", "unknown")
            err_msg = (
                f"BudgetLimitExceededException: Budget limit exceeded for run "
                f"(org_id={org_id}, repo_id={repo_id}, issue_id={issue_id})"
            )
            logger.error("ERROR: [BUDGET] %s", err_msg)
            raise BudgetLimitExceededException(detail=err_msg)

        return data


# Instantiate singleton instance for LiteLLM proxy registration
proxy_handler_instance: Final = SecretRedactionHook()
redaction_hook: Final = proxy_handler_instance

__all__ = [
    "REDACTED_PII",
    "REDACTED_SECRET",
    "BudgetLimitExceededException",
    "SecretRedactionHook",
    "check_budget_cap",
    "extract_request_metadata",
    "proxy_handler_instance",
    "redaction_hook",
]
