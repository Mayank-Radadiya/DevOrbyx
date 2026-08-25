import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.activities.dependency_scanning import (
    _is_supported_lockfile_path,
    extract_fixed_in,
    parse_osv_severity,
    persist_vulnerabilities_activity,
    query_osv_batch_activity,
)
from app.schemas.dependency_scan import DependencyScanInput
from app.workflows.dependency_scanning_workflow import DependencyScanWorkflow


def test_is_supported_lockfile_path():
    # Root level lockfiles
    assert _is_supported_lockfile_path("package-lock.json", max_depth=3) is True
    assert _is_supported_lockfile_path("yarn.lock", max_depth=3) is True
    assert _is_supported_lockfile_path("requirements.txt", max_depth=3) is True
    assert _is_supported_lockfile_path("Pipfile.lock", max_depth=3) is True

    # Nested lockfiles up to depth 3
    assert _is_supported_lockfile_path("apps/web/package-lock.json", max_depth=3) is True
    assert _is_supported_lockfile_path("packages/db/package-lock.json", max_depth=3) is True
    assert _is_supported_lockfile_path("services/backend/api/requirements.txt", max_depth=3) is True

    # Exceeding depth 3 (4 directories deep)
    assert _is_supported_lockfile_path("a/b/c/d/package-lock.json", max_depth=3) is False

    # Unsupported filenames
    assert _is_supported_lockfile_path("index.ts", max_depth=3) is False
    assert _is_supported_lockfile_path("package.json", max_depth=3) is False


def test_parse_osv_severity():
    # database_specific severity
    assert parse_osv_severity({"database_specific": {"severity": "CRITICAL"}}) == "critical"
    assert parse_osv_severity({"database_specific": {"severity": "HIGH"}}) == "high"
    assert parse_osv_severity({"database_specific": {"severity": "MODERATE"}}) == "medium"
    assert parse_osv_severity({"database_specific": {"severity": "LOW"}}) == "low"

    # ecosystem_specific severity
    assert parse_osv_severity({"ecosystem_specific": {"severity": "HIGH"}}) == "high"

    # CVSS numeric scores
    assert parse_osv_severity({"severity": [{"score": 9.8}]}) == "critical"
    assert parse_osv_severity({"severity": [{"score": 7.5}]}) == "high"
    assert parse_osv_severity({"severity": [{"score": 5.3}]}) == "medium"
    assert parse_osv_severity({"severity": [{"score": 2.1}]}) == "low"

    # Unknown fallback
    assert parse_osv_severity({}) == "unknown"


def test_extract_fixed_in():
    vuln = {
        "affected": [
            {
                "package": {"name": "lodash", "ecosystem": "npm"},
                "ranges": [
                    {
                        "type": "SEMVER",
                        "events": [{"introduced": "0"}, {"fixed": "4.17.21"}],
                    }
                ],
            }
        ]
    }
    assert extract_fixed_in(vuln, "lodash") == "4.17.21"
    assert extract_fixed_in(vuln, "requests") == "4.17.21"  # fallback to first fixed event
    assert extract_fixed_in({}, "lodash") is None


@pytest.mark.asyncio
async def test_query_osv_batch_activity_chunking():
    """Verifies that dependency list exceeding 1000 items is chunked into <= 1000 requests."""
    # Create 2500 dependencies
    mock_deps = [
        {"package": f"pkg-{i}", "version": "1.0.0", "ecosystem": "npm"} for i in range(2500)
    ]

    mock_responses = [
        MagicMock(
            status_code=200,
            json=MagicMock(return_value={"results": [{}] * 1000}),
            raise_for_status=MagicMock(),
        ),
        MagicMock(
            status_code=200,
            json=MagicMock(return_value={"results": [{}] * 1000}),
            raise_for_status=MagicMock(),
        ),
        MagicMock(
            status_code=200,
            json=MagicMock(return_value={"results": [{}] * 500}),
            raise_for_status=MagicMock(),
        ),
    ]

    with patch("httpx.AsyncClient.post", side_effect=mock_responses) as mock_post:
        results = await query_osv_batch_activity(mock_deps)

        assert mock_post.call_count == 3
        assert len(results) == 2500


