export type GuardrailSeverityValue = "info" | "warning" | "strict";

export interface LocalScanViolation {
  guardrailId: string | null;
  guardrailName: string;
  severity: GuardrailSeverityValue;
  file: string;
  line: number | null;
  message: string;
}

export interface LocalScanSkippedFile {
  path: string;
  reason: string;
}

export interface LocalScanResponse {
  engine: "ai" | "heuristic-fallback" | "none";
  clean: boolean;
  summary: { strict: number; warning: number; info: number };
  violations: LocalScanViolation[];
  scannedFiles: number;
  skippedFiles: LocalScanSkippedFile[];
}
