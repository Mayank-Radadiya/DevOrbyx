"""Activities for Software Composition Analysis (SCA) Dependency Vulnerability Scanning.

Activities:
- find_lockfiles_activity: Discovers lockfiles in repo tree (depth <= 3)
- fetch_and_parse_lockfiles_activity: Fetches and parses lockfiles into flat dependency list
- query_osv_batch_activity: Queries Google OSV API in batches of <= 1000
- persist_vulnerabilities_activity: Idempotently upserts vulnerabilities and resolves fixed ones
"""

from __future__ import annotations

import logging
import uuid
from typing import Any
from urllib.parse import quote

import httpx
from temporalio import activity

from app.core.database import get_db_pool
from app.ingestion.embedder import normalize_uuid
from app.services.github_auth import get_installation_access_token
from app.utils.lockfile_parser import (
    SUPPORTED_LOCKFILES,
    is_version_fixed,
    parse_lockfile,
)

logger = logging.getLogger("devorbyx.activities.dependency_scanning")

GITHUB_API_BASE = "https://api.github.com"
GITHUB_RAW_ACCEPT = "application/vnd.github.raw"
OSV_BATCH_URL = "https://api.osv.dev/v1/querybatch"
OSV_MAX_BATCH_SIZE = 1000

FETCH_REPO_METADATA_SQL = """
    SELECT r.id, r.full_name, r.default_branch, o.github_installation_id
    FROM repos r
    JOIN orgs o ON r.org_id = o.id
    WHERE r.id = $1::uuid
"""

FETCH_EXISTING_VULNS_SQL = """
    SELECT id, package_name, version, ecosystem, vulnerability_id, severity, fixed_in, status
    FROM dependency_vulnerabilities
    WHERE repo_id = $1::uuid
"""

UPSERT_VULNERABILITY_SQL = """
    INSERT INTO dependency_vulnerabilities (
        id, repo_id, package_name, version, ecosystem,
        vulnerability_id, severity, fixed_in, status, created_at, updated_at
    ) VALUES (
        $1::uuid, $2::uuid, $3, $4, $5,
        $6, $7::dependency_vulnerability_severity, $8,
        'open'::dependency_vulnerability_status, NOW(), NOW()
    )
    ON CONFLICT (repo_id, package_name, vulnerability_id)
    DO UPDATE SET
        version = EXCLUDED.version,
        ecosystem = EXCLUDED.ecosystem,
        severity = EXCLUDED.severity,
        fixed_in = EXCLUDED.fixed_in,
        updated_at = NOW(),
        status = CASE
            WHEN dependency_vulnerabilities.status = 'ignored'
                THEN 'ignored'::dependency_vulnerability_status
            ELSE 'open'::dependency_vulnerability_status
        END
"""

MARK_VULNERABILITY_RESOLVED_SQL = """
    UPDATE dependency_vulnerabilities
    SET status = 'resolved'::dependency_vulnerability_status,
        updated_at = NOW()
    WHERE id = $1::uuid AND status = 'open'
"""

SUPPORTED_LOCKFILES_SET = {f.lower() for f in SUPPORTED_LOCKFILES}


def _is_supported_lockfile_path(path: str, max_depth: int = 3) -> bool:
    """Checks if path is a supported lockfile within max directory depth (default 3)."""
    clean = path.strip().lstrip("/")
    parts = clean.split("/")
    if len(parts) - 1 > max_depth:
        return False
    filename = parts[-1].lower()
    return filename in SUPPORTED_LOCKFILES_SET or (
        "requirements" in filename and filename.endswith(".txt")
    )


