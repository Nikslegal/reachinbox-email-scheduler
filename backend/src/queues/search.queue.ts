import { Queue } from "bullmq";
import { redisConnection } from "../config/redis";
export interface EmailIndexJob { scheduledEmailId: string }
export const emailIndexQueue = new Queue<EmailIndexJob>("email-index", {
  connection: redisConnection,
  defaultJobOptions: { attempts: 8, backoff: { type: "exponential", delay: 2000 }, removeOnComplete: 1000, removeOnFail: 5000 },
});
