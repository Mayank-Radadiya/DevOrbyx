import { afterEach, beforeEach, spyOn } from "bun:test";
import { Connection } from "@temporalio/client";

/** Exercises workflow fallbacks without waiting on a Temporal connection. */
export function mockUnavailableTemporal(): void {
  let connection: ReturnType<typeof spyOn<typeof Connection, "connect">>;

  beforeEach(() => {
    connection = spyOn(Connection, "connect").mockRejectedValue(new Error("Temporal unavailable"));
  });

  afterEach(() => connection.mockRestore());
}
