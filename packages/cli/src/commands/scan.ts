import * as p from "@clack/prompts";
import { apiFetch } from "../utils/api.js";
import { loadConfig, resolveBaseUrl } from "../utils/config.js";
import { getBranch, getDiff, parseDiff, preparePayload } from "../utils/git.js";
import { renderResult } from "../render.js";
import type { LocalScanResponse } from "@devorbyx/shared-types";

export interface ScanIo {
  log(m: string): void;
  err(m: string): void;
  exit(code: number): void;
  isTTY: boolean;
}

export async function runScan(
  opts: { ci?: boolean; org?: string; baseUrl?: string; cwd?: string },
  io: ScanIo
): Promise<void> {
  const cfg = loadConfig();
  if (!cfg.token) {
    io.err("Not authenticated. Run: devorbit auth login");
    io.exit(1);
    return;
  }
  if (!opts.org && !cfg.orgId) {
    io.err("No organization configured. Run: devorbit auth login --org <orgId>");
    io.exit(1);
    return;
  }

  let branch: string;
  let prepared: ReturnType<typeof preparePayload>;
  try {
    branch = getBranch(opts.cwd);
    prepared = preparePayload(parseDiff(getDiff(opts.cwd)));
  } catch {
    io.err("Not a git repository (or git unavailable).");
    io.exit(1);
    return;
  }

  const spin = opts.ci || !io.isTTY ? null : p.spinner();
  spin?.start(`Scanning ${prepared.files.length} changed file(s) on ${branch}…`);

  try {
    const result = await apiFetch<LocalScanResponse>(
      { token: cfg.token, baseUrl: resolveBaseUrl(opts.baseUrl) },
      "/api/v1/scan/local",
      {
        method: "POST",
        body: JSON.stringify({
          orgId: opts.org ?? cfg.orgId,
          branch,
          files: prepared.files,
          skippedFiles: prepared.skippedFiles,
        }),
      }
    );
    spin?.stop("Scan complete");
    renderResult(result, io.log);
    if (opts.ci && result.summary.strict > 0) io.exit(1);
  } catch (e) {
    spin?.stop("Failed");
    io.err(e instanceof Error ? e.message : String(e));
    io.exit(1); // fail closed — unverifiable state must block CI
  }
}
