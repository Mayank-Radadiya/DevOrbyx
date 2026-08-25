"""Temporal Workflow for Software Composition Analysis (SCA) Dependency Vulnerability Scanning."""

import logging
from datetime import timedelta
from typing import Any

from temporalio import workflow
from temporalio.client import Client, WorkflowHandle
from temporalio.common import RetryPolicy, WorkflowIDReusePolicy
from temporalio.exceptions import WorkflowAlreadyStartedError

with workflow.unsafe.imports_passed_through():
    from app.activities.dependency_scanning import (
        fetch_and_parse_lockfiles_activity,
        find_lockfiles_activity,
        persist_vulnerabilities_activity,
        query_osv_batch_activity,
    )
    from app.schemas.dependency_scan import DependencyScanInput

logger = logging.getLogger("devorbyx.workflows.dependency_scanning")


@workflow.defn(name="DependencyScanWorkflow")
class DependencyScanWorkflow:
    """Orchestrates Software Composition Analysis (SCA) dependency vulnerability scanning:

    1. Activity 1: Discovers supported lockfiles in repo tree (depth <= 3).
    2. Activity 2: Fetches and parses lockfiles into flat list of {package, version, ecosystem}.
    3. Activity 3: Batches and queries Google OSV API in chunks of <= 1000 items.
    4. Activity 4: Parses findings, upserts active vulnerabilities, and marks resolved CVEs.
    """

    @workflow.run
    async def run(self, input: DependencyScanInput | dict[str, Any]) -> dict[str, Any]:
        if isinstance(input, dict):
            input = DependencyScanInput(
                repo_id=str(input.get("repo_id", "")),
                org_id=input.get("org_id"),
                max_depth=int(input.get("max_depth", 3)),
                commit_sha=input.get("commit_sha"),
            )

        repo_id = input.repo_id
        max_depth = input.max_depth or 3

        logger.info(f"Starting DependencyScanWorkflow for repo_id={repo_id}")

        retry_policy = RetryPolicy(
            initial_interval=timedelta(seconds=2),
            maximum_interval=timedelta(seconds=30),
            maximum_attempts=3,
            backoff_coefficient=2.0,
        )

        # Step 1: Discover lockfiles
        lockfiles: list[str] = await workflow.execute_activity(
            find_lockfiles_activity,
            args=[repo_id, max_depth],
            start_to_close_timeout=timedelta(minutes=3),
            retry_policy=retry_policy,
        )

        if not lockfiles:
            logger.info(f"No supported lockfiles found for repo_id={repo_id}")
            return {
                "status": "completed",
                "repo_id": repo_id,
                "lockfiles_found": [],
                "dependencies_scanned": 0,
                "vulnerabilities_detected": 0,
                "vulnerabilities_resolved": 0,
            }

        # Step 2: Fetch and parse lockfiles
        dependencies: list[dict[str, str]] = await workflow.execute_activity(
            fetch_and_parse_lockfiles_activity,
            args=[repo_id, lockfiles],
            start_to_close_timeout=timedelta(minutes=5),
            retry_policy=retry_policy,
        )

        if not dependencies:
            logger.info(f"No dependencies extracted from lockfiles for repo_id={repo_id}")
            return {
                "status": "completed",
                "repo_id": repo_id,
                "lockfiles_found": lockfiles,
                "dependencies_scanned": 0,
                "vulnerabilities_detected": 0,
                "vulnerabilities_resolved": 0,
            }

        # Step 3: Query OSV API in batches
        osv_results: list[dict[str, Any]] = await workflow.execute_activity(
            query_osv_batch_activity,
            args=[dependencies],
            start_to_close_timeout=timedelta(minutes=10),
            retry_policy=retry_policy,
        )

        # Step 4: Persist and reconcile vulnerabilities in database
        persist_summary: dict[str, Any] = await workflow.execute_activity(
            persist_vulnerabilities_activity,
            args=[repo_id, dependencies, osv_results],
            start_to_close_timeout=timedelta(minutes=5),
            retry_policy=retry_policy,
        )

        return {
            "status": "completed",
            "repo_id": repo_id,
            "lockfiles_found": lockfiles,
            "dependencies_scanned": persist_summary.get("dependencies_scanned", len(dependencies)),
            "vulnerabilities_detected": persist_summary.get("vulnerabilities_detected", 0),
            "vulnerabilities_resolved": persist_summary.get("vulnerabilities_resolved", 0),
        }


async def trigger_dependency_scan_workflow(
    client: Client,
    input_data: DependencyScanInput,
    task_queue: str | None = None,
) -> WorkflowHandle:
    """Triggers or attaches to a running DependencyScanWorkflow for the given repo."""
    tq = task_queue or "devorbyx-ingestion-queue"
    workflow_id = f"sca-scan-{input_data.repo_id}"

    try:
        handle = await client.start_workflow(
            DependencyScanWorkflow.run,
            input_data,
            id=workflow_id,
            task_queue=tq,
            id_reuse_policy=WorkflowIDReusePolicy.ALLOW_DUPLICATE_FAILED_ONLY,
        )
        logger.info(
            f"Triggered DependencyScanWorkflow '{workflow_id}' on queue '{tq}' "
            f"for repo_id={input_data.repo_id}"
        )
        return handle
    except WorkflowAlreadyStartedError:
        logger.info(
            f"DependencyScanWorkflow '{workflow_id}' already running for repo_id="
            f"{input_data.repo_id}; attaching to existing execution"
        )
        return client.get_workflow_handle(workflow_id)
