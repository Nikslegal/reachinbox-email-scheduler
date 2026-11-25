
import { Worker, Job } from "bullmq";
import { redisConnection } from "../config/redis";
import { prisma } from "../lib/prisma";
import { sendEmail } from "../services/email.service";
import { EmailJobData } from "../queues/email.queue";
import { env } from "../config/env";
import { DelayedError } from "bullmq";
import { reserveSendSlot } from "../services/send-gate.service";
import { notifySenderLimit } from "../services/slack.service";
import { enqueueEmailIndex } from "./search.worker";

// Automatically complete a campaign when no emails remain pending
const updateCampaignCompletion = async (campaignId: string) => {
  const remainingEmails = await prisma.scheduledEmail.count({
    where: {
      campaignId,
      status: {
        in: ["PENDING", "QUEUED", "SENDING"],
      },
    },
  });

  if (remainingEmails === 0) {
    await prisma.emailCampaign.updateMany({
      where: {
        id: campaignId,
        status: {
          in: ["SCHEDULED", "RUNNING"],
        },
      },
      data: {
        status: "COMPLETED",
      },
    });
  }
};

const processEmail = async (job: Job<EmailJobData>) => {
  const {
    scheduledEmailId,
    recipientEmail,
    subject,
    body,
    emailAccountId,
    campaignId,
  } = job.data;

  try {
    // Check campaign status before processing
    const campaign = await prisma.emailCampaign.findUnique({
      where: { id: campaignId },
      select: { status: true, userId: true, hourlyLimit: true, delaySeconds: true },
    });

    if (!campaign || campaign.status === "CANCELLED") {
      await prisma.scheduledEmail.update({
        where: { id: scheduledEmailId },
        data: { status: "CANCELLED" },
      });
      return;
    }

    if (campaign.status === "PAUSED") {
      await prisma.scheduledEmail.update({
        where: { id: scheduledEmailId },
        data: { status: "PENDING" },
      });
      return;
    }

    // Find the active sender account
    const senderAccount = await prisma.emailAccount.findFirst({
      where: {
        id: emailAccountId,
        isActive: true,
      },
    });

    if (!senderAccount) {
      throw new Error("Sender email account not found or inactive");
    }

    // Atomic claim prevents concurrent duplicate jobs from sending the same row.
    const claim = await prisma.scheduledEmail.updateMany({
      where: { id: scheduledEmailId, status: { in: ["QUEUED", "PENDING"] } },
      data: { status: "SENDING", attempts: job.attemptsMade + 1 },
    });
    if (claim.count === 0) {
      const current = await prisma.scheduledEmail.findUnique({ where: { id: scheduledEmailId }, select: { status: true } });
      if (current?.status === "SENT") return;
      if (current?.status === "SENDING") return;
      return;
    }

    const effectiveHourlyLimit = Math.min(campaign.hourlyLimit, senderAccount.hourlyLimit);
    const slot = await reserveSendSlot(senderAccount.id, effectiveHourlyLimit, Math.max(env.MIN_SEND_DELAY_SECONDS, campaign.delaySeconds));
    if (!slot.allowed) {
      await prisma.scheduledEmail.update({ where: { id: scheduledEmailId }, data: { status: "QUEUED", scheduledAt: new Date(Date.now() + slot.waitMs) } });
      await enqueueEmailIndex(scheduledEmailId).catch((indexError) => console.error("Unable to enqueue delayed indexing:", indexError));
      await prisma.emailLog.create({ data: { scheduledEmailId, eventType: "QUEUED", message: `Rate limit reached; retrying in ${Math.ceil(slot.waitMs / 1000)} seconds` } });
      if (slot.limitedByHourlyCap) await notifySenderLimit(campaign.userId, senderAccount.email, effectiveHourlyLimit);
      await job.moveToDelayed(Date.now() + slot.waitMs, job.token ?? "");
      throw new DelayedError();
    }

    await prisma.emailLog.create({ data: { scheduledEmailId, eventType: job.attemptsMade ? "RETRIED" : "QUEUED", message: `Email sending attempt ${job.attemptsMade + 1}` } });

    // Recheck campaign status immediately before sending
    const latestCampaign = await prisma.emailCampaign.findUnique({
      where: { id: campaignId },
      select: { status: true },
    });

    if (!latestCampaign || latestCampaign.status === "CANCELLED") {
      await prisma.scheduledEmail.update({
        where: { id: scheduledEmailId },
        data: { status: "CANCELLED" },
      });
      return;
    }

    if (latestCampaign.status === "PAUSED") {
      await prisma.scheduledEmail.update({
        where: { id: scheduledEmailId },
        data: { status: "PENDING" },
      });
      return;
    }

    // Send email using the selected SMTP account
    const result = await sendEmail({
      to: recipientEmail,
      subject,
      body,
      senderAccount,
      messageId: `<${scheduledEmailId}@reachinbox.local>`,
    });

    // Mark email as sent
    await prisma.scheduledEmail.update({
      where: { id: scheduledEmailId },
      data: {
        status: "SENT",
        sentAt: new Date(),
        errorMessage: null,
      },
    });

    await prisma.emailLog.create({
      data: {
        scheduledEmailId,
        eventType: "SENT",
        message: `Email sent. Message ID: ${result.messageId}`,
      },
    });
    await enqueueEmailIndex(scheduledEmailId).catch((indexError) => console.error("Unable to enqueue email indexing:", indexError));

    // Check whether the campaign is now complete
    await updateCampaignCompletion(campaignId);

    return result;
  } catch (error) {
    if (error instanceof DelayedError) throw error;
    const errorMessage =
      error instanceof Error
        ? error.message
        : "Unknown email sending error";

    const isFinalAttempt =
      job.attemptsMade + 1 >= (job.opts.attempts ?? 1);

    // Update email status
    await prisma.scheduledEmail.update({
      where: { id: scheduledEmailId },
      data: {
        status: isFinalAttempt ? "FAILED" : "QUEUED",
        attempts: job.attemptsMade + 1,
        errorMessage,
      },
    });

    await prisma.emailLog.create({
      data: {
        scheduledEmailId,
        eventType: isFinalAttempt ? "FAILED" : "RETRIED",
        message: errorMessage,
      },
    });
    await enqueueEmailIndex(scheduledEmailId).catch((indexError) => console.error("Unable to enqueue failure indexing:", indexError));

    // Check campaign completion after a permanent failure
    if (isFinalAttempt) {
      await updateCampaignCompletion(campaignId);
    }

    throw error;
  }
};

// Initialize BullMQ worker
export const emailWorker = new Worker<EmailJobData>(
  "email-queue",
  processEmail,
  {
    connection: redisConnection,
    concurrency: env.WORKER_CONCURRENCY,
  }
);

emailWorker.on("ready", () => {
  console.log("BullMQ worker connected to Redis successfully");
});

emailWorker.on("completed", (job) => {
  console.log(`Email job ${job.id} completed successfully`);
});

emailWorker.on("failed", (job, error) => {
  console.error(`Email job ${job?.id} failed:`, error.message);
});

emailWorker.on("error", (error) => {
  console.error("BullMQ worker error:", error);
});

console.log("Email worker initialized...");
