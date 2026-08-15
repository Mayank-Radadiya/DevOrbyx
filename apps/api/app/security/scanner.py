"""Secret and Personally Identifiable Information (PII) scanner & redaction module.

Provides high-performance, stateless text scanning and redaction for prompt egress
and log governance across DevOrbyx.
"""

import math
import re
from collections import Counter
from dataclasses import dataclass
from enum import StrEnum

REDACTED_SECRET = "[REDACTED_SECRET]"
REDACTED_PII = "[REDACTED_PII]"


class SensitiveDataType(StrEnum):
    SECRET = "secret"
    PII = "pii"


@dataclass(frozen=True)
class ScanMatch:
    """Diagnostic match result for sensitive data discovery without exposing raw secret."""

    category: SensitiveDataType
    pattern_name: str
    start: int
    end: int


# -----------------------------------------------------------------------------
# 1. Precompiled Regular Expressions (Secrets)
# -----------------------------------------------------------------------------

# PEM Private Keys (RSA, EC, DSA, OpenSSH, Generic)
PEM_PRIVATE_KEY_REGEX = re.compile(
    r"-----BEGIN (?:[A-Z ]+)?PRIVATE KEY-----[\s\S]*?-----END (?:[A-Z ]+)?PRIVATE KEY-----",
    re.MULTILINE,
)

# Key-Value Assignment Patterns with quotes (e.g. password = "...", "api_key": "...")
ASSIGNMENT_QUOTED_REGEX = re.compile(
    r"""(?i)(["']?)\b(password|passwd|pwd|secret|api[_-]?key|apikey|access[_-]?token|auth[_-]?token|bearer[_-]?token|private[_-]?key|client[_-]?secret|jwt[_-]?secret)\b\1(\s*[:=]\s*)(["'])(.+?)\4"""
)

# Key-Value Assignment Patterns without quotes (e.g. password: mySecret, api_key=xyz)
ASSIGNMENT_UNQUOTED_REGEX = re.compile(
    r"""(?i)(["']?)\b(password|passwd|pwd|secret|api[_-]?key|apikey|access[_-]?token|auth[_-]?token|bearer[_-]?token|private[_-]?key|client[_-]?secret|jwt[_-]?secret)\b\1(\s*[:=]\s*)([^\s"'`,\}\]\)]+)"""
)

# AWS Access Key ID
AWS_ACCESS_KEY_REGEX = re.compile(r"\bAKIA[0-9A-Z]{16}\b")

# GitHub Tokens (PAT classic, OAuth, user, server, refresh, fine-grained PAT)
GITHUB_TOKEN_REGEX = re.compile(
    r"\b(?:(?:ghp|gho|ghu|ghs|ghr)_[0-9a-zA-Z]{36}|github_pat_[0-9a-zA-Z_]{22,255})\b"
)

# Stripe API Keys (Live and Test, Secret and Restricted)
STRIPE_KEY_REGEX = re.compile(r"\b[sr]k_(?:live|test)_[0-9a-zA-Z]{24,99}\b")

# Slack Tokens (bot, user, app, refresh)
SLACK_TOKEN_REGEX = re.compile(r"\bxox[baprs]-[0-9a-zA-Z-]{10,80}\b")

# OpenAI / Anthropic / Google AI API Keys
LLM_API_KEY_REGEX = re.compile(
    r"\b(?:sk-(?:proj-|none-)?[a-zA-Z0-9_-]{20,100}|sk-ant-[a-zA-Z0-9_-]{20,100}|AIza[0-9A-Za-z-_]{35})\b"
)

# Generic JWT Token (Header.Payload.Signature)
JWT_REGEX = re.compile(r"\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_.+/=-]{10,}\b")

# List of compiled standalone secret patterns
KNOWN_SECRET_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("pem_private_key", PEM_PRIVATE_KEY_REGEX),
    ("aws_access_key", AWS_ACCESS_KEY_REGEX),
    ("github_token", GITHUB_TOKEN_REGEX),
    ("stripe_key", STRIPE_KEY_REGEX),
    ("slack_token", SLACK_TOKEN_REGEX),
    ("llm_api_key", LLM_API_KEY_REGEX),
    ("jwt_token", JWT_REGEX),
]


# -----------------------------------------------------------------------------
# 2. Precompiled Regular Expressions (PII)
# -----------------------------------------------------------------------------

# Email Address
EMAIL_REGEX = re.compile(r"\b[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\.[a-zA-Z0-9-.]+\b")

# US Social Security Number (SSN: XXX-XX-XXXX)
SSN_REGEX = re.compile(r"\b\d{3}-\d{2}-\d{4}\b")

# Phone Numbers (International with + country code or standard US 10-digit formats)
PHONE_REGEX = re.compile(
    r"(?:\+(?:[0-9][ -.]?){6,14}[0-9]\b|"
    r"(?:(?:\b|\()(?:\+?1[-.\s]?)?\(?[2-9]\d{2}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b))"
)

KNOWN_PII_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("email", EMAIL_REGEX),
    ("ssn", SSN_REGEX),
    ("phone", PHONE_REGEX),
]


# -----------------------------------------------------------------------------
# 3. Shannon Entropy & False Positive Filters
# -----------------------------------------------------------------------------

# Standard UUID (8-4-4-4-12 hex)
UUID_REGEX = re.compile(
    r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"
)

# Hexadecimal Hash (Git SHA-1, SHA-256, MD5)
HEX_HASH_REGEX = re.compile(r"^[0-9a-fA-F]{32,64}$")

# Continuous alphanumeric candidate token for entropy checking
ENTROPY_CANDIDATE_REGEX = re.compile(r"\b[a-zA-Z0-9+/_-]{24,}={0,2}\b")


