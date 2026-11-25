
import { Request, Response } from "express";
import { prisma } from "../lib/prisma";
import { emailQueue } from "../queues/email.queue";
import { env } from "../config/env";
import { enqueueEmailIndex } from "../workers/search.worker";

async function indexCampaignEmails(campaignId: string) {
  const rows = await prisma.scheduledEmail.findMany({ where: { campaignId }, select: { id: true } });
  await Promise.all(rows.map((row) => enqueueEmailIndex(row.id).catch((error) => console.error("Index enqueue failed:", error))));
}

// Create a new campaign
export const createCampaign = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        status: "error",
        message: "Please log in to create a campaign",
      });
    }

    const {
      name,
      subject,
      body,
      delaySeconds,
      hourlyLimit,
      startAt,
    } = req.body;

    if (
      typeof name !== "string" || !name.trim() ||
      typeof subject !== "string" || !subject.trim() ||
      typeof body !== "string" || !body.trim()
    ) {
      return res.status(400).json({
        status: "error",
        message: "Campaign name, subject, and body are required",
      });
    }

    const delay = Math.max(delaySeconds ?? env.MIN_SEND_DELAY_SECONDS, env.MIN_SEND_DELAY_SECONDS);

    if (!Number.isInteger(delay) || delay < 0) {
      return res.status(400).json({
        status: "error",
        message: "Delay must be a non-negative integer",
      });
    }

    const limit = hourlyLimit ?? env.DEFAULT_HOURLY_LIMIT;

    if (!Number.isInteger(limit) || limit < 1) {
      return res.status(400).json({
        status: "error",
        message: "Hourly limit must be a positive integer",
      });
    }

    let scheduledDate: Date | null = null;

    if (startAt !== undefined && startAt !== null && startAt !== "") {
      scheduledDate = new Date(startAt);

      if (Number.isNaN(scheduledDate.getTime())) {
        return res.status(400).json({
          status: "error",
          message: "Invalid campaign start date",
        });
      }
    }

    const campaign = await prisma.emailCampaign.create({
      data: {
        userId: req.user.id,
        name: name.trim(),
        subject: subject.trim(),
        body,
        delaySeconds: delay,
        hourlyLimit: limit,
        startAt: scheduledDate,
        status: "DRAFT",
      },
    });

    return res.status(201).json({
      status: "success",
      message: "Campaign created successfully",
      campaign,
    });
  } catch (error) {
    console.error("Create campaign error:", error);

    return res.status(500).json({
      status: "error",
      message: "Failed to create campaign",
    });
  }
};

// Get all campaigns belonging to the logged-in user
export const getCampaigns = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        status: "error",
        message: "Please log in to view campaigns",
      });
    }

    const campaigns = await prisma.emailCampaign.findMany({
      where: {
        userId: req.user.id,
      },
      include: {
        _count: {
          select: {
            scheduledEmails: true,
          },
        },
        scheduledEmails: {
          select: {
            status: true,
          },
        },
      },
      orderBy: {
        createdAt: "desc",
      },
    });

    const campaignResults = campaigns.map((campaign) => {
      const emails = campaign.scheduledEmails;

      return {
        id: campaign.id,
        name: campaign.name,
        subject: campaign.subject,
        status: campaign.status,
        createdAt: campaign.createdAt,
        totalRecipients: campaign._count.scheduledEmails,
        sent: emails.filter((email) => email.status === "SENT").length,
        pending: emails.filter(
          (email) =>
            email.status === "PENDING" ||
            email.status === "QUEUED" ||
            email.status === "SENDING"
        ).length,
        failed: emails.filter((email) => email.status === "FAILED").length,
      };
    });

    return res.status(200).json({
      status: "success",
      count: campaignResults.length,
      campaigns: campaignResults,
    });
  } catch (error) {
    console.error("Get campaigns error:", error);

    return res.status(500).json({
      status: "error",
      message: "Failed to fetch campaigns",
    });
  }
};

// Schedule emails for a campaign

