import * as Sentry from "@sentry/nextjs";
import { validateEnv } from "@devorbyx/configs/env";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Fail-fast boot guard: crash immediately if production env is misconfigured
    validateEnv();
    await import("../sentry.server.config");
  }

  if (process.env.NEXT_RUNTIME === "edge") {
    await import("../sentry.edge.config");
  }
}

export const onRequestError = Sentry.captureRequestError;
