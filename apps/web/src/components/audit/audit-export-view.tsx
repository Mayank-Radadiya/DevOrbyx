"use client";

import { useCallback, useState } from "react";
import { toastManager } from "@/components/ui/toast";
import {
  buildAuditLedgerExportUrl,
  downloadAuditExport,
  type AuditExportFormat,
} from "@/lib/audit-logs";
import { ExportControls } from "./export-controls";
import { AuditPreviewTable } from "./preview-table";

import { defaultAuditExportRange } from "./export-range";

/** Connects the export controls to the ledger preview and download. */
export function AuditExportView({ orgId, initialRange }: {
  orgId: string;
  initialRange?: ReturnType<typeof defaultAuditExportRange>;
}): React.ReactElement {
  const [initial] = useState(() => initialRange ?? defaultAuditExportRange());
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [format, setFormat] = useState<AuditExportFormat>("csv");
  const [previewCount, setPreviewCount] = useState(0);
  const [isDownloading, setIsDownloading] = useState(false);

  const handleCountChange = useCallback((count: number) => {
    setPreviewCount(count);
  }, []);

  const handleDownload = useCallback(async () => {
    setIsDownloading(true);
    try {
      const url = buildAuditLedgerExportUrl(orgId, { from, to }, format);
      await downloadAuditExport(url, `audit_export.${format}`);
      toastManager.add({
        title: "Export downloaded",
        description: `Audit log exported as ${format.toUpperCase()}.`,
        type: "success",
      });
    } catch {
      toastManager.add({
        title: "Export failed",
        description: "Unable to download audit export. Please try again.",
        type: "error",
      });
    } finally {
      setIsDownloading(false);
    }
  }, [orgId, from, to, format]);

  return (
    <div className="space-y-4">
      <ExportControls
        from={from}
        to={to}
        format={format}
        isDownloading={isDownloading}
        downloadDisabled={previewCount === 0}
        onFromChange={setFrom}
        onToChange={setTo}
        onFormatChange={setFormat}
        onDownload={handleDownload}
      />
      <p className="text-muted-foreground text-xs">
        Preview shows the first 20 entries for the selected range. Download exports the full range
        (capped at 90 days).
      </p>
      <AuditPreviewTable orgId={orgId} from={from} to={to} onCountChange={handleCountChange} />
    </div>
  );
}
