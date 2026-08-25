"""Lockfile parser utility for Software Composition Analysis (SCA).

Parses package lockfiles across various ecosystems (npm, PyPI, crates.io, Go)
to extract exact resolved package names, versions, and mapped OSV ecosystems.
"""

from __future__ import annotations

import json
import logging
import os
import re
from typing import Any

from packaging.version import InvalidVersion, Version

logger = logging.getLogger("devorbyx.utils.lockfile_parser")

# OSV Ecosystem identifier constants
ECOSYSTEM_NPM = "npm"
ECOSYSTEM_PYPI = "PyPI"
ECOSYSTEM_CRATES = "crates.io"
ECOSYSTEM_GO = "Go"

SUPPORTED_LOCKFILES = [
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "requirements.txt",
    "Pipfile.lock",
    "poetry.lock",
    "Cargo.lock",
    "go.sum",
]


def clean_version_str(ver_str: str) -> str:
    """Cleans a version string by stripping operators and common prefixes."""
    cleaned = ver_str.strip().strip("\"'")
    if cleaned.startswith("=="):
        cleaned = cleaned[2:].strip()
    elif cleaned.startswith("="):
        cleaned = cleaned[1:].strip()
    return cleaned


def normalize_version(version_str: str) -> Version | None:
    """Attempts to parse a version string into a packaging.version.Version object."""
    cleaned = clean_version_str(version_str)
    if cleaned.startswith("v") and len(cleaned) > 1 and cleaned[1].isdigit():
        cleaned = cleaned[1:]
    # Remove build metadata if present for loose parsing
    cleaned = re.sub(r"\+.*$", "", cleaned)
    try:
        return Version(cleaned)
    except (InvalidVersion, TypeError):
        return None


def is_version_fixed(current_version: str, fixed_version: str | None) -> bool:
    """Returns True if current_version is greater than or equal to fixed_version.

    Used to determine if a vulnerability has been resolved in the updated lockfile.
    """
    if not fixed_version or not current_version:
        return False

    v_curr = normalize_version(current_version)
    v_fix = normalize_version(fixed_version)

    if v_curr is not None and v_fix is not None:
        return v_curr >= v_fix

    # Fallback to loose numeric segment comparison
    try:
        curr_parts = [int(p) for p in re.findall(r"\d+", current_version)]
        fix_parts = [int(p) for p in re.findall(r"\d+", fixed_version)]
        if curr_parts and fix_parts:
            # Pad shorter tuple with zeros
            max_len = max(len(curr_parts), len(fix_parts))
            curr_parts.extend([0] * (max_len - len(curr_parts)))
            fix_parts.extend([0] * (max_len - len(fix_parts)))
            return curr_parts >= fix_parts
    except Exception:
        pass

    return current_version.strip() == fixed_version.strip()


def parse_package_lock_json(content: str) -> list[dict[str, str]]:
    """Parses npm package-lock.json (v1, v2, v3 formats)."""
    results: list[dict[str, str]] = []
    try:
        data: dict[str, Any] = json.loads(content)
    except Exception as err:
        logger.warning("Failed to parse package-lock.json JSON: %s", err)
        return []

    # v2 / v3 format with "packages" map
    packages = data.get("packages")
    if isinstance(packages, dict) and packages:
        for key, info in packages.items():
            if not key or not isinstance(info, dict):
                continue  # Root project entry has key ""
            # Extract package name from node_modules path
            # E.g. "node_modules/lodash" -> "lodash"
            # E.g. "node_modules/@types/node" -> "@types/node"
            # E.g. "node_modules/foo/node_modules/bar" -> "bar"
            parts = key.split("node_modules/")
            if not parts:
                continue
            pkg_name = parts[-1].strip()
            # If info has "name" explicitly defined (common in monorepo packages), prefer it
            if info.get("name") and not key.startswith("node_modules/"):
                pkg_name = str(info["name"])
            version = info.get("version")
            if pkg_name and version:
                results.append(
                    {
                        "package": pkg_name,
                        "version": str(version).strip(),
                        "ecosystem": ECOSYSTEM_NPM,
                    }
                )

    # If "packages" yielded nothing or wasn't present (v1 lockfile format), inspect "dependencies"
    if not results:
        dependencies = data.get("dependencies")
        if isinstance(dependencies, dict):

            def _walk_v1(deps: dict[str, Any]) -> None:
                for name, info in deps.items():
                    if isinstance(info, dict):
                        ver = info.get("version")
                        if ver:
                            results.append(
                                {
                                    "package": name,
                                    "version": str(ver).strip(),
                                    "ecosystem": ECOSYSTEM_NPM,
                                }
                            )
                        subdeps = info.get("dependencies")
                        if isinstance(subdeps, dict):
                            _walk_v1(subdeps)

            _walk_v1(dependencies)

    return results


