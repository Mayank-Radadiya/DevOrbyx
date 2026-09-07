import asyncio
import logging
from datetime import timedelta
from typing import Any

from temporalio.client import Client
from temporalio.worker import Worker

from app.activities.audit_activities import (
    audit_orphaned_data_activity,
    emit_retention_alert_activity,
)
from app.activities.audit_streaming import (
    deactivate_audit_destination_activity,
    stream_audit_log_activity,
)
from app.activities.bigquery_activities import (
    extract_bigquery_deltas_activity,
    load_bigquery_tables_activity,
    transform_bigquery_deltas_activity,
)
from app.activities.budget_activities import rotate_budget_periods_activity
from app.activities.commit_summary import generate_commit_summary_activity
from app.activities.custom_rules import (
    fetch_active_custom_rules_activity,
    persist_custom_rule_violations_activity,
    scan_diff_for_custom_rules_activity,
)
from app.activities.data_export import (
    aggregate_user_data_activity,
    generate_and_upload_export_file_activity,
    notify_user_data_export_activity,
)
from app.activities.deletion_activities import (
    cancel_org_active_runs_activity,
    chunked_vector_purge_activity,
    final_purge_org_activity,
    record_compliance_audit_activity,
    relational_cascade_delete_activity,
)
from app.activities.dependency_scanning import (
    fetch_and_parse_lockfiles_activity,
    find_lockfiles_activity,
    persist_vulnerabilities_activity,
    query_osv_batch_activity,
)
from app.activities.docs_activities import (
    retrieve_all_docs_context_activity,
    retrieve_api_surface_context_activity,
    retrieve_architecture_context_activity,
    retrieve_modules_context_activity,
    retrieve_patterns_context_activity,
    save_docs_activity,
    synthesize_docs_activity,
)
from app.activities.docs_refresh import (
    commit_docs_patch_activity,
    create_docs_pr_activity,
    synthesize_docs_patch_activity,
)
from app.activities.email_activities import send_email_gate_notification_activity
from app.activities.embedding_activities import (
    chunk_codebase_activity,
    cleanup_clone_directory_activity,
    clear_repo_code_embeddings_activity,
    delete_code_embeddings_for_files_activity,
    embed_and_upsert_activity,
    fetch_and_filter_activity,
    fetch_and_filter_specific_files_activity,
)
from app.activities.github_activities import (
    extract_ci_failure_logs_activity,
    update_ci_failure_status_activity,
)
from app.activities.github_comment_activities import (
    create_issue_comment_activity,
    update_issue_comment_activity,
)
from app.activities.github_git_activities import (
    commit_fix_activity,
    create_fix_pr_activity,
    fetch_violation_context_activity,
    generate_fix_activity,
    mark_remediation_failed_activity,
)
from app.activities.incremental import (
    delete_file_embeddings_activity,
    fetch_specific_files_activity,
)
from app.activities.ingestion import (
    chunk_repo_activity,
    cleanup_clone_activity,
    clear_repo_embeddings_activity,
    clone_repo_activity,
    embed_and_store_activity,
    embed_project_artifacts_activity,
    emit_ingestion_event_activity,
    extract_and_embed_docs,
    sync_incremental_repo_config_activity,
    sync_repo_config_activity,
    update_repo_status,
)
from app.activities.ingestion_activities import (
    embed_and_upsert_activity as ingest_embed_and_upsert_activity,
)
from app.activities.ingestion_activities import (
    parse_and_chunk_activity,
    provision_and_clone_activity,
    teardown_sandbox_and_cleanup_activity,
    update_repo_ingestion_status_activity,
)
from app.activities.issue_triage import (
    generate_issue_triage_activity,
    publish_issue_triage_activity,
)
from app.activities.metrics_activities import (
    calculate_repo_metrics_activity,
    fetch_active_repo_ids_activity,
    upsert_repo_metrics_activity,
)
from app.activities.notifications import (
    dispatch_clarification_notification_activity,
    get_maintainer_recipients_activity,
    send_in_app_notification_activity,
)
from app.activities.pr_review import (
    fetch_pr_diff_activity,
    generate_ai_review_activity,
    publish_pr_review_activity,
)
from app.activities.rebase import mark_conflict_handoff, update_branch_activity
from app.activities.retention_activities import (
    cancel_in_flight_runs_activity,
    delete_expired_tokens_activity,
    hard_delete_expired_accounts_activity,
    prune_old_logs_activity,
    purge_org_data_activity,
    purge_repo_data_activity,
    purge_user_data_activity,
)
from app.activities.review_activities import preflight_review_activity
from app.activities.run_agent import execute_agent_loop_activity
from app.activities.run_execution import (
    cleanup_run_branch_activity,
    provision_sandbox_activity,
    teardown_sandbox_activity,
)
from app.activities.run_gate_b import (
    collect_sandbox_diff_activity,
    persist_gate_b_rejection_activity,
    rogue_agent_rollback_activity,
)
from app.activities.run_planning import (
    generate_work_plan_activity,
    get_gate_inputs_activity,
    persist_gate_a_rejection_activity,
    record_run_event_activity,
    regenerate_work_plan_activity,
    update_run_status_activity,
)
from app.activities.run_publish import create_pr_activity
from app.activities.run_testing import run_tests_activity
from app.activities.secret_scan import (
    dispatch_secret_alert_activity,
    fetch_commit_diff_activity,
    persist_leaked_secrets_activity,
    scan_diff_activity,
)
from app.activities.slack_notifications import send_slack_gate_notification_activity
from app.activities.storage_activities import (
    extract_archivable_batches_activity,
    purge_archived_batches_activity,
    upload_archive_batch_activity,
)
from app.activities.webhook_activities import (
    check_and_deactivate_webhook_activity,
    deliver_webhook_activity,
    log_webhook_delivery_activity,
    sign_webhook_payload_activity,
)
from app.core.config import settings
from app.core.sentry import SentryInterceptor, init_sentry
from app.workers.worker_health import (
    mark_heartbeat,
    mark_polling,
    mark_stopped,
    start_health_server,
)
from app.workflows.audit_streaming_workflow import AuditStreamingWorkflow
from app.workflows.bigquery_sync_workflow import (
    BIGQUERY_SYNC_SCHEDULE_ID,
    BigQuerySyncWorkflow,
    ensure_bigquery_sync_schedule,
)
from app.workflows.budget_rotation_workflow import (
    SCHEDULE_ID as BUDGET_ROTATION_SCHEDULE_ID,
)
from app.workflows.budget_rotation_workflow import (
    BudgetRotationWorkflow,
    ensure_budget_rotation_schedule,
)
from app.workflows.custom_rule_scan_workflow import CustomRuleScanWorkflow
from app.workflows.data_export_workflow import DataExportWorkflow
from app.workflows.deletion_workflow import OrganizationDeletionWorkflow
from app.workflows.dependency_scanning_workflow import DependencyScanWorkflow
from app.workflows.docs_refresh_workflow import DocsRefreshWorkflow
from app.workflows.docs_workflow import GenerateDocsWorkflow
from app.workflows.incremental_ingestion import IncrementalIngestWorkflow
from app.workflows.ingestion import RepoIngestionWorkflow
from app.workflows.ingestion_workflow import RepositoryIngestionWorkflow
from app.workflows.issue_triage import IssueTriageWorkflow
from app.workflows.log_retention_workflow import (
    AUDIT_ARCHIVE_SCHEDULE_ID,
    LogRetentionWorkflow,
    ensure_audit_archive_schedule,
)
from app.workflows.metrics_workflow import (
    DAILY_METRICS_SCHEDULE_ID,
    DailyMetricsWorkflow,
    ensure_daily_metrics_schedule,
)
from app.workflows.pr_review import PRReviewWorkflow
from app.workflows.rebase_workflow import RebaseWorkflow
from app.workflows.remediation_workflow import AutoFixWorkflow
from app.workflows.repo_indexing_workflow import (
    IncrementalIndexWorkflow,
    RepositoryIndexWorkflow,
)
from app.workflows.retention_cron import (
    RETENTION_SWEEP_SCHEDULE_ID,
    DailyRetentionSweepWorkflow,
    ensure_daily_retention_sweep_schedule,
)
from app.workflows.retention_workflow import (
    SCHEDULE_ID as RETENTION_SCHEDULE_ID,
)
from app.workflows.retention_workflow import (
    DataRetentionWorkflow,
    OrgPurgeWorkflow,
    UserPurgeWorkflow,
    ensure_retention_schedule,
)
from app.workflows.retention_workflows import RepoDisconnectCleanupWorkflow
from app.workflows.run_workflow import RunWorkflow
from app.workflows.secret_scanning_workflow import SecretScanWorkflow
from app.workflows.webhook_dispatch_workflow import WebhookDispatchWorkflow

