"use client";

import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { AuditExportFormat } from "@/lib/audit-logs";

export interface ExportControlsProps {
  from: string;
  to: string;
  format: AuditExportFormat;
  isDownloading?: boolean;
  downloadDisabled?: boolean;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
  onFormatChange: (value: AuditExportFormat) => void;
  onDownload: () => void;
}

/** Renders the date range, format, and existing export action. */
export function ExportControls({
  from,
  to,
  format,
  isDownloading = false,
  downloadDisabled = false,
  onFromChange,
  onToChange,
  onFormatChange,
  onDownload,
}: ExportControlsProps): React.ReactElement {
  return (
    <div
      className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1fr)_10rem_auto] lg:items-end"
      data-testid="audit-export-controls"
    >
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="audit-export-from">From</Label>
          <Input
            id="audit-export-from"
            type="date"
            className="tabular-nums"
            value={from}
            max={to || undefined}
            onChange={(e) => onFromChange(e.target.value)}
            data-testid="audit-export-from"
          />
        </div>
        <div className="min-w-0 space-y-1.5">
          <Label htmlFor="audit-export-to">To</Label>
          <Input
            id="audit-export-to"
            type="date"
            className="tabular-nums"
            value={to}
            min={from || undefined}
            onChange={(e) => onToChange(e.target.value)}
            data-testid="audit-export-to"
          />
        </div>
      </div>

      <div className="min-w-0 space-y-1.5" data-testid="audit-export-format">
        <span className="block text-sm font-medium">Export format</span>
        <Select value={format} onValueChange={(v) => onFormatChange(v as AuditExportFormat)}>
          <SelectTrigger className="w-full" aria-label="Export format">
            <SelectValue placeholder="Format" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="csv">CSV</SelectItem>
            <SelectItem value="json">JSON</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Button
        onClick={onDownload}
        disabled={downloadDisabled || isDownloading}
        loading={isDownloading}
        className="justify-self-start"
        data-testid="audit-export-download"
      >
        <Download aria-hidden="true" className="size-4" />
        <span>Download</span>
      </Button>
    </div>
  );
}
