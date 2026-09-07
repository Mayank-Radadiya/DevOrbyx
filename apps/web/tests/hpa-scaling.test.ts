import { describe, it, expect } from "bun:test";
import { spawn } from "node:child_process";
import path from "node:path";

describe("Temporal Worker HPA Scaling Test Suite (Task 188)", () => {
  const scriptPath = path.resolve(import.meta.dir, "../../../scripts/test-hpa-scaling.sh");

  it("calculates desired replica scaling accurately based on target utilization", () => {
    // Kubernetes HPA scaling algorithm:
    // desiredReplicas = Math.ceil(currentReplicas * (currentMetricValue / targetMetricValue))
    const calculateDesiredReplicas = (
      currentReplicas: number,
      currentUtilization: number,
      targetUtilization: number
    ) => {
      return Math.ceil(currentReplicas * (currentUtilization / targetUtilization));
    };

    // Baseline: 3 pods, 70% threshold, 85% load -> ceil(3 * 85/70) = ceil(3.64) = 4
    expect(calculateDesiredReplicas(3, 85, 70)).toBe(4);

    // High spike: 3 pods, 70% threshold, 140% load -> ceil(3 * 140/70) = 6
    expect(calculateDesiredReplicas(3, 140, 70)).toBe(6);

    // Extreme spike: 3 pods, 70% threshold, 210% load -> ceil(3 * 210/70) = 9
    expect(calculateDesiredReplicas(3, 210, 70)).toBe(9);

    // Below threshold: no scale up
    expect(calculateDesiredReplicas(3, 60, 70)).toBe(3);
  });

  it("executes scripts/test-hpa-scaling.sh in mock mode and verifies scaling assertion", async () => {
    const exitCode = await new Promise<number>((resolve) => {
      const proc = spawn("bash", [scriptPath, "--mock", "--threshold", "70"], {
        env: {
          ...process.env,
        },
      });

      let stdout = "";
      proc.stdout.on("data", (data) => {
        stdout += data.toString();
      });

      proc.on("close", (code) => {
        expect(stdout).toContain("DevOrbit Temporal HPA Scaling Verification");
        expect(stdout).toContain("Threshold crossed: 85% > 70%");
        expect(stdout).toContain("scaled deployment 'devorbit-worker' from 3 to 4 pods");
        expect(stdout).toContain("[SUCCESS] HPA scaling test passed");
        resolve(code ?? 1);
      });
    });

    expect(exitCode).toBe(0);
  });

  it("fails scaling assertion if CPU threshold is higher than peak simulated load", async () => {
    const exitCode = await new Promise<number>((resolve) => {
      // Threshold 95 is higher than simulated 85%
      const proc = spawn("bash", [scriptPath, "--mock", "--threshold", "95"], {
        env: {
          ...process.env,
        },
      });

      let stdout = "";
      proc.stdout.on("data", (data) => {
        stdout += data.toString();
      });

      proc.on("close", (code) => {
        expect(stdout).toContain("[FAILURE] Simulated CPU did not cross threshold");
        resolve(code ?? 0);
      });
    });

    expect(exitCode).toBe(1);
  });
});
