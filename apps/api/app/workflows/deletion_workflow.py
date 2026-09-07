"""Temporal Workflow for automated organization GDPR/CCPA data deletion (Task 182).

Orchestrates complete right-to-erasure wipe:
1. Cancels active runs and tears down sandboxes.
2. Purges vector embeddings (embeddings and code_embeddings) in chunked 5,000 batches.
3. Relational cascade deletes across runs, event logs, repos, slack, audit logs, memberships.
4. Purges root org row.
5. Records anonymous compliance audit proof in compliance_logs (NO PII).
"""

import logging
from datetime import timedelta
from typing import Any

from temporalio import workflow
from temporalio.common import RetryPolicy

with workflow.unsafe.imports_passed_through():
    from app.activities.deletion_activities import (
        cancel_org_active_runs_activity,
        chunked_vector_purge_activity,
        final_purge_org_activity,
        record_compliance_audit_activity,
        relational_cascade_delete_activity,
    )

logger = logging.getLogger("devorbyx.workflows.deletion")

_ACTIVITY_RETRY_POLICY = RetryPolicy(
    initial_interval=timedelta(seconds=5),
    backoff_coefficient=2.0,
    maximum_interval=timedelta(minutes=5),
    maximum_attempts=5,
)


@workflow.defn(name="OrganizationDeletionWorkflow")
class OrganizationDeletionWorkflow:
    """Asynchronous GDPR/CCPA Right to be Forgotten deletion workflow."""

    @workflow.run
    async def run(self, input: dict[str, Any]) -> dict[str, Any]:
        org_id = input.get("org_id")
        if not org_id:
            raise ValueError("org_id is required for OrganizationDeletionWorkflow")

        batch_size = int(input.get("batch_size", 5000))
        logger.info("Starting OrganizationDeletionWorkflow for org %s", org_id)

        # 1. Cancel in-flight runs and teardown compute sandboxes
        cancelled_runs_result = await workflow.execute_activity(
            cancel_org_active_runs_activity,
            {"org_id": org_id},
            start_to_close_timeout=timedelta(minutes=15),
            retry_policy=_ACTIVITY_RETRY_POLICY,
        )

        # 2. Chunked vector purge for embeddings table
        embeddings_purge_result = await workflow.execute_activity(
            chunked_vector_purge_activity,
            {"org_id": org_id, "table": "embeddings", "batch_size": batch_size},
            start_to_close_timeout=timedelta(hours=4),
            retry_policy=_ACTIVITY_RETRY_POLICY,
        )

        # 3. Chunked vector purge for code_embeddings table
        code_embeddings_purge_result = await workflow.execute_activity(
            chunked_vector_purge_activity,
            {"org_id": org_id, "table": "code_embeddings", "batch_size": batch_size},
            start_to_close_timeout=timedelta(hours=4),
            retry_policy=_ACTIVITY_RETRY_POLICY,
        )

        total_vectors_deleted = embeddings_purge_result.get(
            "total_deleted", 0
        ) + code_embeddings_purge_result.get("total_deleted", 0)

        # 4. Relational cascade delete (with append-only bypass for agent logs)
        relational_result = await workflow.execute_activity(
            relational_cascade_delete_activity,
            {"org_id": org_id},
            start_to_close_timeout=timedelta(hours=2),
            retry_policy=_ACTIVITY_RETRY_POLICY,
        )

        total_relational_deleted = sum(relational_result.get("deleted", {}).values())

        # 5. Delete root organization record
        org_purge_result = await workflow.execute_activity(
            final_purge_org_activity,
            {"org_id": org_id},
            start_to_close_timeout=timedelta(minutes=10),
            retry_policy=_ACTIVITY_RETRY_POLICY,
        )

        # 6. Record anonymous compliance proof in compliance_logs (NO PII)
        compliance_result = await workflow.execute_activity(
            record_compliance_audit_activity,
            {
                "org_id": org_id,
                "action": "gdpr_erasure",
                "status": "completed",
                "metadata": {
                    "purged_records": total_relational_deleted + total_vectors_deleted + 1,
                    "embeddings_deleted": total_vectors_deleted,
                    "cancelled_runs": cancelled_runs_result.get("cancelled_runs", 0),
                },
            },
            start_to_close_timeout=timedelta(minutes=10),
            retry_policy=_ACTIVITY_RETRY_POLICY,
        )

        logger.info(
            "Successfully completed OrganizationDeletionWorkflow for org %s (log_id: %s)",
            org_id,
            compliance_result.get("log_id"),
        )

        return {
            "status": "completed",
            "org_id": org_id,
            "cancelled_runs": cancelled_runs_result,
            "embeddings_purged": embeddings_purge_result,
            "code_embeddings_purged": code_embeddings_purge_result,
            "relational_purged": relational_result,
            "org_purged": org_purge_result,
            "compliance_log": compliance_result,
        }
