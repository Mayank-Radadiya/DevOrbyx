import { handlePushEvent, type GitHubPushPayload } from "./webhooks/push";
import { handleIssuesEvent, type GitHubIssuesPayload } from "./webhooks/issues";
import { handleInstallationEvent, type GitHubInstallationPayload } from "./webhooks/installation";
import { handlePullRequestEvent, type GitHubPullRequestPayload } from "./webhooks/pull_request";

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