def parse_osv_severity(vuln: dict[str, Any]) -> str:
    """Extracts and normalizes vulnerability severity to low, medium, high, critical, or unknown."""
    db_spec = vuln.get("database_specific")
    if isinstance(db_spec, dict):
        sev_str = str(db_spec.get("severity", "")).upper()
        if sev_str == "CRITICAL":
            return "critical"
        elif sev_str == "HIGH":
            return "high"
        elif sev_str in ("MEDIUM", "MODERATE"):
            return "medium"
        elif sev_str == "LOW":
            return "low"

    eco_spec = vuln.get("ecosystem_specific")
    if isinstance(eco_spec, dict):
        sev_str = str(eco_spec.get("severity", "")).upper()
        if sev_str == "CRITICAL":
            return "critical"
        elif sev_str == "HIGH":
            return "high"
        elif sev_str in ("MEDIUM", "MODERATE"):
            return "medium"
        elif sev_str == "LOW":
            return "low"

    severities = vuln.get("severity")
    if isinstance(severities, list):
        for s in severities:
            if isinstance(s, dict):
                score_val = s.get("score")
                if isinstance(score_val, (int, float)):
                    score = float(score_val)
                    if score >= 9.0:
                        return "critical"
                    if score >= 7.0:
                        return "high"
                    if score >= 4.0:
                        return "medium"
                    if score > 0.0:
                        return "low"

    return "unknown"


def extract_fixed_in(vuln: dict[str, Any], package_name: str) -> str | None:
    """Extracts the fixed_in version string from OSV affected ranges."""
    affected = vuln.get("affected")
    if not isinstance(affected, list):
        return None

    # First attempt: find match for the exact package name
    for item in affected:
        if isinstance(item, dict):
            pkg = item.get("package")
            if isinstance(pkg, dict) and pkg.get("name", "").lower() == package_name.lower():
                ranges = item.get("ranges")
                if isinstance(ranges, list):
                    for r in ranges:
                        if isinstance(r, dict):
                            events = r.get("events")
                            if isinstance(events, list):
                                for ev in events:
                                    if isinstance(ev, dict) and "fixed" in ev:
                                        return str(ev["fixed"]).strip()

    # Second attempt: fallback to any event with fixed in affected
    for item in affected:
        if isinstance(item, dict):
            ranges = item.get("ranges")
            if isinstance(ranges, list):
                for r in ranges:
                    if isinstance(r, dict):
                        events = r.get("events")
                        if isinstance(events, list):
                            for ev in events:
                                if isinstance(ev, dict) and "fixed" in ev:
                                    return str(ev["fixed"]).strip()
    return None


@activity.defn(name="find_lockfiles_activity")
async def find_lockfiles_activity(
    repo_id: str,
    max_depth: int = 3,
) -> list[str]:
    """Activity 1: Searches the repository tree via GitHub API for supported lockfiles."""
    try:
        activity.heartbeat(f"Finding lockfiles for repo {repo_id}")
    except Exception:
        pass

    repo_uuid = normalize_uuid(repo_id)
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(FETCH_REPO_METADATA_SQL, repo_uuid)

    if not row:
        raise ValueError(f"Repository with ID {repo_id} not found")

    repo_full_name = row["full_name"]
    default_branch = row["default_branch"] or "main"
    installation_id_raw = row["github_installation_id"]

    token = ""
    if installation_id_raw:
        try:
            token = await get_installation_access_token(int(installation_id_raw))
        except Exception as exc:
            logger.warning("Could not get installation token for repo %s: %s", repo_id, exc)

    headers = {"Accept": "application/vnd.github+json"}
    if token:
        headers["Authorization"] = f"Bearer {token}"

    discovered_paths: list[str] = []

    async with httpx.AsyncClient(base_url=GITHUB_API_BASE, timeout=30.0, headers=headers) as client:
        tree_resp = await client.get(
            f"/repos/{repo_full_name}/git/trees/{default_branch}",
            params={"recursive": "1"},
        )

        if tree_resp.status_code == 200:
            tree_data = tree_resp.json()
            for item in tree_data.get("tree", []):
                if item.get("type") == "blob":
                    path = item.get("path", "")
                    if _is_supported_lockfile_path(path, max_depth=max_depth):
                        discovered_paths.append(path)
        else:
            logger.warning(
                "Git tree API returned status %d for %s; checking common root paths",
                tree_resp.status_code,
                repo_full_name,
            )
            for lockfile in SUPPORTED_LOCKFILES:
                check_resp = await client.get(f"/repos/{repo_full_name}/contents/{quote(lockfile)}")
                if check_resp.status_code == 200:
                    discovered_paths.append(lockfile)

    logger.info(
        "Discovered %d lockfile(s) for repo %s: %s",
        len(discovered_paths),
        repo_id,
        discovered_paths,
    )
    return discovered_paths