@pytest.mark.asyncio
async def test_persist_vulnerabilities_activity_upsert_and_resolution():
    repo_id = str(uuid.uuid4())
    dependencies = [
        {"package": "lodash", "version": "4.17.21", "ecosystem": "npm"},  # Upgraded
        {"package": "axios", "version": "0.21.1", "ecosystem": "npm"},  # Vulnerable
    ]

    # OSV results: lodash fixed so no vulns; axios has GHSA-cve-1
    osv_results = [
        {},  # lodash has 0 vulns
        {  # axios has 1 vuln
            "vulns": [
                {
                    "id": "GHSA-axios-1234",
                    "database_specific": {"severity": "HIGH"},
                    "affected": [
                        {
                            "package": {"name": "axios"},
                            "ranges": [{"events": [{"introduced": "0"}, {"fixed": "0.21.2"}]}],
                        }
                    ],
                }
            ]
        },
    ]

    # Mock database pool and connection
    mock_pool = MagicMock()
    mock_conn = AsyncMock()

    # Pre-existing DB records:
    # 1. lodash (was open at 4.17.15, fixed_in 4.17.21) -> Should resolve
    # 2. express (removed package, was open) -> Should resolve
    # 3. axios (open at 0.21.1) -> Should stay open / upsert
    existing_db_rows = [
        {
            "id": uuid.uuid4(),
            "package_name": "lodash",
            "version": "4.17.15",
            "vulnerability_id": "GHSA-lodash-cve",
            "fixed_in": "4.17.21",
            "status": "open",
        },
        {
            "id": uuid.uuid4(),
            "package_name": "express",
            "version": "4.16.0",
            "vulnerability_id": "GHSA-express-cve",
            "fixed_in": "4.17.0",
            "status": "open",
        },
    ]

    mock_conn.fetch.return_value = existing_db_rows
    mock_conn.execute.return_value = "UPDATE 1"

    mock_pool.acquire.return_value.__aenter__.return_value = mock_conn
    mock_pool.acquire.return_value.__aexit__.return_value = None

    with patch(
        "app.activities.dependency_scanning.get_db_pool",
        AsyncMock(return_value=mock_pool),
    ):
        summary = await persist_vulnerabilities_activity(repo_id, dependencies, osv_results)

        assert summary["dependencies_scanned"] == 2
        assert summary["vulnerabilities_detected"] == 1
        assert summary["vulnerabilities_resolved"] == 2  # lodash upgraded and express removed


@pytest.mark.asyncio
async def test_dependency_scan_workflow_execution():
    repo_id = str(uuid.uuid4())
    workflow = DependencyScanWorkflow()

    mock_lockfiles = ["package-lock.json"]
    mock_deps = [{"package": "lodash", "version": "4.17.15", "ecosystem": "npm"}]
    mock_osv = [{"vulns": [{"id": "GHSA-123", "database_specific": {"severity": "HIGH"}}]}]
    mock_summary = {
        "repo_id": repo_id,
        "dependencies_scanned": 1,
        "vulnerabilities_detected": 1,
        "vulnerabilities_resolved": 0,
    }

    async def mock_execute_activity(activity_fn, args, **kwargs):
        name = getattr(activity_fn, "__name__", str(activity_fn))
        if "find_lockfiles" in name:
            return mock_lockfiles
        elif "fetch_and_parse" in name:
            return mock_deps
        elif "query_osv" in name:
            return mock_osv
        elif "persist_vulnerabilities" in name:
            return mock_summary
        return None

    with patch("temporalio.workflow.execute_activity", side_effect=mock_execute_activity):
        result = await workflow.run(DependencyScanInput(repo_id=repo_id))

        assert result["status"] == "completed"
        assert result["repo_id"] == repo_id
        assert result["dependencies_scanned"] == 1
        assert result["vulnerabilities_detected"] == 1
