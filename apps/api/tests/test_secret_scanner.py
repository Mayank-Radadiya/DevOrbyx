"""Tests for the deterministic leaked-secret scanner (Epic 23, Task 130)."""

import pytest

from app.security.secret_scanner import (
    ENTROPY_THRESHOLD,
    MAX_DIFF_CHARS,
    SecretType,
    calculate_shannon_entropy,
    is_high_entropy_string,
    is_ignored_path,
    scan_diff,
    secret_hint,
)


class TestShannonEntropy:
    """The Entropy Threshold Test from the Task 130 spec."""

    def test_conversational_string_is_not_flagged(self):
        value = "This is just a regular error message"
        assert calculate_shannon_entropy(value) <= ENTROPY_THRESHOLD
        assert not is_high_entropy_string(value)

    def test_randomized_string_is_flagged(self):
        value = "Z3t6x9qP!aB2#mN8$vC5"
        # 20 distinct characters cap out at log2(20) ≈ 4.32 bits/char.
        assert calculate_shannon_entropy(value) > ENTROPY_THRESHOLD
        assert is_high_entropy_string(value)

    def test_push_example_high_entropy_assignment_is_flagged(self):
        value = "x_t8$9Vp!qL2#zM5@kR1"
        assert is_high_entropy_string(value)

    def test_short_strings_never_flagged(self):
        assert not is_high_entropy_string("Z3t6x9qP!")

    def test_empty_string_has_zero_entropy(self):
        assert calculate_shannon_entropy("") == 0.0


class TestRegexRules:
    def _scan_line(self, line: str, path: str = "src/config.py"):
        diff = f"diff --git a/{path} b/{path}\n+++ b/{path}\n@@ -0,0 +1 @@\n+{line}"
        return scan_diff(diff)

    def test_aws_access_key_detected(self):
        findings = self._scan_line('aws_access_key_id = "AKIAIOSFODNN7EXAMPLE"')
        types = [f.secret_type for f in findings]
        assert str(SecretType.AWS_ACCESS_KEY) in types

    def test_github_pat_detected(self):
        token = "ghp_" + "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"
        findings = self._scan_line(f"GITHUB_TOKEN={token}")
        assert any(f.secret_type == str(SecretType.GITHUB_PAT) for f in findings)

    def test_stripe_live_key_detected(self):
        findings = self._scan_line('"stripe_key": "sk_live_4eC39HqLyjWDarjtT1zdp7dc"')
        assert any(f.secret_type == str(SecretType.STRIPE_SECRET_KEY) for f in findings)

    def test_slack_webhook_detected(self):
        url = "https://hooks.slack.com/services/T12345678/B00000000/XXXXXXXXXXXXXXXXXXXXXXXX"
        findings = self._scan_line(f"webhook = '{url}'")
        assert any(f.secret_type == str(SecretType.SLACK_WEBHOOK) for f in findings)

    def test_rsa_private_key_header_detected(self):
        findings = self._scan_line("key_data = '-----BEGIN RSA PRIVATE KEY-----'")
        assert any(f.secret_type == str(SecretType.RSA_PRIVATE_KEY) for f in findings)


class TestEntropyAssignments:
    def test_high_entropy_password_assignment_flagged(self):
        diff = (
            "diff --git a/app/settings.py b/app/settings.py\n"
            "+++ b/app/settings.py\n"
            "@@ -10,2 +10,3 @@\n"
            "+password = 'Z3t6x9qP!aB2#mN8$vC5'\n"
            " existing_context_line\n"
        )
        findings = scan_diff(diff)
        assert len(findings) == 1
        assert findings[0].secret_type == str(SecretType.HIGH_ENTROPY_STRING)
        assert findings[0].line_number == 10

    def test_conversational_value_not_flagged(self):
        diff = (
            "diff --git a/app/log.py b/app/log.py\n"
            "+++ b/app/log.py\n"
            "@@ -1,1 +1,2 @@\n"
            '+error_secret_label = "This is just a regular error message"\n'
        )
        assert scan_diff(diff) == []


class TestDiffParsing:
    def test_only_added_lines_scanned(self):
        diff = (
            "diff --git a/src/a.py b/src/a.py\n"
            "+++ b/src/a.py\n"
            "@@ -1,2 +1,2 @@\n"
            "-removed_line_with_AKIAIOSFODNN7EXAMPLE_key\n"
            "+added_clean_line\n"
        )
        assert scan_diff(diff) == []

    def test_hunk_line_numbers_tracked(self):
        diff = (
            "diff --git a/src/a.py b/src/a.py\n"
            "+++ b/src/a.py\n"
            "@@ -1,3 +14,4 @@\n"
            " context\n"
            " context\n"
            "+token = 'ghp_" + "x" * 40 + "'\n"
        )
        findings = scan_diff(diff)
        assert findings[0].line_number == 16

    def test_multi_file_diff_reports_correct_paths(self):
        diff = (
            "diff --git a/src/clean.py b/src/clean.py\n"
            "+++ b/src/clean.py\n"
            "@@ -1,1 +1,2 @@\n"
            "+plain line\n"
            "diff --git a/src/bad.py b/src/bad.py\n"
            "+++ b/src/bad.py\n"
            "@@ -1,1 +1,2 @@\n"
            "+aws_key = 'AKIAIOSFODNN7EXAMPLE'\n"
        )
        findings = scan_diff(diff)
        assert len(findings) == 1
        assert findings[0].file_path == "src/bad.py"


class TestEdgeCases:
    def test_test_files_ignored(self):
        ignored_paths = (
            "src/auth.test.js",
            "src/auth.spec.ts",
            "tests/mocks/keys.ts",
            "fixtures/creds.json",
        )
        for path in ignored_paths:
            diff = (
                f"diff --git a/{path} b/{path}\n"
                f"+++ b/{path}\n"
                f"@@ -1,1 +1,2 @@\n"
                f"+key = 'AKIAIOSFODNN7EXAMPLE'\n"
            )
            assert scan_diff(diff) == [], f"{path} should be ignored"

    @pytest.mark.parametrize(
        "path",
        ["src/utils.test.ts", "app/component.spec.tsx", "src/__tests__/a.js", "mocks/data.ts"],
    )
    def test_is_ignored_path_patterns(self, path):
        assert is_ignored_path(path)

    def test_no_findings_returns_empty_list(self):
        diff = (
            "diff --git a/readme.md b/readme.md\n"
            "+++ b/readme.md\n"
            "@@ -1,1 +1,2 @@\n"
            "+just documentation text here\n"
        )
        assert scan_diff(diff) == []

    def test_duplicate_findings_deduped(self):
        line = "+key = 'AKIAIOSFODNN7EXAMPLE'"
        diff = f"diff --git a/src/a.py b/src/a.py\n+++ b/src/a.py\n@@ -1,1 +1,2 @@\n{line}\n"
        assert len(scan_diff(diff)) == len(scan_diff(diff)) == 1

    def test_oversized_diff_rejected(self):
        with pytest.raises(ValueError):
            scan_diff("+" + "a" * (MAX_DIFF_CHARS + 1))

    def test_zero_retention_hints(self):
        """Hints never contain the full secret value."""
        secret = "AKIAIOSFODNN7EXAMPLE"
        hint = secret_hint(secret)
        assert secret not in hint
        assert hint == "AKIA...MPLE"
        # Short values are hashed rather than truncated into near-full exposure.
        short_hint = secret_hint("abc")
        assert "abc" not in short_hint
