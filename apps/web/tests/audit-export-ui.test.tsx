import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { describe, expect, it, spyOn } from "bun:test";
import { readFileSync } from "node:fs";
import { act } from "react";
import { renderToString } from "react-dom/server";
import postcss from "postcss";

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

import AuditExportError from "../src/app/dashboard/[slug]/settings/audit/error";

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
    expect(html).toContain('for="audit-export-from"');
    expect(html).toContain('for="audit-export-to"');
    expect(html).toContain('aria-label="Export format"');
    expect(html).toContain("focus-visible:ring-ring");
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
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('role="status"');
    expect(html).toContain("motion-reduce:animate-none");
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

it("renders a route failure with one heading, an alert, and a retry control", () => {
  const html = renderToString(<AuditExportError retry={() => {}} />);
  expect(html.match(/<h1[ >]/g)).toHaveLength(1);
  expect(html).not.toMatch(/<main[ >]/);
  expect(html).toContain('role="alert"');
  expect(html).toContain(">Audit export</h1>");
  expect(html).toContain(">Try again</button>");
});

it("keeps the preview in the loading state until the request settles and renders error, empty and populated results", async () => {
  GlobalRegistrator.register({ url: "http://localhost" });
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const { createRoot } = await import("react-dom/client");
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  let finishRequest: (response: Response) => void = () => {};
  const request = spyOn(globalThis, "fetch").mockImplementation(
    Object.assign(
      () =>
        new Promise<Response>((resolve) => {
          finishRequest = resolve;
        }),
      { preconnect() {} }
    )
  );

  try {
    await act(async () => root.render(<AuditPreviewTable orgId={ORG} from="2026-08-01" />));
    expect(container.querySelector('[role="status"]')?.textContent).toContain(
      "Loading audit preview"
    );

    await act(async () => finishRequest(Response.json({}, { status: 500 })));
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "Unable to load audit preview"
    );
    await act(async () => container.querySelector("button")?.click());
    expect(request).toHaveBeenCalledTimes(2);

    await act(async () => finishRequest(Response.json([])));
    expect(container.querySelector('[data-slot="empty-state"]')?.textContent).toContain(
      "No audit records"
    );

    await act(async () => root.render(<AuditPreviewTable orgId={ORG} from="2026-08-02" />));
    await act(async () => finishRequest(Response.json([ledgerRow(1)])));
    const region = container.querySelector('[role="region"]');
    expect(region?.getAttribute("tabindex")).toBe("0");
    expect(region?.classList.contains("overflow-x-auto")).toBe(true);
    expect(region?.classList.contains("focus-visible:ring-ring")).toBe(true);
    expect(region?.textContent).toContain("owner@acme.com");
    expect(container.querySelector('[role="alert"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    request.mockRestore();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
    await GlobalRegistrator.unregister();
  }
});

const themeCss = postcss.parse(
  readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8")
);

function themeColors(mode: "light" | "dark") {
  const colors = new Map<string, number>();
  for (const selector of mode === "dark" ? [":root", ".dark"] : [":root"]) {
    themeCss.walkRules(selector, (rule) => {
      rule.walkDecls(/^--/, ({ prop, value }) => {
        if (!/^#[0-9a-f]{6}$/i.test(value)) return;
        const [r, g, b] = [1, 3, 5].map((index) => {
          const s = parseInt(value.slice(index, index + 2), 16) / 255;
          return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        colors.set(prop.slice(2), 0.2126 * r + 0.7152 * g + 0.0722 * b);
      });
    });
  }
  return colors;
}

for (const mode of ["light", "dark"] as const) {
  it(`meets ${mode} contrast for settings text, status badges, buttons and focus rings`, () => {
    const colors = themeColors(mode);
    function check(foreground: string, background: string, minimum: number) {
      const a = colors.get(foreground);
      const b = colors.get(background);
      if (a === undefined || b === undefined) {
        throw new Error(`Missing contrast token for ${foreground} on ${background}`);
      }
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      expect(ratio, `${foreground} on ${background}`).toBeGreaterThanOrEqual(minimum);
    }

    for (const background of ["bg", "surface"]) {
      for (const label of ["text", "text-muted", "success", "warning", "danger", "accent"]) {
        check(label, background, 4.5);
      }
      check("border-control", background, 3);
    }
    check("on-accent", "accent", 4.5);
    check("bg", "danger", 4.5);
  });
}
