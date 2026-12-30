import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import WebhooksError from "../src/app/dashboard/[slug]/settings/webhooks/error";
import { Dialog } from "../src/components/ui/dialog";
import {
  CreateWebhookDialog,
  CreateWebhookForm,
  WebhookSecretDisplay,
} from "../src/components/webhooks/create-webhook-dialog";
import { DeliveryLogsContent } from "../src/components/webhooks/delivery-logs-sheet";
import { DeleteWebhookContent, WebhookList } from "../src/components/webhooks/webhook-list";
import type { SerializedSafeWebhook, WebhookDeliveryEntry } from "../src/lib/validations/webhook";

const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testWebhookId = "e1111111-1111-1111-1111-111111111111";

const sampleWebhook: SerializedSafeWebhook = {
  id: testWebhookId,
  orgId: testOrgId,
  url: "https://hooks.slack.com/services/T000/B000/a-very-long-token-segment-that-should-truncate",
  events: ["pr_review.completed", "guardrail.violation"],
  isActive: true,
  createdAt: new Date("2026-02-01T09:00:00Z").toISOString(),
};

const sampleDeliveries: WebhookDeliveryEntry[] = [
  {
    id: "d2222222-2222-2222-2222-222222222222",
    webhookId: testWebhookId,
    eventType: "guardrail.violation",
    statusCode: 500,
    success: false,
    payload: { violation: "hardcoded-credential", prNumber: 42 },
    responseBody: "Internal Server Error",
    createdAt: new Date("2026-02-01T10:00:00Z").toISOString(),
  },
  {
    id: "d3333333-3333-3333-3333-333333333333",
    webhookId: testWebhookId,
    eventType: "pr_review.completed",
    statusCode: 200,
    success: true,
    payload: { prNumber: 41 },
    responseBody: null,
    createdAt: new Date("2026-02-01T09:00:00Z").toISOString(),
  },
];

describe("CreateWebhookDialog UI", () => {
  it("renders the form with URL input and one checkbox per supported event", () => {
    const html = renderToString(
      React.createElement(
        Dialog,
        { open: true },
        React.createElement(CreateWebhookForm, {
          onSubmit: () => {},
          onCancel: () => {},
        })
      )
    );

    expect(html).toContain('id="webhook-url"');
    expect(html).toContain('for="webhook-url"');
    expect(html).toContain('aria-labelledby="webhook-event-group-label"');
    expect(html).toContain('role="checkbox"');
    expect(html).toContain("Add Outbound Webhook");
    expect(html).toContain("webhook-event-checkbox-pr_review.completed");
    expect(html).toContain("webhook-event-checkbox-guardrail.violation");
    expect(html).toContain("Create Webhook");
  });

  it("renders validation error message when provided", () => {
    const html = renderToString(
      React.createElement(
        Dialog,
        { open: true },
        React.createElement(CreateWebhookForm, {
          onSubmit: () => {},
          onCancel: () => {},
          errorMessage: "Validation failed",
        })
      )
    );

    expect(html).toContain("Validation failed");
    expect(html).toContain('role="alert"');
  });

  it("displays the one-time signing secret with a stark warning and copy affordance", () => {
    const html = renderToString(
      React.createElement(
        Dialog,
        { open: true },
        React.createElement(WebhookSecretDisplay, {
          secret: "wh_sec_123",
          onDone: () => {},
        })
      )
    );

    expect(html).toContain("wh_sec_123");
    expect(html).toContain("You won&#x27;t be able to see it again!");
    expect(html).toContain("copy-webhook-secret-button");
    expect(html).toContain("Copy");
  });

  it("never persists or re-renders the secret on a fresh dialog mount (ephemerality)", () => {
    // A freshly-mounted form (as after Close + reopen) must not contain any
    // previously shown secret. The secret lives solely in dialog-local state
    // and handleCleanClose wipes it on every close path.
    const freshFormHtml = renderToString(
      React.createElement(
        Dialog,
        { open: true },
        React.createElement(CreateWebhookForm, {
          onSubmit: () => {},
          onCancel: () => {},
        })
      )
    );

    expect(freshFormHtml).not.toContain("wh_sec_123");
    expect(freshFormHtml).toContain("create-webhook-form");

    // The closed dialog renders nothing at all — no hidden secret markup
    const closedHtml = renderToString(
      React.createElement(CreateWebhookDialog, {
        orgId: testOrgId,
        open: false,
        onOpenChange: () => {},
        onCreated: () => {},
      })
    );
    expect(closedHtml).toBe("");
  });
});