export const scheduleCampaign = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        status: "error",
        message: "Please log in first",
      });
    }

    const campaignId = String(req.params.id);
    const { emailAccountId, emailAccountIds, recipients } = req.body;

    if (!campaignId.trim()) {
      return res.status(400).json({
        status: "error",
        message: "Invalid campaign ID",
      });
    }

    if (!Array.isArray(recipients) || recipients.length === 0) {
      return res.status(400).json({
        status: "error",
        message: "Please provide at least one recipient",
      });
    }

    if (recipients.length > 5000) {
      return res.status(400).json({
        status: "error",
        message: "Maximum 5000 recipients are allowed",
      });
    }

    // Normalize and validate recipient addresses
    const normalizedRecipients = recipients.map((email: unknown) =>
      typeof email === "string" ? email.trim().toLowerCase() : ""
    );

    const invalidRecipients = normalizedRecipients.filter(
      (email: string) =>
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    );

    if (invalidRecipients.length > 0) {
      return res.status(400).json({
        status: "error",
        message: "One or more recipient email addresses are invalid",
        invalidRecipients,
      });
    }

    const uniqueRecipients = [...new Set(normalizedRecipients)];

    // Find campaign belonging to logged-in user
    const campaign = await prisma.emailCampaign.findFirst({
      where: {
        id: campaignId,
        userId: req.user.id,
      },
    });

    if (!campaign) {
      return res.status(404).json({
        status: "error",
        message: "Campaign not found",
      });
    }

    if (campaign.status !== "DRAFT") {
      return res.status(400).json({
        status: "error",
        message: "Only draft campaigns can be scheduled",
      });
    }

    const existingEmailCount = await prisma.scheduledEmail.count({
      where: { campaignId: campaign.id },
    });
    if (existingEmailCount > 0) {
      return res.status(409).json({
        status: "error",
        message: "This campaign is already being scheduled",
      });
    }

    // Support both multiple sender IDs and the old single sender ID
    const requestedAccountIds: string[] = Array.isArray(emailAccountIds)
      ? emailAccountIds
      : typeof emailAccountId === "string"
        ? [emailAccountId]
        : [];

    const selectedAccountIds = [...new Set(
      requestedAccountIds.filter(
        (id): id is string => typeof id === "string" && id.trim().length > 0
      )
    )];

    if (selectedAccountIds.length === 0) {
      return res.status(400).json({
        status: "error",
        message: "Please select at least one sender email account",
      });
    }

    // Fetch all selected active sender accounts
    const accounts = await prisma.emailAccount.findMany({
      where: {
        id: { in: selectedAccountIds },
        userId: req.user.id,
        isActive: true,
      },
      orderBy: {
        createdAt: "asc",
      },
    });

    if (accounts.length !== selectedAccountIds.length) {
      return res.status(400).json({
        status: "error",
        message: "One or more selected sender accounts are invalid or inactive",
      });
    }

    // Prepare scheduling information
    const now = new Date();

    const startTime =
      campaign.startAt && campaign.startAt > now
        ? campaign.startAt
        : now;

    const scheduledData: {
      recipientEmail: string;
      emailAccountId: string;
      scheduledAt: Date;
      idempotencyKey: string;
    }[] = [];

    // Track the number of emails assigned to each sender per hour
    const hourlyCounts = new Map<string, number>();

    let senderIndex = 0;
    let previousScheduledTime = startTime.getTime();

    for (let i = 0; i < uniqueRecipients.length; i++) {
      let scheduledAt = new Date(
        i === 0
          ? startTime.getTime()
          : previousScheduledTime + campaign.delaySeconds * 1000
      );

      let assignedAccount = null;

      // Find the next sender with available hourly capacity
      let checkedAccounts = 0;

      while (checkedAccounts < accounts.length) {
        const account = accounts[senderIndex % accounts.length];

        const hourBucket = Math.floor(
          scheduledAt.getTime() / 3600000
        );

        const countKey = `${account.id}:${hourBucket}`;

        const currentCount = hourlyCounts.get(countKey) ?? 0;

        const effectiveLimit = Math.min(
          campaign.hourlyLimit,
          account.hourlyLimit
        );

        if (currentCount < effectiveLimit) {
          assignedAccount = account;
          hourlyCounts.set(countKey, currentCount + 1);

          senderIndex = (senderIndex + 1) % accounts.length;
          break;
        }

        senderIndex = (senderIndex + 1) % accounts.length;
        checkedAccounts++;
      }

      // If all senders have reached their hourly limits,
      // move scheduling to the next hour
      if (!assignedAccount) {
        scheduledAt = new Date(
          (Math.floor(scheduledAt.getTime() / 3600000) + 1) *
            3600000
        );

        previousScheduledTime = scheduledAt.getTime();

        i--;
        continue;
      }

      previousScheduledTime = scheduledAt.getTime();

      scheduledData.push({
        recipientEmail: uniqueRecipients[i],
        emailAccountId: assignedAccount.id,
        scheduledAt,
        idempotencyKey: `${campaign.id}:${uniqueRecipients[i]}`,
      });
    }

    // Save scheduled emails and logs in a database transaction
    const scheduledEmails = await prisma.$transaction(async (tx) => {
      const createdEmails = [];

      for (const item of scheduledData) {
        const scheduledEmail = await tx.scheduledEmail.create({
          data: {
            campaignId: campaign.id,
            emailAccountId: item.emailAccountId,
            recipientEmail: item.recipientEmail,
            scheduledAt: item.scheduledAt,
            status: "QUEUED",
            idempotencyKey: item.idempotencyKey,
          },
        });

        await tx.emailLog.create({
          data: {
            scheduledEmailId: scheduledEmail.id,
            eventType: "QUEUED",
            message: "Email added to campaign schedule",
          },
        });

        createdEmails.push(scheduledEmail);
      }

      return createdEmails;
    });

    // Add jobs to BullMQ. PostgreSQL remains the recovery source if Redis is unavailable.
    let queueEnqueueFailed = false;
    try {
      await emailQueue.addBulk(
        scheduledEmails.map((email) => ({
          name: "send-email",
          data: {
            scheduledEmailId: email.id,
            campaignId: campaign.id,
            emailAccountId: email.emailAccountId,
            recipientEmail: email.recipientEmail,
            subject: campaign.subject,
            body: campaign.body,
          },
          opts: {
            jobId: email.id,
            delay: Math.max(
              0,
              email.scheduledAt.getTime() - Date.now()
            ),
          },
        }))
      );
    } catch (queueError) {
      queueEnqueueFailed = true;
      console.error("BullMQ bulk enqueue failed; schedule rows retained for recovery:", queueError);
      await prisma.$transaction(async (tx) => {
        for (const email of scheduledEmails) {
          await tx.scheduledEmail.update({
            where: { id: email.id },
            data: {
              status: "QUEUED",
              errorMessage: "Queue unavailable; pending recovery",
            },
          });

          await tx.emailLog.create({
            data: {
              scheduledEmailId: email.id,
              eventType: "QUEUED",
              message: "BullMQ enqueue failed; PostgreSQL row retained for recovery",
            },
          });
        }
      });
    }

    await prisma.emailCampaign.update({
      where: { id: campaign.id },
      data: { status: "SCHEDULED" },
    });
    for (const email of scheduledEmails) {
      await enqueueEmailIndex(email.id).catch((indexError) => console.error("Index enqueue failed:", indexError));
    }

    return res.status(queueEnqueueFailed ? 202 : 200).json({
      status: "success",
      message: queueEnqueueFailed
        ? "Campaign saved. Queue recovery will restore pending jobs when Redis is available."
        : "Campaign scheduled successfully",
      queueRecoveryPending: queueEnqueueFailed,
      campaignId: campaign.id,
      totalRecipients: uniqueRecipients.length,
      scheduledEmails: scheduledEmails.length,
      senderAccounts: accounts.length,
      senderDistribution: accounts.map((account) => ({
        email: account.email,
        assignedEmails: scheduledEmails.filter(
          (email) => email.emailAccountId === account.id
        ).length,
      })),
    });
  } catch (error) {
    console.error("Schedule campaign error:", error);

    return res.status(500).json({
      status: "error",
      message: "Failed to schedule campaign",
    });
  }
};