@activity.defn(name="fetch_and_parse_lockfiles_activity")
async def fetch_and_parse_lockfiles_activity(
    repo_id: str,
    lockfile_paths: list[str],
) -> list[dict[str, str]]:
    """Activity 2: Downloads and parses lockfiles to extract package name, version, ecosystem."""
    if not lockfile_paths:
        logger.info("No lockfiles to fetch for repo %s", repo_id)
        return []

    try:
        activity.heartbeat(f"Fetching and parsing {len(lockfile_paths)} lockfiles")
    except Exception:
        pass

    repo_uuid = normalize_uuid(repo_id)
    pool = await get_db_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(FETCH_REPO_METADATA_SQL, repo_uuid)

    if not row:
        raise ValueError(f"Repository with ID {repo_id} not found")

    repo_full_name = row["full_name"]
    default_branch = row["default_branch"] or "main"
    installation_id_raw = row["github_installation_id"]

    token = ""
    if installation_id_raw:
        try:
            token = await get_installation_access_token(int(installation_id_raw))
        except Exception as exc:
            logger.warning("Could not get installation token for repo %s: %s", repo_id, exc)

    headers = {"Accept": GITHUB_RAW_ACCEPT}
    if token:
        headers["Authorization"] = f"Bearer {token}"

    all_dependencies: list[dict[str, str]] = []
    seen: set[tuple[str, str, str]] = set()

    async with httpx.AsyncClient(base_url=GITHUB_API_BASE, timeout=30.0, headers=headers) as client:
        for path in lockfile_paths:
            try:
                activity.heartbeat(f"Fetching {path}")
            except Exception:
                pass

            resp = await client.get(
                f"/repos/{repo_full_name}/contents/{quote(path)}",
                params={"ref": default_branch},
            )

            if resp.status_code != 200:
                logger.warning("Failed to fetch lockfile %s (status %d)", path, resp.status_code)
                continue

            content = resp.text
            parsed = parse_lockfile(path, content)
            for item in parsed:
                key = (item["package"], item["version"], item["ecosystem"])
                if key not in seen:
                    seen.add(key)
                    all_dependencies.append(item)

    logger.info("Extracted %d unique dependencies for repo %s", len(all_dependencies), repo_id)
    return all_dependencies


@activity.defn(name="query_osv_batch_activity")
async def query_osv_batch_activity(
    dependencies: list[dict[str, str]],
) -> list[dict[str, Any]]:
    """Activity 3: Constructs batch requests to OSV API (chunked into <= 1000 items per request)."""
    if not dependencies:
        return []

    try:
        activity.heartbeat(f"Querying OSV API for {len(dependencies)} dependencies")
    except Exception:
        pass

    results: list[dict[str, Any]] = []

    # Chunk into slices of at most OSV_MAX_BATCH_SIZE (1000)
    async with httpx.AsyncClient(timeout=45.0) as client:
        for i in range(0, len(dependencies), OSV_MAX_BATCH_SIZE):
            chunk = dependencies[i : i + OSV_MAX_BATCH_SIZE]
            queries = [
                {
                    "package": {
                        "name": dep["package"],
                        "ecosystem": dep["ecosystem"],
                    },
                    "version": dep["version"],
                }
                for dep in chunk
            ]

            payload = {"queries": queries}

            try:
                activity.heartbeat(f"Sending OSV batch chunk {i // OSV_MAX_BATCH_SIZE + 1}")
            except Exception:
                pass

            response = await client.post(OSV_BATCH_URL, json=payload)
            response.raise_for_status()

            chunk_results = response.json().get("results", [])
            while len(chunk_results) < len(chunk):
                chunk_results.append({})
            results.extend(chunk_results)

    return results