describe("DeliveryLogsContent UI", () => {
  it("lists delivery attempts with event type, status code, and success/failure badges", () => {
    const html = renderToString(
      React.createElement(DeliveryLogsContent, {
        webhookUrl: sampleWebhook.url,
        deliveries: sampleDeliveries,
      })
    );

    expect(html).toContain("delivery-logs-list");
    expect(html).toContain("guardrail.violation");
    expect(html).toContain("pr_review.completed");
    expect(html).toContain(">200<");
    expect(html).toContain(">500<");
    expect(html).toContain("bg-tint-success text-success");
    expect(html).toContain("bg-tint-danger text-danger");
    expect(html).toContain("tabular-nums");
  });

  it("expands a row to reveal the raw JSON payload and response body", () => {
    const html = renderToString(
      React.createElement(DeliveryLogsContent, {
        webhookUrl: sampleWebhook.url,
        deliveries: sampleDeliveries,
        expandedId: sampleDeliveries[0].id,
      })
    );

    expect(html).toContain(`delivery-detail-${sampleDeliveries[0].id}`);
    expect(html).toContain(`aria-controls="delivery-detail-${sampleDeliveries[0].id}"`);
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain("focus-visible:outline-ring");
    expect(html).toContain("hardcoded-credential");
    expect(html).toContain("Internal Server Error");
    // Non-expanded row keeps its detail hidden
    expect(html).not.toContain(`delivery-detail-${sampleDeliveries[1].id}`);
  });

  it("shows an empty state when there are no deliveries", () => {
    const html = renderToString(
      React.createElement(DeliveryLogsContent, {
        webhookUrl: sampleWebhook.url,
        deliveries: [],
      })
    );

    expect(html).toContain("No deliveries recorded yet.");
    expect(html).toContain('data-slot="empty-state"');
  });

  it("truncates long webhook URLs in the header", () => {
    const html = renderToString(
      React.createElement(DeliveryLogsContent, {
        webhookUrl: sampleWebhook.url,
        deliveries: [],
      })
    );

    expect(html).toContain("truncate");
    expect(html).toContain(sampleWebhook.url);
  });
});

describe("WebhookList UI", () => {
  it("renders configured endpoints with truncated URLs, event badges, and actions", () => {
    const html = renderToString(
      React.createElement(WebhookList, {
        orgId: testOrgId,
        initialWebhooks: [sampleWebhook],
      })
    );

    expect(html).toContain("add-webhook-button");
    expect(html).toContain("Add Webhook");
    expect(html).toContain(`webhook-url-${testWebhookId}`);
    expect(html).toContain(sampleWebhook.url);
    expect(html).toContain(`view-logs-${testWebhookId}`);
    expect(html).toContain("View Logs");
    expect(html).toContain('aria-label="Outbound webhook endpoints table scroll area"');
    expect(html).toContain('tabindex="0"');
    expect(html).not.toContain("wh_sec_123");
    expect(html).toContain(`delete-webhook-${testWebhookId}`);
    expect(html).toContain("pr_review.completed");
    expect(html).toContain("guardrail.violation");
  });

  it("uses CSS truncation for the URL column so long URLs cannot break the table", () => {
    const html = renderToString(
      React.createElement(WebhookList, {
        orgId: testOrgId,
        initialWebhooks: [sampleWebhook],
      })
    );

    // max-w-72 table cell + block truncate mono span
    expect(html).toContain("max-w-72");
    expect(html).toContain("block truncate font-mono");
  });

  it("shows an empty state when no webhooks are configured", () => {
    const html = renderToString(
      React.createElement(WebhookList, {
        orgId: testOrgId,
        initialWebhooks: [],
      })
    );

    expect(html).toContain("No webhooks configured.");
  });

  it("renders the delete confirmation content with destructive copy", () => {
    const html = renderToString(
      React.createElement(
        Dialog,
        { open: true },
        React.createElement(DeleteWebhookContent, {
          webhookUrl: sampleWebhook.url,
          onConfirm: () => {},
          onCancel: () => {},
        })
      )
    );

    expect(html).toContain("Delete Outbound Webhook");
    expect(html).toContain("permanently destroyed");
    expect(html).toContain("confirm-delete-webhook-button");
  });
});

it("renders delivery loading and failure with the existing retry selector", () => {
  const props = { webhookUrl: sampleWebhook.url, deliveries: null, onRetry() {} };
  const loading = renderToString(
    React.createElement(DeliveryLogsContent, { ...props, isLoading: true })
  );
  expect(loading).toContain('role="status"');
  expect(loading).toContain("Loading delivery history");
  expect(loading).toContain("motion-reduce:animate-none");
  const error = renderToString(
    React.createElement(DeliveryLogsContent, { ...props, error: "Unable to load delivery logs." })
  );
  expect(error).toContain('role="alert"');
  expect(error).toContain("retry-deliveries-button");
});

it("keeps the webhook error inside the workspace landmark", () => {
  const html = renderToString(React.createElement(WebhooksError, { retry: () => {} }));
  expect(html.match(/<h1[ >]/g)).toHaveLength(1);
  expect(html).not.toMatch(/<main[ >]/);
  expect(html).toContain('role="alert"');
});