def calculate_shannon_entropy(data: str) -> float:
    """Calculate the Shannon entropy of a string (in bits per character).

    Shannon Entropy formula: H(X) = - sum(P(x) * log2(P(x)))
    Higher entropy indicates greater randomness/unpredictability.
    """
    if not data:
        return 0.0

    length = len(data)
    counts = Counter(data)
    entropy = 0.0

    for count in counts.values():
        probability = count / length
        entropy -= probability * math.log2(probability)

    return entropy


def is_safe_entropy_token(token: str) -> bool:
    """Check if a candidate token should be explicitly bypassed by entropy checks.

    Excludes standard UUIDs, Git commit hashes, common system identifiers,
    and already redacted placeholders.
    """
    if not token or len(token) < 24:
        return True

    if token in (REDACTED_SECRET, REDACTED_PII):
        return True

    # 1. Standard UUID
    if UUID_REGEX.match(token):
        return True

    # 2. Pure hexadecimal hashes (Git SHAs, checksums)
    if HEX_HASH_REGEX.match(token):
        return True

    # 3. Homogeneous / Repeated character strings (low real secret risk)
    unique_chars = len(set(token))
    if unique_chars < 6:
        return True

    return False


def _redact_high_entropy_tokens(text: str, entropy_threshold: float = 4.3) -> str:
    """Scan and redact candidate high-entropy tokens that exceed the entropy threshold."""

    def _replace_entropy_match(match: re.Match[str]) -> str:
        token = match.group(0)
        if is_safe_entropy_token(token):
            return token

        # Require a mix of character categories (e.g. upper + lower + digits)
        has_upper = any(c.isupper() for c in token)
        has_lower = any(c.islower() for c in token)
        has_digit = any(c.isdigit() for c in token)
        mixed_types = sum([has_upper, has_lower, has_digit])

        if mixed_types >= 2 and calculate_shannon_entropy(token) >= entropy_threshold:
            return REDACTED_SECRET

        return token

    return ENTROPY_CANDIDATE_REGEX.sub(_replace_entropy_match, text)


# -----------------------------------------------------------------------------
# 4. Primary Public Redaction & Scan APIs
# -----------------------------------------------------------------------------


def redact_sensitive_data(text: str) -> str:
    """Detect and redact all secrets and PII from the input string.

    Secrets are replaced with ``[REDACTED_SECRET]`` and PII is replaced with ``[REDACTED_PII]``.
    Surrounding formatting (quotes, brackets, assignment keys) is strictly preserved.

    Args:
        text: Raw text or code snippet to redact.

    Returns:
        Cleaned text with sensitive markers replaced.
    """
    if not text or not isinstance(text, str):
        return text

    redacted = text

    # 1. Redact PEM private key multi-line blocks
    redacted = PEM_PRIVATE_KEY_REGEX.sub(REDACTED_SECRET, redacted)

    # 2. Redact key-value quoted secret assignments (preserving quotes/structure)
    def _replace_quoted_assignment(match: re.Match[str]) -> str:
        quote_key = match.group(1)
        key_name = match.group(2)
        delimiter = match.group(3)
        quote_val = match.group(4)
        return f"{quote_key}{key_name}{quote_key}{delimiter}{quote_val}{REDACTED_SECRET}{quote_val}"

    redacted = ASSIGNMENT_QUOTED_REGEX.sub(_replace_quoted_assignment, redacted)

    # 3. Redact key-value unquoted secret assignments
    def _replace_unquoted_assignment(match: re.Match[str]) -> str:
        quote_key = match.group(1)
        key_name = match.group(2)
        delimiter = match.group(3)
        val = match.group(4)
        if val in (
            REDACTED_SECRET,
            REDACTED_PII,
            "null",
            "None",
            "true",
            "false",
            "undefined",
            "empty",
        ):
            return match.group(0)
        return f"{quote_key}{key_name}{quote_key}{delimiter}{REDACTED_SECRET}"

    redacted = ASSIGNMENT_UNQUOTED_REGEX.sub(_replace_unquoted_assignment, redacted)

    # 4. Redact known standalone secret patterns
    for name, pattern in KNOWN_SECRET_PATTERNS:
        if name == "pem_private_key":
            continue
        redacted = pattern.sub(REDACTED_SECRET, redacted)

    # 5. Redact PII patterns (Email, SSN, Phone)
    for _name, pattern in KNOWN_PII_PATTERNS:
        redacted = pattern.sub(REDACTED_PII, redacted)

    # 6. Redact remaining unstructured high-entropy secrets
    redacted = _redact_high_entropy_tokens(redacted)

    return redacted


def scan_sensitive_data(text: str) -> list[ScanMatch]:
    """Scan text and return metadata on detected sensitive items without exposing values.

    Args:
        text: Input text to analyze.

    Returns:
        List of ScanMatch instances containing pattern name and byte offsets.
    """
    if not text or not isinstance(text, str):
        return []

    matches: list[ScanMatch] = []

    # 1. Scan for known secret patterns
    for name, pattern in KNOWN_SECRET_PATTERNS:
        for m in pattern.finditer(text):
            matches.append(
                ScanMatch(
                    category=SensitiveDataType.SECRET,
                    pattern_name=name,
                    start=m.start(),
                    end=m.end(),
                )
            )

    # 2. Scan for PII patterns
    for name, pattern in KNOWN_PII_PATTERNS:
        for m in pattern.finditer(text):
            matches.append(
                ScanMatch(
                    category=SensitiveDataType.PII,
                    pattern_name=name,
                    start=m.start(),
                    end=m.end(),
                )
            )

    return matches
