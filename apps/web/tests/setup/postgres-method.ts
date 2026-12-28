import type { client } from "@/db";

/** Replaces a pool method for a test and returns a function that restores it. */
export function mockPostgresMethod<Method extends "unsafe" | "begin">(
  pool: typeof client,
  method: Method,
  implementation: (typeof client)[Method]
): () => void {
  const original = Object.getOwnPropertyDescriptor(pool, method);
  if (!original) throw new Error(`Missing PostgreSQL pool method: ${method}`);

  // The guarded pool wraps methods on every read, so Bun's spyOn misses the driver property.
  Object.defineProperty(pool, method, { ...original, value: implementation });
  return () => {
    Object.defineProperty(pool, method, original);
  };
}
