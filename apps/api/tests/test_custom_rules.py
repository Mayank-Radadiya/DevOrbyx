"""Unit tests for CustomRule activities and Temporal Workflow (Task 132)."""

import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.activities.custom_rules import (
    _map_rule_severity_to_log_severity,
    fetch_active_custom_rules_activity,
    parse_diff_files,
    persist_custom_rule_violations_activity,
    scan_diff_for_custom_rules_activity,
)
from app.workflows.custom_rule_scan_workflow import (
    CustomRuleScanWorkflow,
    CustomRuleScanWorkflowInput,
)


def test_map_rule_severity():
    assert _map_rule_severity_to_log_severity("critical") == "critical"
    assert _map_rule_severity_to_log_severity("high") == "critical"
    assert _map_rule_severity_to_log_severity("medium") == "warning"
    assert _map_rule_severity_to_log_severity("low") == "info"
    assert _map_rule_severity_to_log_severity("unknown") == "warning"


def test_parse_diff_files():
    diff = """diff --git a/app/auth.py b/app/auth.py
index 123..456 100644
--- a/app/auth.py
+++ b/app/auth.py
@@ -1,3 +1,5 @@
 import os
+import hashlib
+
 def login():
+    return hashlib.md5(b"pass")
diff --git a/README.md b/README.md
--- a/README.md
+++ b/README.md
@@ -10,1 +10,2 @@
 # Title
+New docs
"""
    files = parse_diff_files(diff)
    assert len(files) == 2
    assert files[0]["file_path"] == "app/auth.py"
    # Added lines in auth.py: line 2 and line 3 and line 5
    added_contents = [c for _, c in files[0]["lines"]]
    assert "import hashlib" in added_contents
    assert '    return hashlib.md5(b"pass")' in added_contents
    assert files[1]["file_path"] == "README.md"


@pytest.mark.asyncio
async def test_fetch_active_custom_rules_activity():
    org_id = str(uuid.uuid4())
    mock_conn = AsyncMock()
    mock_conn.fetch.return_value = [
        {
            "id": uuid.uuid4(),
            "org_id": uuid.UUID(org_id),
            "name": "Ban MD5",
            "description": "Do not use MD5",
            "regex_pattern": r"hashlib\.md5\(",
            "file_glob": "*.py",
            "severity": "high",
            "is_active": True,
        }
    ]
    mock_pool = MagicMock()
    mock_pool.acquire.return_value.__aenter__.return_value = mock_conn

    with patch("app.activities.custom_rules.get_db_pool", AsyncMock(return_value=mock_pool)):
        rules = await fetch_active_custom_rules_activity(org_id)

    assert len(rules) == 1
    assert rules[0]["name"] == "Ban MD5"
    assert rules[0]["regex_pattern"] == r"hashlib\.md5\("


@pytest.mark.asyncio
async def test_scan_diff_for_custom_rules_activity():
    diff = """diff --git a/services/crypto.py b/services/crypto.py
--- a/services/crypto.py
+++ b/services/crypto.py
@@ -1,2 +1,3 @@
 import base64
+import hashlib
+hash = hashlib.md5(b'pw')
"""
    rules = [
        {
            "id": "rule-1",
            "name": "Ban MD5",
            "description": "Insecure hash function",
            "regex_pattern": r"hashlib\.md5\(",
            "file_glob": "*.py",
            "severity": "critical",
            "is_active": True,
        }
    ]

    findings = await scan_diff_for_custom_rules_activity(diff, rules)
    assert len(findings) == 1
    assert findings[0]["name"] == "Ban MD5"
    assert findings[0]["file_path"] == "services/crypto.py"
    assert findings[0]["line_number"] == 3
    assert findings[0]["matched_text"] == "hashlib.md5("


@pytest.mark.asyncio
async def test_persist_custom_rule_violations_activity():
    org_id = str(uuid.uuid4())
    repo_id = str(uuid.uuid4())
    rule_id = str(uuid.uuid4())

    mock_conn = AsyncMock()
    mock_pool = MagicMock()
    mock_pool.acquire.return_value.__aenter__.return_value = mock_conn

    payload = {
        "org_id": org_id,
        "repo_id": repo_id,
        "pull_request_number": 42,
        "findings": [
            {
                "custom_rule_id": rule_id,
                "name": "Ban MD5",
                "description": "Insecure",
                "severity": "critical",
                "file_path": "auth.py",
                "line_number": 10,
                "matched_text": "hashlib.md5(",
                "message": "[Ban MD5] Insecure",
            }
        ],
    }

    with patch("app.activities.custom_rules.get_db_pool", AsyncMock(return_value=mock_pool)):
        res = await persist_custom_rule_violations_activity(payload)

    assert res["persisted"] == 1
    assert mock_conn.execute.call_count == 1


@pytest.mark.asyncio
async def test_custom_rule_scan_workflow_clean():
    workflow_instance = CustomRuleScanWorkflow()

    input_data = CustomRuleScanWorkflowInput(
        repo_id=str(uuid.uuid4()),
        org_id=str(uuid.uuid4()),
        repo_full_name="devorbyx/core",
        commit_sha="abcdef1234567890",
    )

    with patch("temporalio.workflow.execute_activity") as mock_exec:
        # Step 1: No rules configured
        mock_exec.side_effect = [
            [],  # fetch_active_custom_rules_activity returns empty
        ]

        res = await workflow_instance.run(input_data)
        assert res["status"] == "clean"
        assert res["findings"] == 0