logger = logging.getLogger("devorbyx.workers.ingestion")

INGESTION_TASK_QUEUE = "devorbyx-ingestion-queue"

ALL_INGESTION_ACTIVITIES: list[Any] = [
    update_repo_status,
    clone_repo_activity,
    chunk_repo_activity,
    embed_and_store_activity,
    extract_and_embed_docs,
    sync_repo_config_activity,
    sync_incremental_repo_config_activity,
    cleanup_clone_activity,
    clear_repo_embeddings_activity,
    delete_file_embeddings_activity,
    fetch_specific_files_activity,
    embed_project_artifacts_activity,
    emit_ingestion_event_activity,
    generate_issue_triage_activity,
    publish_issue_triage_activity,
    fetch_pr_diff_activity,
    generate_ai_review_activity,
    publish_pr_review_activity,
    generate_commit_summary_activity,
    send_in_app_notification_activity,
    dispatch_clarification_notification_activity,
    send_slack_gate_notification_activity,
    send_email_gate_notification_activity,
    get_maintainer_recipients_activity,
    generate_work_plan_activity,
    regenerate_work_plan_activity,
    update_run_status_activity,
    get_gate_inputs_activity,
    persist_gate_a_rejection_activity,
    record_run_event_activity,
    provision_sandbox_activity,
    teardown_sandbox_activity,
    cleanup_run_branch_activity,
    execute_agent_loop_activity,
    collect_sandbox_diff_activity,
    persist_gate_b_rejection_activity,
    rogue_agent_rollback_activity,
    run_tests_activity,
    preflight_review_activity,
    create_pr_activity,
    update_branch_activity,
    mark_conflict_handoff,
    create_issue_comment_activity,
    update_issue_comment_activity,
    fetch_active_repo_ids_activity,
    calculate_repo_metrics_activity,
    upsert_repo_metrics_activity,
    prune_old_logs_activity,
    delete_expired_tokens_activity,
    hard_delete_expired_accounts_activity,
    cancel_in_flight_runs_activity,
    purge_org_data_activity,
    purge_repo_data_activity,
    purge_user_data_activity,
    audit_orphaned_data_activity,
    emit_retention_alert_activity,
    fetch_violation_context_activity,
    generate_fix_activity,
    commit_fix_activity,
    create_fix_pr_activity,
    mark_remediation_failed_activity,
    stream_audit_log_activity,
    deactivate_audit_destination_activity,
    sign_webhook_payload_activity,
    deliver_webhook_activity,
    log_webhook_delivery_activity,
    check_and_deactivate_webhook_activity,
    aggregate_user_data_activity,
    generate_and_upload_export_file_activity,
    notify_user_data_export_activity,
    rotate_budget_periods_activity,
    find_lockfiles_activity,
    fetch_and_parse_lockfiles_activity,
    query_osv_batch_activity,
    persist_vulnerabilities_activity,
    fetch_commit_diff_activity,
    scan_diff_activity,
    persist_leaked_secrets_activity,
    dispatch_secret_alert_activity,
    fetch_active_custom_rules_activity,
    scan_diff_for_custom_rules_activity,
    persist_custom_rule_violations_activity,
    synthesize_docs_patch_activity,
    commit_docs_patch_activity,
    create_docs_pr_activity,
    fetch_and_filter_activity,
    chunk_codebase_activity,
    embed_and_upsert_activity,
    delete_code_embeddings_for_files_activity,
    clear_repo_code_embeddings_activity,
    fetch_and_filter_specific_files_activity,
    cleanup_clone_directory_activity,
    provision_and_clone_activity,
    parse_and_chunk_activity,
    ingest_embed_and_upsert_activity,
    teardown_sandbox_and_cleanup_activity,
    update_repo_ingestion_status_activity,
    cancel_org_active_runs_activity,
    chunked_vector_purge_activity,
    relational_cascade_delete_activity,
    final_purge_org_activity,
    record_compliance_audit_activity,
    extract_archivable_batches_activity,
    upload_archive_batch_activity,
    purge_archived_batches_activity,
    extract_bigquery_deltas_activity,
    transform_bigquery_deltas_activity,
    load_bigquery_tables_activity,
    extract_ci_failure_logs_activity,
    update_ci_failure_status_activity,
    retrieve_architecture_context_activity,
    retrieve_modules_context_activity,
    retrieve_api_surface_context_activity,
    retrieve_patterns_context_activity,
    retrieve_all_docs_context_activity,
    synthesize_docs_activity,
    save_docs_activity,
]


