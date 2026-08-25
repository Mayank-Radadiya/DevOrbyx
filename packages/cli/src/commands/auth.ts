import * as p from "@clack/prompts";
import { ApiError, apiFetch } from "../utils/api.js";
import { resolveBaseUrl, saveConfig } from "../utils/config.js";

interface VerifyResponse {
  valid: boolean;
  user: { email: string; name?: string | null };
  orgs: { id: string; name: string; role: string }[];
}

export interface Io {
  log(m: string): void;
  warn(m: string): void;
}

export async function runLogin(
  opts: { token?: string; org?: string; baseUrl?: string },
  io: Io
): Promise<number> {
  let token = opts.token;
  if (!token) {
    const answer = await p.password({ message: "Paste your personal access token (do_pat_…)" });
    if (p.isCancel(answer)) {
      p.cancel("Cancelled");
      return 1;
    }
    token = answer;
  }

  const baseUrl = resolveBaseUrl(opts.baseUrl);
  const s = p.spinner();
  s.start("Verifying token…");
  try {
    const res = await apiFetch<VerifyResponse>({ token, baseUrl }, "/api/v1/auth/verify");
    const orgId = opts.org ?? res.orgs[0]?.id;
    saveConfig({ token, orgId, baseUrl });
    s.stop(`Authenticated as ${res.user.email}`);
    for (const o of res.orgs)
      io.log(`  • ${o.name} — ${o.role}${o.id === orgId ? "  (default)" : ""}`);
    if (!orgId) io.warn("No organizations found — `devorbit scan` will need --org <id>");
    return 0;
  } catch (e) {
    s.stop("Failed");
    io.warn(e instanceof ApiError ? e.message : String(e));
    return 1;
  }
}
