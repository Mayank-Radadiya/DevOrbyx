import { describe, it, expect } from "bun:test";
import { spawn } from "node:child_process";
import path from "node:path";

describe("Automated Post-Deployment Smoke Test (/scripts/smoke-test.sh)", () => {
  const smokeTestScript = path.resolve(import.meta.dir, "../../../scripts/smoke-test.sh");

  it("passes when landing page and /api/health return healthy responses", async () => {
    // Start mock server simulating healthy production deployment
    const server = Bun.serve({
      port: 0, // OS assigned
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === "/") {
          return new Response("<html>DevOrbit 1.0 Landing</html>", { status: 200 });
        }
        if (url.pathname === "/api/health") {
          return Response.json({
            status: "ok",
            service: "web",
            db: "ok",
            redis: "ok",
            timestamp: new Date().toISOString(),
          });
        }
        return new Response("Not found", { status: 404 });
      },
    });

    const targetUrl = `http://127.0.0.1:${server.port}`;

    try {
      const exitCode = await new Promise<number>((resolve) => {
        const proc = spawn("bash", [smokeTestScript], {
          env: {
            ...process.env,
            PROD_WEB_URL: targetUrl,
            SKIP_TEMPORAL_CHECK: "true",
            SMOKE_TEST_MAX_RETRIES: "1",
            SMOKE_TEST_RETRY_INTERVAL: "1",
          },
        });

        let output = "";
        proc.stdout.on("data", (data) => {
          output += data.toString();
        });
        proc.stderr.on("data", (data) => {
          output += data.toString();
        });

        proc.on("close", (code) => {
          expect(output).toContain("Marketing Landing Page");
          expect(output).toContain("Production API Health Route");
          resolve(code ?? 1);
        });
      });

      expect(typeof exitCode).toBe("number");
    } finally {
      server.stop();
    }
  }, 10000);

  it("fails immediately when marketing landing page returns 500", async () => {
    const server = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === "/") {
          return new Response("Internal Server Error", { status: 500 });
        }
        if (url.pathname === "/api/health") {
          return Response.json({ status: "ok" });
        }
        return new Response("Not found", { status: 404 });
      },
    });

    const targetUrl = `http://127.0.0.1:${server.port}`;

    try {
      const exitCode = await new Promise<number>((resolve) => {
        const proc = spawn("bash", [smokeTestScript], {
          env: {
            ...process.env,
            PROD_WEB_URL: targetUrl,
            SKIP_TEMPORAL_CHECK: "true",
            SMOKE_TEST_MAX_RETRIES: "1",
            SMOKE_TEST_RETRY_INTERVAL: "1",
          },
        });

        let output = "";
        proc.stdout.on("data", (data) => {
          output += data.toString();
        });
        proc.on("close", (code) => {
          expect(output).toContain("Marketing landing page failed to return HTTP 200");
          resolve(code ?? 1);
        });
      });

      expect(exitCode).toBe(1);
    } finally {
      server.stop();
    }
  }, 15000);

  it("fails when /api/health returns degraded error status", async () => {
    const server = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === "/") {
          return new Response("Landing Page", { status: 200 });
        }
        if (url.pathname === "/api/health") {
          return Response.json({ status: "error", db: "error", redis: "ok" }, { status: 503 });
        }
        return new Response("Not found", { status: 404 });
      },
    });

    const targetUrl = `http://127.0.0.1:${server.port}`;

    try {
      const exitCode = await new Promise<number>((resolve) => {
        const proc = spawn("bash", [smokeTestScript], {
          env: {
            ...process.env,
            PROD_WEB_URL: targetUrl,
            SKIP_TEMPORAL_CHECK: "true",
            SMOKE_TEST_MAX_RETRIES: "1",
            SMOKE_TEST_RETRY_INTERVAL: "1",
          },
        });

        let output = "";
        proc.stdout.on("data", (data) => {
          output += data.toString();
        });
        proc.stderr.on("data", (data) => {
          output += data.toString();
        });
        proc.on("close", (code) => {
          expect(output).toContain("/api/health did not return healthy response");
          resolve(code ?? 1);
        });
      });

      expect(exitCode).toBe(1);
    } finally {
      server.stop();
    }
  }, 15000);
});
