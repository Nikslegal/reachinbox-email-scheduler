
import { Queue } from "bullmq";
import { redisConnection } from "../config/redis";

export interface EmailJobData {
  scheduledEmailId: string;
  campaignId: string;
  emailAccountId: string;
  recipientEmail: string;
  recipientName?: string;
  subject: string;
  body: string;
}

export const emailQueue = new Queue<EmailJobData>("email-queue", {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: {
      type: "exponential",
      delay: 5000,
    },
    removeOnComplete: 1000,
    removeOnFail: 5000,
  },
});
