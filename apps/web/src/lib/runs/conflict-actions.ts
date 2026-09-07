/** Task 184: POST helpers for the conflict-handoff alert (fetch injectable for tests). */

export interface ConflictActionResult {
  ok: boolean;
  error?: string;
}

async function postRunAction(
  fetchFn: typeof fetch,
  orgId: string,
  repoId: string,
  runId: string,
  action: "resolve-conflict" | "cancel"
): Promise<ConflictActionResult> {
  const res = await fetchFn(`/api/orgs/${orgId}/repos/${repoId}/runs/${runId}/${action}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  const data = (await res.json()) as { error?: string };
  return res.ok ? { ok: true } : { ok: false, error: data.error };
}

export async function postMarkResolved(
  fetchFn: typeof fetch,
  orgId: string,
  repoId: string,
  runId: string
): Promise<ConflictActionResult> {
  return postRunAction(fetchFn, orgId, repoId, runId, "resolve-conflict");
}

export async function postCancelRun(
  fetchFn: typeof fetch,
  orgId: string,
  repoId: string,
  runId: string
): Promise<ConflictActionResult> {
  return postRunAction(fetchFn, orgId, repoId, runId, "cancel");
}
