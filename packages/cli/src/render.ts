import chalk from "chalk";
import type { LocalScanResponse } from "@devorbyx/shared-types";

const LABEL = {
  strict: ["CRITICAL", chalk.red],
  warning: ["WARNING", chalk.yellow],
  info: ["INFO", chalk.cyan],
} as const;

export function renderResult(r: LocalScanResponse, log: (m: string) => void): void {
  for (const v of r.violations) {
    const [label, color] = LABEL[v.severity] ?? LABEL.info;
    log(
      `${color(`[${label}]`)} ${v.file}${v.line != null ? `:${v.line}` : ""} — ${v.message} (${v.guardrailName})`
    );
  }
  if (r.skippedFiles.length > 0) {
    log("");
    for (const s of r.skippedFiles) log(chalk.dim(`  skipped ${s.path} (${s.reason})`));
  }
  log("");
  if (r.clean) log(chalk.green("✔ Clean — no guardrail violations."));
  else
    log(
      chalk.red(
        `✖ ${r.summary.strict} critical · ${r.summary.warning} warning · ${r.summary.info} info`
      )
    );
  if (r.engine === "heuristic-fallback")
    log(chalk.yellow("⚠ AI evaluation unavailable — deterministic checks only."));
}
