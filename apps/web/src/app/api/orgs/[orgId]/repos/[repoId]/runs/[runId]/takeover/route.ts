// Proxy route: delegates to the canonical run takeover handler.
// Note: `dynamic` config must be declared inline — Next.js disallows re-exporting it.
export { POST } from "@/app/api/runs/[runId]/takeover/route";

export const dynamic = "force-dynamic";
