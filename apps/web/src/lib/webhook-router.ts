import { handlePushEvent, type GitHubPushPayload } from "./webhooks/push";
import { handleIssuesEvent, type GitHubIssuesPayload } from "./webhooks/issues";
import { handleInstallationEvent, type GitHubInstallationPayload } from "./webhooks/installation";
import {
  handlePullRequestEvent,
  recordMergedPRLeadTime,
  recordMergedPRSizeMetrics,
  type GitHubPullRequestPayload,
} from "./webhooks/pull_request";
import {
  handlePullRequestReviewEvent,
  type GitHubPullRequestReviewPayload,
} from "./webhooks/pull_request_review";
import {
  handleIssueCommentEvent,
  handlePullRequestReviewCommentEvent,
} from "./webhooks/pr_comments";
import { sweepNegotiationQueue } from "./pr_negotiation";
import {
  handleDeploymentStatusEvent,
  type GitHubDeploymentStatusPayload,
} from "./webhooks/deployment_status";
import {
  handleCheckRunEvent,
  handleWorkflowRunEvent,
  type GitHubCheckRunPayload,
  type GitHubWorkflowRunPayload,
} from "./webhooks/ci_failures";
import { recordRoiMetric } from "./roi/persist";

/**
 * Centralized Asynchronous Webhook Processor
 *
 * Receives validated GitHub webhook events from the receiver route and dispatches
 * them for asynchronous processing without blocking the incoming webhook response.
 *
 * Specific event handlers for push, pull_request, issues, and installation lifecycle events
 * are routed through here.
 */
export async function processWebhookAsync(
  event: string,
  payload: Record<string, unknown>,
  deliveryId?: string | null
): Promise<void> {
  const action = typeof payload?.action === "string" ? payload.action : undefined;
  const eventIdentifier = action ? `${event}.${action}` : event;
  const deliveryInfo = deliveryId ? ` [delivery: ${deliveryId}]` : "";

  console.log(`Received GitHub webhook: ${eventIdentifier}${deliveryInfo}`);

  switch (event) {
    case "push":
      // Task 50: Code ingestion and branch indexing pipeline
      await handlePushEvent(payload as unknown as GitHubPushPayload);
      break;
    case "issues":
      // Task 51: Issue state synchronization and autonomous AI triage dispatch
      await handleIssuesEvent(payload as unknown as GitHubIssuesPayload);
      break;
    case "pull_request":
      // Task 63: PR review workflow dispatch
      await handlePullRequestEvent(payload as unknown as GitHubPullRequestPayload);
      // Tasks 160-162: teardown preview on merge AND close-without-merge (both paths).
      try {
        const pr = payload as unknown as {
          action?: string;
          pull_request?: { merged?: boolean; head?: { ref?: string; repo?: { id?: number } } };
          repository?: { id?: number };
        };
        const repoId = pr.repository?.id;
        if (pr.action === "closed" && repoId && pr.pull_request?.head?.repo?.id === repoId) {
          const { teardownPreviewByBranch } = await import("./preview-teardown");
          await teardownPreviewByBranch(
            pr.pull_request?.head?.ref,
            pr.pull_request?.merged ? "merged" : "closed",
            String(repoId)
          );
        }
      } catch (err) {
        console.error("[Preview] teardown on PR close failed:", err);
      }
      // Task 133: DORA lead-time capture for merged pull requests
      await recordMergedPRLeadTime(payload as unknown as GitHubPullRequestPayload);
      // Task 135: code quality size/churn capture for merged pull requests
      await recordMergedPRSizeMetrics(payload as unknown as GitHubPullRequestPayload);
      // Task 197: AI ROI capture for merged pull requests (log-only failures)
      try {
        await recordRoiMetric(payload as unknown as GitHubPullRequestPayload);
      } catch (error) {
        console.error("[ROI] recordRoiMetric threw, continuing webhook processing:", error);
      }
      break;
    case "pull_request_review":
      // Task 135: review turnaround capture
      await handlePullRequestReviewEvent(payload as unknown as GitHubPullRequestReviewPayload);
      break;
    case "pull_request_review_comment":
      // Tasks 170-172: queue inline review feedback on DevOrbit PRs, drain inline.
      await handlePullRequestReviewCommentEvent(payload);
      try {
        await sweepNegotiationQueue(5);
      } catch (err) {
        console.error("[PR Negotiation] inline sweep failed, cron retries:", err);
      }
      break;
    case "issue_comment": {
      // Task 173: /devorbit approve|reject commands win over negotiation —
      // a command is an explicit control action, never review feedback.
      try {
        const { handleDevorbitCommentCommand } = await import("./github/commands");
        const cmd = await handleDevorbitCommentCommand(payload);
        if (cmd.handled) {
          console.log(
            `[ChatOps] /devorbit command ${cmd.status}${cmd.reason ? `: ${cmd.reason}` : ""}${deliveryInfo}`
          );
          break;
        }
      } catch (err) {
        console.error("[ChatOps] command handling failed, falling through:", err);
      }
      // Tasks 170-172: PR-scoped comments only; issue chatter stays on triage path.
      await handleIssueCommentEvent(payload);
      try {
        await sweepNegotiationQueue(5);
      } catch (err) {
        console.error("[PR Negotiation] inline sweep failed, cron retries:", err);
      }
      break;
    }
    case "deployment_status":
      // Task 133: DORA production deployment frequency capture
      await handleDeploymentStatusEvent(payload as unknown as GitHubDeploymentStatusPayload);
      break;
    case "check_run":
      // Task 185: external CI failure ingestion for the "Fix with DevOrbit" CTA
      await handleCheckRunEvent(payload as unknown as GitHubCheckRunPayload);
      break;
    case "workflow_run":
      // Task 185: external CI failure ingestion for the "Fix with DevOrbit" CTA
      await handleWorkflowRunEvent(payload as unknown as GitHubWorkflowRunPayload);
      break;
    case "installation":
    case "installation_repositories":
      // Task 52: GitHub App installation lifecycle and repository sync
      await handleInstallationEvent(payload as unknown as GitHubInstallationPayload, event);
      break;
    default:
      // Other events are acknowledged and ignored safely
      break;
  }
}
