import { spyOn } from "bun:test";
import { db } from "../../src/db";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Runs a binding transaction against the test's existing org update mock. */
export function mockUnclaimedInstallationTransaction() {
  return spyOn(db, "transaction").mockImplementation(async (run) => {
    const tx = {
      select: () => ({
        from: () => ({ where: () => ({ limit: async () => [] }) }),
      }),
      update: db.update.bind(db),
    };
    return run(tx as unknown as Transaction);
  });
}
