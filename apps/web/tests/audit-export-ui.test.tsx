import { describe, expect, it } from "bun:test";
import { renderToString } from "react-dom/server";

import {
  buildAuditLedgerExportUrl,
  buildAuditLedgerPreviewUrl,
  buildAuditLogsExportUrl,
  downloadAuditExport,
  type AuditLedgerEntry,
} from "../src/lib/audit-logs";
import { parseLedgerPreview } from "../src/components/audit/preview-table";
import { ExportControls } from "../src/components/audit/export-controls";
import { AuditPreviewTable } from "../src/components/audit/preview-table";
import { AuditExportView } from "../src/components/audit/audit-export-view";

const ORG = "org-123";

function ledgerRow(i: number): AuditLedgerEntry {
  return {
    run_id: `run-${i}`,
    authorizer: "owner@acme.com",
    plan: { steps: [{ action: "apply_patch" }] },
    changes: "Edited src/index.ts",
    cost: 1.25,
    outcome: "completed",
    created_at: "2026-08-22T10:00:00.000Z",
  };
}

describe("Task 196: audit ledger export URL builders", () => {
  it("builds the Task 195 ledger download URL with range + format", () => {
    expect(buildAuditLedgerExportUrl(ORG, { from: "2026-08-01", to: "2026-08-31" }, "csv")).toBe(
      `/api/orgs/${ORG}/audit-export?from=2026-08-01&to=2026-08-31&format=csv`
    );
    expect(buildAuditLedgerExportUrl(ORG, {}, "json")).toBe(
      `/api/orgs/${ORG}/audit-export?format=json`
    );
  });

  it("builds the preview URL as ledger JSON for the range", () => {
    expect(buildAuditLedgerPreviewUrl(ORG, { from: "2026-08-01", to: "2026-08-31" })).toBe(
      `/api/orgs/${ORG}/audit-export?from=2026-08-01&to=2026-08-31&format=json`
    );
  });

  it("keeps the legacy audit-logs CSV link intact for the logs table", () => {
    expect(buildAuditLogsExportUrl(ORG)).toBe(`/api/orgs/${ORG}/audit-logs/export?days=30`);
  });
});

describe("Task 196: ledger preview parsing (first 20)", () => {
  it("slices the bare ledger array to 20 entries", () => {
    const rows = Array.from({ length: 25 }, (_, i) => ledgerRow(i));
    const preview = parseLedgerPreview(rows);
    expect(preview.length).toBe(20);
    expect(preview[0].run_id).toBe("run-0");
    expect(preview[19].run_id).toBe("run-19");
  });

  it("returns [] for non-array payloads", () => {
    expect(parseLedgerPreview({ logs: [] })).toEqual([]);
    expect(parseLedgerPreview(null)).toEqual([]);
  });
});

describe("Task 196: export controls render", () => {
  const noop = () => {};

  it("renders date inputs, format selector, and Download button", () => {
    const html = renderToString(
      <ExportControls
        from="2026-08-01"
        to="2026-08-31"
        format="csv"
        isDownloading={false}
        downloadDisabled={false}
        onFromChange={noop}
        onToChange={noop}
        onFormatChange={noop}
        onDownload={noop}
      />
    );
    expect(html).toContain('type="date"');
    expect(html).toContain("Download");
    expect(html).toContain("CSV");
  });

  it("disables Download when the preview is empty", () => {
    const html = renderToString(
      <ExportControls
        from="2026-08-01"
        to="2026-08-31"
        format="json"
        isDownloading={false}
        downloadDisabled
        onFromChange={noop}
        onToChange={noop}
        onFormatChange={noop}
        onDownload={noop}
      />
    );
    expect(html).toContain("disabled");
  });
});

describe("Task 196: preview table render", () => {
  const noop = () => {};

  it("renders ledger column headers while loading", () => {
    const html = renderToString(<AuditPreviewTable orgId={ORG} onCountChange={noop} />);
    for (const header of [
      "Authorizer",
      "Plan summary",
      "Changed",
      "Cost",
      "Outcome",
      "Timestamp",
    ]) {
      expect(html).toContain(header);
    }
    expect(html).toContain("Loading audit preview");
  });
});

describe("Task 196: export view render", () => {
  it("renders controls, range note, and preview region", () => {
    const html = renderToString(<AuditExportView orgId={ORG} />);
    expect(html).toContain("Download");
    expect(html).toContain("first 20 entries");
    expect(html).toContain("audit-preview-table");
  });
});

describe("Task 196: export download failure", () => {
  it("throws on non-OK export responses", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response("nope", { status: 500 })) as unknown as typeof fetch;
    try {
      let threw = false;
      try {
        await downloadAuditExport(`/api/orgs/${ORG}/audit-export?format=csv`, "audit_export.csv");
      } catch {
        threw = true;
      }
      expect(threw).toBe(true);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
