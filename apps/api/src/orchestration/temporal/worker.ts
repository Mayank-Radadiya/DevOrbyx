import { Worker } from '@temporalio/worker';
import * as activities from './activities';

export async function runWorker() {
  const worker = await Worker.create({
    workflowsPath: require.resolve('./workflows'),
    activities,
    taskQueue: 'devorbyx-task-queue',
  });

  return worker;
}