ALL_INGESTION_WORKFLOWS: list[Any] = [
    RepoIngestionWorkflow,
    RepositoryIngestionWorkflow,
    IncrementalIngestWorkflow,
    IssueTriageWorkflow,
    PRReviewWorkflow,
    RunWorkflow,
    RebaseWorkflow,
    AutoFixWorkflow,
    DailyMetricsWorkflow,
    DataRetentionWorkflow,
    DailyRetentionSweepWorkflow,
    OrgPurgeWorkflow,
    OrganizationDeletionWorkflow,
    RepoDisconnectCleanupWorkflow,
    UserPurgeWorkflow,
    AuditStreamingWorkflow,
    WebhookDispatchWorkflow,
    DataExportWorkflow,
    BudgetRotationWorkflow,
    DependencyScanWorkflow,
    SecretScanWorkflow,
    CustomRuleScanWorkflow,
    DocsRefreshWorkflow,
    GenerateDocsWorkflow,
    RepositoryIndexWorkflow,
    IncrementalIndexWorkflow,
    LogRetentionWorkflow,
    BigQuerySyncWorkflow,
]


DEFAULT_GRACEFUL_SHUTDOWN_TIMEOUT: timedelta = timedelta(minutes=15)


def create_ingestion_worker(
    client: Client,
    task_queue: str | None = None,
    graceful_shutdown_timeout: timedelta | None = None,
) -> Worker:
    """Creates a configured Temporal Worker for the repository ingestion queue.

    Registers RepoIngestionWorkflow, IncrementalIngestWorkflow, and IssueTriageWorkflow.
    Configured with graceful_shutdown_timeout (default 15 minutes) to ensure active
    sandboxes and activities finish cleanly before termination.
    """
    tq = task_queue or getattr(settings, "TEMPORAL_TASK_QUEUE", INGESTION_TASK_QUEUE)
    timeout = (
        graceful_shutdown_timeout
        if graceful_shutdown_timeout is not None
        else DEFAULT_GRACEFUL_SHUTDOWN_TIMEOUT
    )
    return Worker(
        client,
        task_queue=tq,
        workflows=ALL_INGESTION_WORKFLOWS,
        activities=ALL_INGESTION_ACTIVITIES,
        interceptors=[SentryInterceptor()],
        graceful_shutdown_timeout=timeout,
    )


