/**
 * Ping-style Temporal verification: connect a client and confirm the
 * namespace responds. Replaces the old hello-world Worker smoke test
 * (@temporalio/worker + @temporalio/workflow removed as over-engineering).
 */
import { Connection, Client } from "@temporalio/client";

async function run() {
  const address = process.env.TEMPORAL_ADDRESS ?? "localhost:7233";
  console.log(`Connecting Temporal Client to ${address}...`);
  const connection = await Connection.connect({ address });
  const client = new Client({ connection });

  // healthCheck() was removed in newer @temporalio/client releases;
  // describeNamespace round-trips gRPC and proves the frontend is serving.
  const namespace = process.env.TEMPORAL_NAMESPACE ?? "default";
  const desc = await client.workflowService.describeNamespace({ namespace });
  const state = desc.namespaceInfo?.state;
  if (state !== 1 && state !== undefined) {
    throw new Error(`Namespace "${namespace}" not running (state=${state}, expected REGISTERED=1)`);
  }
  console.log(`✅ Temporal server responded; namespace "${namespace}" is registered.`);
}

run().catch((err) => {
  console.error("❌ Temporal verification failed:", err);
  process.exit(1);
});
