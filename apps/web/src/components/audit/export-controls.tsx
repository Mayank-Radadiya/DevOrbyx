"use client";

import { Download, Loader2 } from "lucide-react";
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
      className="flex flex-col gap-3 sm:flex-row sm:items-end"
      data-testid="audit-export-controls"
    >
      <div className="grid flex-1 grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="audit-export-from">From</Label>
          <Input
            id="audit-export-from"
            type="date"
            value={from}
            max={to || undefined}
            onChange={(e) => onFromChange(e.target.value)}
            data-testid="audit-export-from"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="audit-export-to">To</Label>
          <Input
            id="audit-export-to"
            type="date"
            value={to}
            min={from || undefined}
            onChange={(e) => onToChange(e.target.value)}
            data-testid="audit-export-to"
          />
        </div>
      </div>

      <div className="space-y-1.5 sm:w-40" data-testid="audit-export-format">
        <Label>Format</Label>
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
        className="gap-1.5 sm:w-auto"
        data-testid="audit-export-download"
      >
        {isDownloading ? (
          <Loader2 className="size-4 animate-spin" />
        ) : (
          <Download className="size-4" />
        )}
        <span>Download</span>
      </Button>
    </div>
  );
}
