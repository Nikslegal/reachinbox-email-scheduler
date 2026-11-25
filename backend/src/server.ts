
import { emailWorker } from "./workers/email.worker";

import express from "express";
import cors from "cors";
import session from "express-session";
import passport from "./config/passport";
import { env } from "./config/env";

import healthRoutes from "./routes/health.routes";
import authRoutes from "./routes/auth.routes";
import campaignRoutes from "./routes/campaign.routes";
import emailAccountRoutes from "./routes/email-account.routes";
import recipientRoutes from "./routes/recipient.routes";
import slackRoutes from "./routes/slack.routes";
import emailRoutes from "./routes/email.routes";
import adminRoutes from "./routes/admin.routes";
import { emailQueue } from "./queues/email.queue";
import { prisma } from "./lib/prisma";
import { enqueueEmailIndex } from "./workers/search.worker";
import { RedisSessionStore } from "./config/session-store";
import { redisConnection } from "./config/redis";

import {
  notFoundHandler,
  errorHandler
} from "./middleware/error.middleware";

const app = express();

// CORS configuration
app.use(
  cors({
    origin(origin, callback) {
      const localDevelopmentOrigin =
        env.NODE_ENV !== "production" &&
        /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin || "");

      if (!origin) return callback(null, false);
      if (origin === env.FRONTEND_URL || localDevelopmentOrigin) {
        return callback(null, true);
      }

      return callback(null, false);
    },
    credentials: true
  })
);

app.use(express.json());

// Session configuration
app.use(
  session({
    store: new RedisSessionStore(),
    secret: env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 24 * 60 * 60 * 1000
    }
  })
);

// Initialize Passport
app.use(passport.initialize());
app.use(passport.session());

// Root endpoint
app.get("/", (req, res) => {
  res.json({
    message: "Reachinbox Email Scheduler API is running!"
  });
});

// API routes
app.use("/api/health", healthRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/campaigns", campaignRoutes);
app.use("/api/email-accounts", emailAccountRoutes);
app.use("/api/recipients", recipientRoutes);
app.use("/api/slack", slackRoutes);
app.use("/api/emails", emailRoutes);
app.use("/admin", adminRoutes);

// Handle unknown routes and application errors
app.use(notFoundHandler);
app.use(errorHandler);

// Start server
app.listen(env.PORT, () => {
  console.log(`Server running on http://localhost:${env.PORT}`);
  void recoverPendingJobs();
});

let recoveryRunning = false;
async function recoverPendingJobs() {
  if (recoveryRunning) return;
  recoveryRunning = true;
  try {
    // SENDING means a process stopped during delivery. Stable Message-ID + atomic
    // claims reduce duplicate risk; SMTP itself cannot provide exactly-once delivery.
    await prisma.scheduledEmail.updateMany({ where: { status: "SENDING" }, data: { status: "QUEUED" } });
    const pending = await prisma.scheduledEmail.findMany({
      where: { status: { in: ["PENDING", "QUEUED"] }, campaign: { status: { notIn: ["PAUSED", "CANCELLED"] } } },
      include: { campaign: true }, take: 10000,
    });
    for (const email of pending) {
      let job = await emailQueue.getJob(email.id);
      if (job && ["completed", "failed"].includes(await job.getState())) {
        await job.remove();
        job = undefined;
      }
      if (!job) {
        await emailQueue.add("send-email", {
          scheduledEmailId: email.id, campaignId: email.campaignId,
          emailAccountId: email.emailAccountId, recipientEmail: email.recipientEmail,
          recipientName: email.recipientName ?? undefined, subject: email.campaign.subject, body: email.campaign.body,
        }, { jobId: email.id, delay: Math.max(0, email.scheduledAt.getTime() - Date.now()) });
      }
      if (email.status !== "QUEUED") await prisma.scheduledEmail.update({ where: { id: email.id }, data: { status: "QUEUED" } });
      await enqueueEmailIndex(email.id).catch((error) => console.error("Index recovery enqueue failed:", error));
    }
    if (env.ELASTICSEARCH_URL) {
      const recentEmails = await prisma.scheduledEmail.findMany({
        where: { status: { in: ["SENT", "FAILED", "QUEUED", "PENDING", "SENDING"] } },
        select: { id: true }, orderBy: { updatedAt: "desc" }, take: 10000,
      });
      for (const email of recentEmails) {
        await enqueueEmailIndex(email.id).catch((error) => console.error("Search index recovery enqueue failed:", error));
      }
      console.log(`Search index recovery queued ${recentEmails.length} email document(s)`);
    }
    console.log(`Queue recovery checked ${pending.length} pending email(s)`);
  } catch (error) {
    console.error("Pending-job recovery failed:", error);
  } finally {
    recoveryRunning = false;
  }
}

// Redis reconnects after outages; rerun durable DB-to-queue reconciliation.
redisConnection.on("ready", () => { void recoverPendingJobs(); });
