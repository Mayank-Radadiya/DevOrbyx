// ponytail: mirrors apps/api/app/services/cost_estimator.py heuristic
// (lines x K tokens, fixed input/output split); replace with real
// agent_event_logs usage once LLM_CALL events flow.

export const PRICING_TABLE: Record<string, { inputPer1kUsd: number; outputPer1kUsd: number }> = {
  "claude-3-5-sonnet-20240620": { inputPer1kUsd: 0.003, outputPer1kUsd: 0.015 },
  "gpt-4o": { inputPer1kUsd: 0.0025, outputPer1kUsd: 0.01 },
  "gpt-4o-mini": { inputPer1kUsd: 0.00015, outputPer1kUsd: 0.0006 },
  "text-embedding-3-small": { inputPer1kUsd: 0.00002, outputPer1kUsd: 0.00002 },
};

const DEFAULT_PRICING = PRICING_TABLE["gpt-4o"];
const TOKENS_PER_LINE = 150;
const INPUT_SHARE = 0.7;
const MIN_FACTOR = 0.6;
const MAX_FACTOR = 1.6;
const FALLBACK_LINES_PER_STEP = 200;
const RAG_TOKENS_PER_CHUNK = 512;

const COMPLEXITY_MULTIPLIER: Record<string, number> = { low: 0.9, medium: 1.0, high: 1.2 };
const DEFAULT_COMPLEXITY_MULTIPLIER = COMPLEXITY_MULTIPLIER.medium;

export interface CostEstimate {
  model: string;
  steps: { id: string; minUsd: number; maxUsd: number }[];
  totalMinUsd: number;
  totalMaxUsd: number;
}

function pricing(modelName: string | null | undefined) {
  return (modelName && PRICING_TABLE[modelName]) || DEFAULT_PRICING;
}

function planLines(plan: Record<string, unknown> | null): number {
  if (!plan) return 0;
  const total = plan.estimatedTotalLines;
  if (typeof total === "number" && total > 0) return Math.floor(total);
  const steps = Array.isArray(plan.steps) ? plan.steps : [];
  if (steps.length === 0) return 0;
  const files = steps.reduce(
    (n, s) =>
      n +
      (Array.isArray((s as Record<string, unknown>).files)
        ? (s as { files: unknown[] }).files.length
        : 0),
    0
  );
  return files * 80 || steps.length * FALLBACK_LINES_PER_STEP;
}

function costForTokens(
  tokens: number,
  price: { inputPer1kUsd: number; outputPer1kUsd: number }
): number {
  const inputCost = ((tokens * INPUT_SHARE) / 1000) * price.inputPer1kUsd;
  const outputCost = ((tokens * (1 - INPUT_SHARE)) / 1000) * price.outputPer1kUsd;
  return Math.round((inputCost + outputCost) * 10000) / 10000;
}

function complexityMultiplier(plan: Record<string, unknown>): number {
  const risk = (plan.riskAssessment ?? plan.risk_assessment) as Record<string, unknown> | undefined;
  const blast = risk && typeof risk === "object" ? (risk.blastRadius ?? risk.blast_radius) : null;
  return typeof blast === "string"
    ? (COMPLEXITY_MULTIPLIER[blast.toLowerCase()] ?? DEFAULT_COMPLEXITY_MULTIPLIER)
    : DEFAULT_COMPLEXITY_MULTIPLIER;
}

export function estimateRunCost(
  plan: Record<string, unknown> | null,
  modelName: string | null | undefined,
  ragChunks?: number | null
): CostEstimate {
  const empty: CostEstimate = {
    model: modelName || "gpt-4o",
    steps: [],
    totalMinUsd: 0,
    totalMaxUsd: 0,
  };
  if (!plan) return empty;
  const lines = planLines(plan);
  if (lines <= 0) return empty;

  const price = pricing(modelName);
  const tokens = lines * TOKENS_PER_LINE + Math.max(0, ragChunks ?? 0) * RAG_TOKENS_PER_CHUNK;
  const mid = costForTokens(tokens, price) * complexityMultiplier(plan);
  const steps = Array.isArray(plan.steps) ? (plan.steps as Record<string, unknown>[]) : [];
  const totalFiles = steps.reduce((n, s) => n + (Array.isArray(s.files) ? s.files.length : 0), 0);
  return {
    model: modelName || "gpt-4o",
    steps: steps.map((s, i) => {
      const share = totalFiles > 0 && Array.isArray(s.files) ? s.files.length / totalFiles : 0;
      const stepMid = Math.round(mid * share * 10000) / 10000;
      return {
        id: String(s.id ?? `step-${i + 1}`),
        minUsd: Math.round(stepMid * MIN_FACTOR * 10000) / 10000,
        maxUsd: Math.round(stepMid * MAX_FACTOR * 10000) / 10000,
      };
    }),
    totalMinUsd: Math.round(mid * MIN_FACTOR * 100) / 100,
    totalMaxUsd: Math.round(mid * MAX_FACTOR * 100) / 100,
  };
}
