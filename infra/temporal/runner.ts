import { Connection, Client } from "@temporalio/client";
import { Worker } from "@temporalio/worker";
import * as activities from "./activities";
import { helloWorldWorkflow } from "./workflows";

async function run() {
  console.log("Starting Temporal Worker...");
  const worker = await Worker.create({
    workflowsPath: require.resolve("./workflows"),
    activities,
    taskQueue: "devorbyx-task-queue",
  });

  const workerPromise = worker.run();

  try {
    console.log("Connecting Temporal Client...");
    const connection = await Connection.connect({ address: "localhost:7233" });
    const client = new Client({ connection });

    console.log("Executing helloWorldWorkflow...");
    const handle = await client.workflow.start(helloWorldWorkflow, {
      args: ["DevOrbyx"],
      taskQueue: "devorbyx-task-queue",
      workflowId: `hello-world-${Date.now()}`,
    });

    const result = await handle.result();
    console.log(`✅ Temporal workflow executed successfully! Result: ${result}`);

    if (result !== "Hello, DevOrbyx!") {
      throw new Error(`Unexpected workflow output: ${result}`);
    }
  } finally {
    console.log("Shutting down Temporal Worker...");
    worker.shutdown();
    await workerPromise;
  }
}

run().catch((err) => {
  console.error("❌ Temporal verification failed:", err);
  process.exit(1);
});