async def run_ingestion_worker(
    temporal_address: str | None = None,
    task_queue: str | None = None,
    graceful_shutdown_timeout: timedelta | None = None,
    shutdown_event: asyncio.Event | None = None,
) -> None:
    """Connects to Temporal server and begins polling with graceful shutdown."""
    init_sentry()
    address = temporal_address or getattr(settings, "TEMPORAL_ADDRESS", "localhost:7233")
    tq = task_queue or getattr(settings, "TEMPORAL_TASK_QUEUE", INGESTION_TASK_QUEUE)

    logger.info("Connecting Temporal worker client to %s...", address)
    client = await Client.connect(address)

    worker = create_ingestion_worker(
        client,
        task_queue=tq,
        graceful_shutdown_timeout=graceful_shutdown_timeout,
    )
    logger.info("Ingestion worker active and listening on task queue: '%s'", tq)

    # Task 152: health sidecar reports polling liveness on $WORKER_HEALTH_PORT/health.
    try:
        start_health_server()
    except Exception as health_err:
        logger.warning("Worker health sidecar failed to start; continuing: %s", health_err)
    mark_polling(task_queue=tq, temporal_address=address)

    async def _heartbeat_loop() -> None:
        while True:
            await asyncio.sleep(15)
            mark_heartbeat()

    heartbeat_task = asyncio.create_task(_heartbeat_loop())

    try:
        await ensure_daily_metrics_schedule(client, task_queue=tq)
        logger.info("Daily repo-metrics cron schedule ensured ('%s')", DAILY_METRICS_SCHEDULE_ID)
    except Exception as sched_err:
        logger.warning(
            "Failed to ensure daily repo-metrics schedule; continuing without it: %s",
            sched_err,
        )

    try:
        await ensure_retention_schedule(client, task_queue=tq)
        logger.info("Data-retention cron schedule ensured ('%s')", RETENTION_SCHEDULE_ID)
    except Exception as sched_err:
        logger.warning(
            "Failed to ensure data-retention schedule; continuing without it: %s",
            sched_err,
        )

    try:
        await ensure_daily_retention_sweep_schedule(client, task_queue=tq)
        logger.info("Daily retention sweep schedule ensured ('%s')", RETENTION_SWEEP_SCHEDULE_ID)
    except Exception as sched_err:
        logger.warning(
            "Failed to ensure daily retention sweep schedule; continuing without it: %s",
            sched_err,
        )

    try:
        await ensure_budget_rotation_schedule(client, task_queue=tq)
        logger.info("Budget-rotation cron schedule ensured ('%s')", BUDGET_ROTATION_SCHEDULE_ID)
    except Exception as sched_err:
        logger.warning(
            "Failed to ensure budget-rotation schedule; continuing without it: %s",
            sched_err,
        )

    try:
        await ensure_audit_archive_schedule(client, task_queue=tq)
        logger.info("Audit-log-archive cron schedule ensured ('%s')", AUDIT_ARCHIVE_SCHEDULE_ID)
    except Exception as sched_err:
        logger.warning(
            "Failed to ensure audit-log-archive schedule; continuing without it: %s",
            sched_err,
        )

    try:
        await ensure_bigquery_sync_schedule(client, task_queue=tq)
        logger.info("BigQuery sync cron schedule ensured ('%s')", BIGQUERY_SYNC_SCHEDULE_ID)
    except Exception as sched_err:
        logger.warning(
            "Failed to ensure BigQuery sync schedule; continuing without it: %s",
            sched_err,
        )

    shutdown_task = None
    if shutdown_event is not None:

        async def _shutdown_watcher() -> None:
            await shutdown_event.wait()
            logger.info(
                "Initiating graceful shutdown: stopping polling and draining active tasks..."
            )
            await worker.shutdown()

        shutdown_task = asyncio.create_task(_shutdown_watcher())

    try:
        await worker.run()
    finally:
        if shutdown_task and not shutdown_task.done():
            shutdown_task.cancel()
        mark_stopped()
        heartbeat_task.cancel()
        logger.info("Temporal worker shutdown complete. Clean exit achieved.")


if __name__ == "__main__":
    logging.basicConfig(level=logging.INFO)
    asyncio.run(run_ingestion_worker())
