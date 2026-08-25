"""Unit tests for regex_evaluator with ReDoS timeout protection (Task 132)."""

import pytest

from app.utils.regex_evaluator import (
    evaluate_file_against_custom_rules,
    evaluate_regex_with_timeout,
    matches_glob,
)


def test_matches_glob():
    # Wildcard
    assert matches_glob("src/main.py", "*") is True
    assert matches_glob("README.md", "*") is True

    # Extensions
    assert matches_glob("src/app/main.py", "*.py") is True
    assert matches_glob("src/app/main.ts", "*.py") is False
    assert matches_glob("README.md", "*.md") is True

    # Path patterns
    assert matches_glob("src/utils/auth.js", "src/**/*.js") is True
    assert matches_glob("packages/ui/button.tsx", "packages/**") is True
    assert matches_glob("tests/unit.test.ts", "tests/*") is True


def test_evaluate_regex_with_timeout_normal_matches():
    text = "import hashlib\n\nh = hashlib.md5(b'secret')\nprint(h.hexdigest())"
    pattern = r"hashlib\.md5\("

    matches = evaluate_regex_with_timeout(pattern, text, timeout_seconds=1.0)
    assert len(matches) == 1
    assert matches[0]["match"] == "hashlib.md5("
    assert matches[0]["line"] == 3


def test_evaluate_regex_with_timeout_no_match():
    text = "import hashlib\nh = hashlib.sha256(b'secret')"
    pattern = r"hashlib\.md5\("

    matches = evaluate_regex_with_timeout(pattern, text, timeout_seconds=1.0)
    assert len(matches) == 0


def test_evaluate_regex_with_timeout_redos_catastrophic_backtracking():
    """The ReDoS Timeout Test:

    Provides a known catastrophic backtracking regex (x+x+)+y and an input
    of 28 'x' characters with no trailing 'y'.
    Verifies that it raises TimeoutError within 1.5 seconds instead of hanging.
    """
    catastrophic_pattern = r"(x+x+)+y"
    evil_input = "x" * 28

    with pytest.raises(TimeoutError) as exc_info:
        evaluate_regex_with_timeout(
            pattern=catastrophic_pattern,
            text=evil_input,
            timeout_seconds=0.5,
        )

    assert "timed out" in str(exc_info.value).lower()


def test_evaluate_file_against_custom_rules():
    sample_py = (
        "import os\nimport hashlib\n\ndef hash_pass(p):\n    return hashlib.md5(p.encode())\n"
    )
    sample_js = "const md5 = require('crypto').createHash('md5');\n"

    rules = [
        {
            "id": "11111111-1111-1111-1111-111111111111",
            "name": "Ban MD5 Hashing",
            "description": "MD5 is cryptographically broken. Use SHA-256 or bcrypt instead.",
            "regex_pattern": r"hashlib\.md5\(",
            "file_glob": "*.py",
            "severity": "high",
            "is_active": True,
        },
        {
            "id": "22222222-2222-2222-2222-222222222222",
            "name": "Ban Insecure Eval",
            "description": "eval() allows arbitrary code execution.",
            "regex_pattern": r"\beval\(",
            "file_glob": "*.py",
            "severity": "critical",
            "is_active": True,
        },
        {
            "id": "33333333-3333-3333-3333-333333333333",
            "name": "Inactive Rule",
            "description": "Should not trigger",
            "regex_pattern": r"import",
            "file_glob": "*.py",
            "severity": "low",
            "is_active": False,
        },
    ]

    # Matching Python file
    py_findings = evaluate_file_against_custom_rules("services/auth.py", sample_py, rules)
    assert len(py_findings) == 1
    assert py_findings[0]["name"] == "Ban MD5 Hashing"
    assert py_findings[0]["line_number"] == 5
    assert py_findings[0]["severity"] == "high"

    # Non-matching glob file (.js vs *.py)
    js_findings = evaluate_file_against_custom_rules("services/auth.js", sample_js, rules)
    assert len(js_findings) == 0


def test_evaluate_file_against_custom_rules_handles_redos_gracefully():
    evil_text = "x" * 28
    rules = [
        {
            "id": "evil-1",
            "name": "Evil ReDoS Rule",
            "description": "Catastrophic regex",
            "regex_pattern": r"(x+x+)+y",
            "file_glob": "*.txt",
            "severity": "medium",
            "is_active": True,
        }
    ]

    # Does not crash or throw unhandled error, returns empty findings
    findings = evaluate_file_against_custom_rules("data.txt", evil_text, rules, timeout_seconds=0.5)
    assert findings == []
