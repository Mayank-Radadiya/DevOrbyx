import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import AuditStreamingError from "../src/app/dashboard/[slug]/settings/audit-streaming/error";
import {
  AUDIT_STREAMING_COLUMNS,
  AuditSettingsTableSkeleton,
} from "../src/components/audit/settings-table";
import { Dialog } from "../src/components/ui/dialog";
import { EnterprisePaywallCard } from "../src/app/dashboard/[slug]/settings/audit-streaming/page";
import {
  AuditStreamingTable,
  DeleteDestinationContent,
} from "../src/components/audit-streaming/audit-streaming-table";
import { CreateDestinationForm } from "../src/components/audit-streaming/create-destination-dialog";
import type { SerializedSafeAuditDestination } from "../src/lib/validations/audit-destination";

const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testOrgSlug = "acme-corp";

const sampleDestinations: SerializedSafeAuditDestination[] = [
  {
    id: "dest-1",
    orgId: testOrgId,
    provider: "datadog",
    endpointUrl: "https://http-intake.logs.datadoghq.com/api/v2/logs",
    authToken: "••••••••",
    isActive: true,
    createdAt: new Date("2026-02-01T09:00:00Z").toISOString(),
    updatedAt: new Date("2026-02-01T09:00:00Z").toISOString(),
  },
  {
    id: "dest-2",
    orgId: testOrgId,
    provider: "splunk",
    endpointUrl: "https://splunk-hec.corp.com:8088/services/collector/event",
    authToken: "••••••••",
    isActive: false,
    createdAt: new Date("2026-02-02T10:00:00Z").toISOString(),
    updatedAt: new Date("2026-02-02T10:00:00Z").toISOString(),
  },
];

describe("Task 118: Audit Log Streaming UI Suite", () => {
  describe("EnterprisePaywallCard Component", () => {
    it("renders the enterprise feature paywall with upgrade CTA", () => {
      const html = renderToString(
        React.createElement(EnterprisePaywallCard, { orgSlug: testOrgSlug })
      );

      expect(html).toContain("Real-Time Audit Log Streaming (SIEM Integration)");
      expect(html).toContain("Enterprise Feature");
      expect(html).toContain("AES-256-GCM Encryption");
      expect(html).toContain("Event-Driven Delivery");
      expect(html).toContain("Failover &amp; Circuit Breaking");
      expect(html).toContain(`/dashboard/${testOrgSlug}/settings/billing`);
      expect(html).toContain("Upgrade Plan");
    });
  });

  describe("AuditStreamingTable Component", () => {
    it("renders empty state when no destinations are configured", () => {
      const html = renderToString(
        React.createElement(AuditStreamingTable, {
          orgId: testOrgId,
          orgSlug: testOrgSlug,
          initialDestinations: [],
        })
      );

      expect(html).toContain('data-slot="empty-state"');
      expect(html).toContain("No SIEM Destinations Configured");
      expect(html).toContain("Forward organization security audit logs in real-time");
      expect(html).toContain("Configure First Destination");
      expect(html).toContain("Add Destination");
    });

    it("renders table with destinations, provider badges, and masked tokens", () => {
      const html = renderToString(
        React.createElement(AuditStreamingTable, {
          orgId: testOrgId,
          orgSlug: testOrgSlug,
          initialDestinations: sampleDestinations,
        })
      );

      // Provider Badges
      expect(html).toContain("Datadog");
      expect(html).toContain("Splunk HEC");

      // Endpoint URLs
      expect(html).toContain("https://http-intake.logs.datadoghq.com/api/v2/logs");
      expect(html).toContain("https://splunk-hec.corp.com:8088/services/collector/event");

      // Masked tokens
      expect(html).toContain("••••••••");

      // Active / Paused status badges
      expect(html).toContain("Active");
      expect(html).toContain("Paused");
      expect(html).toContain("bg-tint-success text-success");
      expect(html).toContain("bg-tint-warning text-warning");
      expect(html).toContain('aria-label="SIEM streaming destinations table scroll area"');
      expect(html).toContain('tabindex="0"');

      // Row actions
      expect(html).toContain("Pause");
      expect(html).toContain("Resume");
    });
  });

  describe("CreateDestinationForm Component", () => {
    it("renders dialog form inputs for SIEM provider, ingest URL, and auth token", () => {
      const html = renderToString(
        React.createElement(
          Dialog,
          { open: true },
          React.createElement(CreateDestinationForm, {
            provider: "datadog",
            onProviderChange: () => {},
            endpointUrl: "",
            onEndpointUrlChange: () => {},
            authToken: "",
            onAuthTokenChange: () => {},
            onSubmit: () => {},
            onCancel: () => {},
            isLoading: false,
            errorMessage: null,
          })
        )
      );

      expect(html).toContain("Add SIEM Streaming Destination");
      expect(html).toContain("SIEM Platform / Provider");
      expect(html).toContain("Datadog Logs API");
      expect(html).toContain("Splunk HEC");
      expect(html).toContain("Custom HTTPS Webhook");
      expect(html).toContain("Ingest Endpoint URL");
      expect(html).toContain("Encrypted at rest with AES-256-GCM");
      expect(html).toContain("Save Destination");
      for (const id of [
        "destination-provider-select",
        "destination-url-input",
        "destination-token-input",
      ]) {
        expect(html).toContain(`for="${id}"`);
      }
      expect(html).toContain('type="password"');
      expect(html).toContain('aria-describedby="destination-token-description"');
    });

    it("renders validation error message when present", () => {
      const html = renderToString(
        React.createElement(
          Dialog,
          { open: true },
          React.createElement(CreateDestinationForm, {
            provider: "datadog",
            onProviderChange: () => {},
            endpointUrl: "",
            onEndpointUrlChange: () => {},
            authToken: "",
            onAuthTokenChange: () => {},
            onSubmit: () => {},
            onCancel: () => {},
            isLoading: false,
            errorMessage: "Invalid endpoint URL format",
          })
        )
      );

      expect(html).toContain("Invalid endpoint URL format");
      expect(html).toContain('role="alert"');
    });
  });

  describe("DeleteDestinationContent Component", () => {
    it("renders delete confirmation with destination URL warning", () => {
      const html = renderToString(
        React.createElement(
          Dialog,
          { open: true },
          React.createElement(DeleteDestinationContent, {
            destinationUrl: sampleDestinations[0].endpointUrl,
            onConfirm: async () => {},
            onCancel: () => {},
            isDeleting: false,
          })
        )
      );

      expect(html).toContain("Remove SIEM Destination");
      expect(html).toContain(sampleDestinations[0].endpointUrl);
      expect(html).toContain("DevOrbyx will immediately cease forwarding audit logs");
      expect(html).toContain("Remove Endpoint");
    });
  });
});

it("renders a labeled destination skeleton and a route-level error", () => {
  const loading = renderToString(
    React.createElement(AuditSettingsTableSkeleton, {
      columns: AUDIT_STREAMING_COLUMNS,
      label: "Loading SIEM destinations…",
      withToolbar: true,
    })
  );
  expect(loading).toContain('aria-busy="true"');
  expect(loading).toContain('role="status"');
  expect(loading).toContain("motion-reduce:animate-none");

  const error = renderToString(React.createElement(AuditStreamingError, { retry: () => {} }));
  expect(error).toContain('role="alert"');
  expect(error.match(/<h1[ >]/g)).toHaveLength(1);
  expect(error).not.toMatch(/<main[ >]/);
});