// Pause a campaign
export const pauseCampaign = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        status: "error",
        message: "Please login first",
      });
    }

    const campaign = await prisma.emailCampaign.findFirst({
      where: {
        id: String(req.params.id),
        userId: req.user.id,
      },
    });

    if (!campaign) {
      return res.status(404).json({
        status: "error",
        message: "Campaign not found",
      });
    }

    if (!["SCHEDULED", "RUNNING"].includes(campaign.status)) {
      return res.status(400).json({
        status: "error",
        message: "Only scheduled or running campaigns can be paused",
      });
    }

    // Mark paused before removing queued jobs
    await prisma.emailCampaign.update({
      where: { id: campaign.id },
      data: { status: "PAUSED" },
    });

    // Remove jobs that have not started
    const jobs = await emailQueue.getJobs([
  "waiting",
  "delayed",
]);
    for (const job of jobs) {
      if (job.data.campaignId === campaign.id) {
        await job.remove();
      }
    }

    // Return unsent queued emails to PENDING
    await prisma.scheduledEmail.updateMany({
      where: { campaignId: campaign.id, status: "QUEUED" },
      data: { status: "PENDING" },
    });
    await indexCampaignEmails(campaign.id);

    return res.json({
      status: "success",
      message: "Campaign paused successfully",
    });
  } catch (error) {
    console.error("Pause campaign error:", error);
    return res.status(500).json({
      status: "error",
      message: "Failed to pause campaign",
    });
  }
};