def parse_yarn_lock(content: str) -> list[dict[str, str]]:
    """Parses Yarn v1 lockfile format."""
    results: list[dict[str, str]] = []
    # Yarn v1 entries:
    # "@babel/code-frame@^7.0.0", "@babel/code-frame@^7.5.5":
    #   version "7.5.5"
    #   resolved "..."

    lines = content.splitlines()
    current_pkg: str | None = None

    for line in lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue

        # Header line (no leading whitespace, ends with ':')
        if not line.startswith(" ") and not line.startswith("\t") and stripped.endswith(":"):
            header = stripped[:-1].strip()
            # Pick first specifier in comma-separated list
            first_spec = header.split(",")[0].strip().strip("\"'")
            # Extract package name (everything before the last '@')
            at_idx = first_spec.rfind("@")
            if at_idx > 0:
                current_pkg = first_spec[:at_idx]
            else:
                current_pkg = first_spec
        elif current_pkg and (stripped.startswith("version ") or stripped.startswith("version:")):
            # Extract version
            parts = stripped.split(None, 1)
            if len(parts) == 2:
                ver = clean_version_str(parts[1])
                if ver:
                    results.append(
                        {
                            "package": current_pkg,
                            "version": ver,
                            "ecosystem": ECOSYSTEM_NPM,
                        }
                    )
            current_pkg = None  # Reset after reading version

    return results


def parse_pnpm_lock(content: str) -> list[dict[str, str]]:
    """Parses pnpm-lock.yaml files for dependencies."""
    results: list[dict[str, str]] = []
    # Common pnpm lockfile package keys:
    # packages:
    #   /lodash@4.17.21:
    #   /@babel/core@7.12.3(foo@1.0.0):
    #   lodash@4.17.21:

    lines = content.splitlines()
    in_packages = False

    for line in lines:
        if line.startswith("packages:"):
            in_packages = True
            continue
        elif in_packages and line and not line.startswith(" ") and not line.startswith("\t"):
            in_packages = False

        if in_packages:
            # Look for keys under packages: (indented by 2 spaces)
            match = re.match(r"^\s{2}['\"]?(?:/)?((?:@[^@/]+/)?[^@/]+)@([0-9a-zA-Z\.\-]+)", line)
            if match:
                pkg_name = match.group(1).strip()
                version = match.group(2).strip()
                if pkg_name and version:
                    results.append(
                        {
                            "package": pkg_name,
                            "version": version,
                            "ecosystem": ECOSYSTEM_NPM,
                        }
                    )

    return results


def parse_requirements_txt(content: str) -> list[dict[str, str]]:
    """Parses Python requirements.txt files for exact pinned dependencies (==)."""
    results: list[dict[str, str]] = []

    for line in content.splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        # Skip flags like -r other.txt, -i ..., -f ...
        if line.startswith("-") or line.startswith("--"):
            continue

        # Strip inline comments
        if " #" in line:
            line = line.split(" #", 1)[0].strip()
        elif "\t#" in line:
            line = line.split("\t#", 1)[0].strip()

        # Strip environment markers (; python_version >= '3.8')
        if ";" in line:
            line = line.split(";", 1)[0].strip()

        # Match exact pinned version: package==1.2.3
        # Allows extras like package[security]==1.2.3
        match = re.match(
            r"^([a-zA-Z0-9_\-\.]+)(?:\[[a-zA-Z0-9_\-,\s]+\])?\s*==\s*([a-zA-Z0-9_\-\.\+]+)",
            line,
        )
        if match:
            pkg_name = match.group(1).strip()
            version = match.group(2).strip()
            if pkg_name and version:
                results.append(
                    {
                        "package": pkg_name,
                        "version": version,
                        "ecosystem": ECOSYSTEM_PYPI,
                    }
                )

    return results