@activity.defn(name="persist_vulnerabilities_activity")
async def persist_vulnerabilities_activity(
    repo_id: str,
    dependencies: list[dict[str, str]],
    osv_results: list[dict[str, Any]],
) -> dict[str, Any]:
    """Activity 4: Parses OSV results, upserts active vulnerabilities, and marks resolved CVEs."""
    repo_uuid = normalize_uuid(repo_id)
    pool = await get_db_pool()

    try:
        activity.heartbeat("Persisting vulnerability findings")
    except Exception:
        pass

    # 1. Map current dependencies: package_name -> current_version
    current_deps_map: dict[str, str] = {dep["package"]: dep["version"] for dep in dependencies}

    # 2. Extract detected vulnerabilities from OSV batch results
    detected_vulns: list[dict[str, Any]] = []
    scanned_vuln_keys: set[tuple[str, str]] = set()

    for i, dep in enumerate(dependencies):
        if i >= len(osv_results):
            break
        res = osv_results[i]
        vulns_list = res.get("vulns", []) if isinstance(res, dict) else []

        for vuln in vulns_list:
            if not isinstance(vuln, dict):
                continue
            vuln_id = vuln.get("id") or "UNKNOWN-VULN"
            severity = parse_osv_severity(vuln)
            fixed_in = extract_fixed_in(vuln, dep["package"])

            scanned_vuln_keys.add((dep["package"], vuln_id))
            detected_vulns.append(
                {
                    "package_name": dep["package"],
                    "version": dep["version"],
                    "ecosystem": dep["ecosystem"],
                    "vulnerability_id": vuln_id,
                    "severity": severity,
                    "fixed_in": fixed_in,
                }
            )

    async with pool.acquire() as conn:
        # 3. Upsert detected vulnerabilities into database
        upserted_count = 0
        for dv in detected_vulns:
            new_id = uuid.uuid4()
            await conn.execute(
                UPSERT_VULNERABILITY_SQL,
                new_id,
                repo_uuid,
                dv["package_name"],
                dv["version"],
                dv["ecosystem"],
                dv["vulnerability_id"],
                dv["severity"],
                dv["fixed_in"],
            )
            upserted_count += 1

        # 4. Fetch existing vulnerabilities from DB to check for auto-resolution
        existing_rows = await conn.fetch(FETCH_EXISTING_VULNS_SQL, repo_uuid)
        resolved_count = 0

        for row in existing_rows:
            if row["status"] != "open":
                continue

            pkg = row["package_name"]
            vuln_id = row["vulnerability_id"]
            db_fixed_in = row["fixed_in"]

            # Scenario A: Package was removed entirely from lockfiles
            if pkg not in current_deps_map:
                await conn.execute(MARK_VULNERABILITY_RESOLVED_SQL, row["id"])
                resolved_count += 1
                logger.info(
                    "Marked vuln %s on removed package %s as resolved for repo %s",
                    vuln_id,
                    pkg,
                    repo_id,
                )
                continue

            # Scenario B: Package is in new lockfile and version is >= fixed_in
            current_ver = current_deps_map[pkg]
            if db_fixed_in and is_version_fixed(current_ver, db_fixed_in):
                await conn.execute(MARK_VULNERABILITY_RESOLVED_SQL, row["id"])
                resolved_count += 1
                logger.info(
                    "Marked vuln %s on upgraded pkg %s (%s >= %s) as resolved for repo %s",
                    vuln_id,
                    pkg,
                    current_ver,
                    db_fixed_in,
                    repo_id,
                )
                continue

            # Scenario C: OSV no longer reports this vulnerability for current package version
            if (pkg, vuln_id) not in scanned_vuln_keys:
                await conn.execute(MARK_VULNERABILITY_RESOLVED_SQL, row["id"])
                resolved_count += 1
                logger.info(
                    "Marked vuln %s on package %s as resolved (no longer in OSV) for repo %s",
                    vuln_id,
                    pkg,
                    repo_id,
                )

    logger.info(
        "SCA persist completed for repo %s: %d detected/upserted, %d resolved",
        repo_id,
        upserted_count,
        resolved_count,
    )

    return {
        "repo_id": str(repo_id),
        "dependencies_scanned": len(dependencies),
        "vulnerabilities_detected": upserted_count,
        "vulnerabilities_resolved": resolved_count,
    }
