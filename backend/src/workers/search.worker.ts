import { Worker } from "bullmq";
import { redisConnection } from "../config/redis";
import { emailIndexQueue, EmailIndexJob } from "../queues/search.queue";
import { indexScheduledEmail } from "../services/search.service";

export const emailIndexWorker = new Worker<EmailIndexJob>("email-index", async (job) => {
  await indexScheduledEmail(job.data.scheduledEmailId);
}, { connection: redisConnection, concurrency: 3 });

emailIndexWorker.on("failed", (job, error) => console.error(`Email index job ${job?.id} failed:`, error.message));

export async function enqueueEmailIndex(id: string) {
  if (!process.env.ELASTICSEARCH_URL) return;
  await emailIndexQueue.add("index-email", { scheduledEmailId: id }, { jobId: `index-${id}-${Date.now()}` });
}
