import { describe, expect, it } from "bun:test";
import { budgetForPlan, PLAN_LLM_BUDGETS } from "../src/lib/litellm-admin";

describe("Task 161: plan → LiteLLM virtual-key budget", () => {
  it("maps pro to a positive monthly budget and free to zero", () => {
    expect(PLAN_LLM_BUDGETS.pro).toBeGreaterThan(0);
    expect(budgetForPlan("pro")).toBe(PLAN_LLM_BUDGETS.pro);
    expect(budgetForPlan("free")).toBe(0);
  });

  it("is case-insensitive and defaults unknown plans to zero", () => {
    expect(budgetForPlan("Pro")).toBe(PLAN_LLM_BUDGETS.pro);
    expect(budgetForPlan("unknown-tier")).toBe(0);
    expect(budgetForPlan(null)).toBe(0);
  });
});
