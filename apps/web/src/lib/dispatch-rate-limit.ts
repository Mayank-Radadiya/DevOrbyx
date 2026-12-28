import { checkMultiRateLimit, createRateLimitResponse } from "./rate-limit";

/**
 * Charge the authenticated actor and resolved tenant even if the proxy checked the request.
 * Separate keys prevent a proxy IP, session or path check from spending this budget twice.
 */
export async function limitDispatch(
  userId: string,
  orgId: string,
  tier: "plan_generation" | "run_creation"
) {
  const result = await checkMultiRateLimit([
    { key: `dispatch:${userId}`, tier, type: "user" },
    { key: `dispatch:${orgId}`, tier, type: "org" },
  ]);
  if (result.allowed) return null;
  return createRateLimitResponse(
    result,
    tier === "plan_generation"
      ? "Rate limit exceeded for plan generation. Please slow down to preserve LLM capacity."
      : "Rate limit exceeded for run creation. Please wait before dispatching new runs."
  );
}
