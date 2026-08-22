from app.schemas.pr_review import ApprovalStatus, PRReviewResult
from app.services.diff_sanitizer import (
    is_lockfile_or_generated,
    sanitize_and_truncate_diff,
)


def test_pr_review_result_schema_validation():
    """Verify PRReviewResult Pydantic schema serializes and validates strict outputs."""
    data = {
        "summary": "This PR adds OAuth2 authentication with minor guardrail issues.",
        "guardrail_violations": [
            {
                "rule": "no-hardcoded-secrets",
                "explanation": "Found hardcoded token in config.",
                "file_path": "src/config.ts",
                "line_number": 42,
            }
        ],
        "inline_comments": [
            {
                "file_path": "src/auth.ts",
                "line_number": 15,
                "comment": "Consider validating state parameter before callback.",
            }
        ],
        "approval_status": "REQUEST_CHANGES",
    }

    result = PRReviewResult.model_validate(data)
    assert result.summary == data["summary"]
    assert len(result.guardrail_violations) == 1
    assert result.guardrail_violations[0].rule == "no-hardcoded-secrets"
    assert result.guardrail_violations[0].line_number == 42
    assert len(result.inline_comments) == 1
    assert result.inline_comments[0].file_path == "src/auth.ts"
    assert result.approval_status == ApprovalStatus.REQUEST_CHANGES


def test_is_lockfile_or_generated():
    """Verify lockfiles and generated assets are accurately detected."""
    assert is_lockfile_or_generated("package-lock.json") is True
    assert is_lockfile_or_generated("frontend/yarn.lock") is True
    assert is_lockfile_or_generated("backend/poetry.lock") is True
    assert is_lockfile_or_generated("uv.lock") is True
    assert is_lockfile_or_generated("Cargo.lock") is True
    assert is_lockfile_or_generated("dist/bundle.min.js") is True
    assert is_lockfile_or_generated("assets/style.min.css") is True
    assert is_lockfile_or_generated("bundle.js.map") is True

    assert is_lockfile_or_generated("src/index.ts") is False
    assert is_lockfile_or_generated("app/models.py") is False
    assert is_lockfile_or_generated("packages/db/schema.ts") is False


def test_sanitize_and_truncate_diff_strips_lockfiles_and_binaries():
    """Verify lockfiles and binary diffs are stripped from the unified diff."""
    sample_diff = """diff --git a/src/auth.ts b/src/auth.ts
index 1234567..89abcdef 100644
--- a/src/auth.ts
+++ b/src/auth.ts
@@ -1,5 +1,7 @@
 export function login() {
+  // Added OAuth2
   return true;
 }
diff --git a/package-lock.json b/package-lock.json
index aaaaaaa..bbbbbbb 100644
--- a/package-lock.json
+++ b/package-lock.json
@@ -1,500 +1,500 @@
+{
+  "name": "huge-lockfile-changes"
+}
diff --git a/assets/logo.png b/assets/logo.png
index 0000000..1111111 100644
Binary files a/assets/logo.png and b/assets/logo.png differ
diff --git a/src/utils.ts b/src/utils.ts
index 2222222..3333333 100644
--- a/src/utils.ts
+++ b/src/utils.ts
@@ -1,3 +1,4 @@
 export function helper() {
+  return 42;
 }
"""

    result = sanitize_and_truncate_diff(sample_diff, max_tokens=1000)

    assert "src/auth.ts" in result.diff
    assert "src/utils.ts" in result.diff
    assert "package-lock.json" not in result.diff
    assert "Binary files" not in result.diff
    assert result.is_truncated is False
    assert "src/auth.ts" in result.files_changed
    assert "src/utils.ts" in result.files_changed
    assert result.total_files == 2


def test_sanitize_and_truncate_diff_truncation_when_exceeding_token_limit():
    """Verify diffs exceeding max_tokens are truncated with clear notice."""
    # Generate massive diff with 10 files of 200 lines each (~20,000 chars)
    file_diffs = []
    for i in range(10):
        lines = "\n".join(f"+line_{i}_{j} = {j} * 1000" for j in range(200))
        file_diff = f"""diff --git a/src/file_{i}.py b/src/file_{i}.py
index 1111111..2222222 100644
--- a/src/file_{i}.py
+++ b/src/file_{i}.py
@@ -1,1 +1,200 @@
{lines}
"""
        file_diffs.append(file_diff)

    massive_diff = "\n".join(file_diffs)
    # Set low limit of 500 tokens (~2000 chars)
    result = sanitize_and_truncate_diff(massive_diff, max_tokens=500)

    assert result.is_truncated is True
    assert "[Diff truncated:" in result.diff
    assert "exceeded maximum token limit of 500 tokens" in result.diff
    assert len(result.diff) <= 2500


def test_sanitize_and_truncate_diff_empty_or_whitespace():
    """Verify empty or whitespace diff returns clean empty result."""
    result = sanitize_and_truncate_diff("", max_tokens=1000)
    assert result.diff == ""
    assert result.is_truncated is False
    assert result.files_changed == []
