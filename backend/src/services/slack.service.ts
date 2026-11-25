import { randomUUID } from "crypto";
import { prisma } from "../lib/prisma";
import { decrypt } from "../utils/encryption";
import { redisConnection } from "../config/redis";

export async function notifySenderLimit(userId: string, senderEmail: string, limit: number) {
  let notificationKey: string | undefined;
  let claimValue: string | undefined;
  let claimAcquired = false;
  try {
    const integration = await prisma.slackIntegration.findFirst({ where: { userId, isActive: true } });
    if (!integration?.channelId) return;
    const bucket = Math.floor(Date.now() / 3_600_000);
    notificationKey = `reachinbox:slack-limit-notified:${userId}:${senderEmail}:${bucket}`;
    claimValue = randomUUID();
    const once = await redisConnection.set(notificationKey, claimValue, "EX", 3700, "NX");
    if (once !== "OK") return;
    claimAcquired = true;

    const token = decrypt(integration.encryptedAccessToken);
    const response = await fetch("https://slack.com/api/chat.postMessage", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ channel: integration.channelId, text: `ReachInbox: sender ${senderEmail} reached its hourly sending limit (${limit}). Remaining emails are delayed until the next hourly window.` }),
      signal: AbortSignal.timeout(10_000),
    });
    const result = await response.json() as { ok?: boolean; error?: string };
    if (!response.ok || !result.ok) {
      throw new Error(`Slack chat.postMessage failed (${response.status}): ${result.error || "API rejected the message"}`);
    }
  } catch (error) {
    if (notificationKey && claimValue && claimAcquired) {
      try {
        await redisConnection.eval(
          "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
          1,
          notificationKey,
          claimValue
        );
      } catch (releaseError) {
        console.error("Could not release Slack notification claim:", releaseError);
      }
    }
    console.error("Slack notification error:", error);
  }
}