// Resume a paused campaign
export const resumeCampaign = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        status: "error",
        message: "Please login first",
      });
    }

    const campaign = await prisma.emailCampaign.findFirst({
      where: {
        id: String(req.params.id),
        userId: req.user.id,
      },
    });

    if (!campaign) {
      return res.status(404).json({
        status: "error",
        message: "Campaign not found",
      });
    }

    if (campaign.status !== "PAUSED") {
      return res.status(400).json({
        status: "error",
        message: "Only paused campaigns can be resumed",
      });
    }

    const pendingEmails = await prisma.scheduledEmail.findMany({
      where: {
        campaignId: campaign.id,
        status: "PENDING",
      },
    });

    // Change status before adding jobs so the worker can process them
    await prisma.emailCampaign.update({
      where: { id: campaign.id },
      data: { status: "SCHEDULED" },
    });

    const jobs = [];

    for (const email of pendingEmails) {
      // Remove an old completed/failed job with the same ID
      const existingJob = await emailQueue.getJob(email.id);

      if (existingJob) {
        const state = await existingJob.getState();

        if (state !== "active") {
          await existingJob.remove();
        } else {
          continue;
        }
      }

      jobs.push({
        name: "send-email",
        data: {
          scheduledEmailId: email.id,
          campaignId: campaign.id,
          emailAccountId: email.emailAccountId,
          recipientEmail: email.recipientEmail,
          subject: campaign.subject,
          body: campaign.body,
        },
        opts: {
          jobId: email.id,
          delay: Math.max(0, email.scheduledAt.getTime() - Date.now()),
        },
      });
    }

    if (jobs.length > 0) {
      await emailQueue.addBulk(jobs);
      await prisma.scheduledEmail.updateMany({
        where: { id: { in: jobs.map((job) => job.data.scheduledEmailId) } },
        data: { status: "QUEUED" },
      });
    }
    await indexCampaignEmails(campaign.id);

    return res.json({
      status: "success",
      message: "Campaign resumed successfully",
      scheduledEmails: jobs.length,
    });
  } catch (error) {
    console.error("Resume campaign error:", error);

    return res.status(500).json({
      status: "error",
      message: "Failed to resume campaign",
    });
  }
};
// Cancel a campaign
export const cancelCampaign = async (req: Request, res: Response) => {
  try {
    if (!req.user) {
      return res.status(401).json({
        status: "error",
        message: "Please login first",
      });
    }

    const campaignId = String(req.params.id);

    const campaign = await prisma.emailCampaign.findFirst({
      where: {
        id: campaignId,
        userId: req.user.id,
      },
    });

    if (!campaign) {
      return res.status(404).json({
        status: "error",
        message: "Campaign not found",
      });
    }

    if (
      campaign.status === "COMPLETED" ||
      campaign.status === "FAILED" ||
      campaign.status === "CANCELLED"
    ) {
      return res.status(400).json({
        status: "error",
        message: "This campaign cannot be cancelled",
      });
    }

    // Mark campaign as cancelled first
    await prisma.emailCampaign.update({
      where: { id: campaignId },
      data: { status: "CANCELLED" },
    });

    // Remove waiting and delayed jobs from Redis
    const jobs = await emailQueue.getJobs([
      "waiting",
      "delayed",
    ]);

    for (const job of jobs) {
      if (job.data.campaignId === campaignId) {
        await job.remove();
      }
    }

    // Mark unsent emails as cancelled
    await prisma.scheduledEmail.updateMany({
      where: { campaignId, status: { in: ["PENDING", "QUEUED"] } },
      data: { status: "CANCELLED" },
    });
    await indexCampaignEmails(campaignId);

    return res.status(200).json({
      status: "success",
      message: "Campaign cancelled successfully",
      campaignId,
    });
  } catch (error) {
    console.error("Cancel campaign error:", error);

    return res.status(500).json({
      status: "error",
      message: "Failed to cancel campaign",
    });
  }
};