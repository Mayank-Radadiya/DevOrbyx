"""Notification service for Takeover and in-app alert dispatch (Task 145)."""

import json
import logging
import re
from typing import Any

logger = logging.getLogger("devorbyx.services.notifications")


def build_github_diff_url(
    repo_full_name: str,
    default_branch: str = "main",
    branch_name: str = "",
) -> str:
    """Constructs direct GitHub compare / diff URL.

    Example: https://github.com/org/repo/compare/main...devorbit/run-12345678
    """
    base_branch = (default_branch or "main").strip()
    full_name = (repo_full_name or "").strip()
    branch = (branch_name or "").strip()

    if not full_name:
        return ""
    if not branch:
        return f"https://github.com/{full_name}"
    return f"https://github.com/{full_name}/compare/{base_branch}...{branch}"


def _extract_modified_files_from_events(events: list[dict[str, Any]]) -> set[str]:
    """Scan event logs to identify distinct files modified by agent tools or steps."""
    modified_files: set[str] = set()

    for event in events:
        summary_text = str(event.get("summary_text") or "")
        event_type = str(event.get("event_type") or "")

        # Check tool actions recorded in agent_step
        if event_type == "agent_step":
            # Check for JSON arguments in summary text
            json_match = re.search(r"\{.*\}", summary_text)
            if json_match:
                try:
                    args = json.loads(json_match.group(0))
                    if isinstance(args, dict):
                        target = (
                            args.get("TargetFile")
                            or args.get("target_file")
                            or args.get("path")
                            or args.get("file_path")
                            or args.get("file")
                        )
                        if target and isinstance(target, str):
                            clean_target = target.replace("/workspace/", "").strip("/")
                            if clean_target:
                                modified_files.add(clean_target)
                        files_list = args.get("files") or args.get("files_to_modify")
                        if isinstance(files_list, list):
                            for f in files_list:
                                if isinstance(f, str) and f.strip():
                                    modified_files.add(f.replace("/workspace/", "").strip("/"))
                except Exception:
                    pass

            # Fallback regex for common tool signatures
            if any(
                kw in summary_text
                for kw in (
                    "write_to_file",
                    "modify_file",
                    "edit_file",
                    "replace_file_content",
                    "create_file",
                )
            ):
                file_matches = re.findall(
                    r"[\'\"]([a-zA-Z0-9_\-./\\]+\.[a-zA-Z0-9]+)[\'\"]", summary_text
                )
                for fm in file_matches:
                    clean = fm.replace("/workspace/", "").strip("/")
                    if clean and not clean.startswith("http"):
                        modified_files.add(clean)

    return modified_files


def generate_takeover_summary(
    events: list[dict[str, Any]],
    diff_changed_files: list[str] | None = None,
) -> str:
    """Aggregate a brief summary of the agent's progress based on agent_event_logs and diff.

    Examples:
      - "Agent modified 3 files and successfully passed Gate B, but failed testing"
      - "No code changes were made prior to handoff"
      - "Agent modified 2 files and successfully passed Gate B"
      - "Agent modified 1 file, but failed Gate B"
    """
    if not events and not diff_changed_files:
        return "No code changes were made prior to handoff"

    # 1. Determine number of modified files
    modified_files = set(diff_changed_files or [])
    event_files = _extract_modified_files_from_events(events)
    modified_files.update(event_files)

    files_count = len(modified_files)

    # If no files detected via file paths, check if shortstat or summary mentions modified files
    if files_count == 0:
        for event in events:
            text = str(event.get("summary_text") or "")
            match = re.search(r"(\d+)\s+files?\s+changed", text, re.IGNORECASE)
            if match:
                files_count = max(files_count, int(match.group(1)))

    # 2. Check key milestone events
    passed_gate_b = False
    failed_gate_b = False
    failed_testing = False
    passed_testing = False
    testing_in_progress = False
    budget_paused = False

    for event in events:
        ev_type = str(event.get("event_type") or "").lower()
        summary = str(event.get("summary_text") or "").lower()

        if ev_type == "gate_b_passed" or "gate_b_passed" in summary or "passed gate b" in summary:
            passed_gate_b = True
        elif (
            ev_type == "gate_b_rejected"
            or "gate_b_rejected" in summary
            or "paused_rogue_agent_rollback" in ev_type
            or "paused_rogue_agent_rollback" in summary
        ):
            failed_gate_b = True

        if (
            ev_type == "test_failed"
            or "test_failed" in summary
            or "testsfailed" in summary
            or "test failed" in summary
        ):
            failed_testing = True
        elif ev_type == "tests_passed" or "tests passed" in summary:
            passed_testing = True
        elif ev_type == "testing" or summary == "testing":
            testing_in_progress = True

        if (
            ev_type == "budget_paused"
            or "paused_budget_exceeded" in ev_type
            or "paused_budget_exceeded" in summary
        ):
            budget_paused = True

    # 3. Construct summary
    if files_count == 0:
        # Edge case: No commits / code changes made before handoff
        return "No code changes were made prior to handoff"

    file_str = f"Agent modified {files_count} file{'s' if files_count != 1 else ''}"

    if passed_gate_b and failed_testing:
        return f"{file_str} and successfully passed Gate B, but failed testing"
    elif passed_gate_b and passed_testing:
        return f"{file_str} and successfully passed Gate B and testing"
    elif passed_gate_b:
        return f"{file_str} and successfully passed Gate B"
    elif failed_gate_b:
        return f"{file_str}, but failed Gate B"
    elif failed_testing:
        return f"{file_str}, but failed testing"
    elif testing_in_progress:
        return f"{file_str}, testing in progress"
    elif budget_paused:
        return f"{file_str}, but paused due to budget cap"
    else:
        return f"{file_str} prior to handoff"