def parse_pipfile_lock(content: str) -> list[dict[str, str]]:
    """Parses Pipfile.lock JSON files."""
    results: list[dict[str, str]] = []
    try:
        data = json.loads(content)
    except Exception as err:
        logger.warning("Failed to parse Pipfile.lock JSON: %s", err)
        return []

    for section in ("default", "develop"):
        deps = data.get(section)
        if isinstance(deps, dict):
            for pkg_name, info in deps.items():
                if isinstance(info, dict):
                    raw_ver = info.get("version", "")
                    ver = clean_version_str(str(raw_ver))
                    if pkg_name and ver:
                        results.append(
                            {
                                "package": pkg_name,
                                "version": ver,
                                "ecosystem": ECOSYSTEM_PYPI,
                            }
                        )

    return results


def parse_poetry_lock(content: str) -> list[dict[str, str]]:
    """Parses poetry.lock files."""
    results: list[dict[str, str]] = []
    # Matches:
    # [[package]]
    # name = "requests"
    # version = "2.28.1"

    current_pkg: str | None = None
    for line in content.splitlines():
        line = line.strip()
        if line == "[[package]]":
            current_pkg = None
        elif line.startswith("name = "):
            current_pkg = line.split("name = ", 1)[1].strip().strip("\"'")
        elif line.startswith("version = ") and current_pkg:
            ver = line.split("version = ", 1)[1].strip().strip("\"'")
            if ver:
                results.append(
                    {
                        "package": current_pkg,
                        "version": ver,
                        "ecosystem": ECOSYSTEM_PYPI,
                    }
                )
            current_pkg = None

    return results


def parse_cargo_lock(content: str) -> list[dict[str, str]]:
    """Parses Rust Cargo.lock files."""
    results: list[dict[str, str]] = []
    current_pkg: str | None = None

    for line in content.splitlines():
        line = line.strip()
        if line == "[[package]]":
            current_pkg = None
        elif line.startswith("name = "):
            current_pkg = line.split("name = ", 1)[1].strip().strip("\"'")
        elif line.startswith("version = ") and current_pkg:
            ver = line.split("version = ", 1)[1].strip().strip("\"'")
            if ver:
                results.append(
                    {
                        "package": current_pkg,
                        "version": ver,
                        "ecosystem": ECOSYSTEM_CRATES,
                    }
                )
            current_pkg = None

    return results


def parse_go_sum(content: str) -> list[dict[str, str]]:
    """Parses Go go.sum files."""
    results: list[dict[str, str]] = []
    # E.g. github.com/gin-gonic/gin v1.7.0 h1:...
    # E.g. github.com/gin-gonic/gin v1.7.0/go.mod h1:...

    for line in content.splitlines():
        parts = line.strip().split()
        if len(parts) >= 2:
            pkg = parts[0].strip()
            ver = parts[1].strip()
            if ver.endswith("/go.mod"):
                ver = ver[:-7]
            if pkg and ver:
                results.append(
                    {
                        "package": pkg,
                        "version": ver,
                        "ecosystem": ECOSYSTEM_GO,
                    }
                )

    return results


def parse_lockfile(filename: str, content: str) -> list[dict[str, str]]:
    """Dispatches lockfile parsing based on filename and deduplicates results."""
    base = os.path.basename(filename).lower()

    if base == "package-lock.json":
        parsed = parse_package_lock_json(content)
    elif base == "yarn.lock":
        parsed = parse_yarn_lock(content)
    elif base in ("pnpm-lock.yaml", "pnpm-lock.yml"):
        parsed = parse_pnpm_lock(content)
    elif "requirements" in base and base.endswith(".txt"):
        parsed = parse_requirements_txt(content)
    elif base == "pipfile.lock":
        parsed = parse_pipfile_lock(content)
    elif base == "poetry.lock":
        parsed = parse_poetry_lock(content)
    elif base == "cargo.lock":
        parsed = parse_cargo_lock(content)
    elif base == "go.sum":
        parsed = parse_go_sum(content)
    else:
        logger.debug("Unsupported lockfile type for parsing: %s", filename)
        return []

    # Deduplicate while preserving order
    seen: set[tuple[str, str, str]] = set()
    deduped: list[dict[str, str]] = []
    for item in parsed:
        key = (item["package"], item["version"], item["ecosystem"])
        if key not in seen:
            seen.add(key)
            deduped.append(item)

    return deduped
