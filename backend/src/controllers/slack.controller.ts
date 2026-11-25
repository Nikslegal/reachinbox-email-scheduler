import { randomBytes, timingSafeEqual } from "crypto";
import { Request, Response } from "express";
import { env } from "../config/env";
import { prisma } from "../lib/prisma";
import { encrypt } from "../utils/encryption";

function redirectToFrontend(res: Response, status: string) {
  const url = new URL("/", env.FRONTEND_URL);
  url.searchParams.set("slack", status);
  return res.redirect(url.toString());
}

export function connectSlack(req: Request, res: Response) {
  if (!req.user) return res.status(401).json({ message: "Login required" });
  if (!env.SLACK_CLIENT_ID || !env.SLACK_CLIENT_SECRET || !env.SLACK_CALLBACK_URL) {
    return res.status(503).json({ message: "Slack OAuth is not configured" });
  }
  const state = randomBytes(24).toString("hex");
  req.session.slackOAuthState = state;
  const url = new URL("https://slack.com/oauth/v2/authorize");
  url.searchParams.set("client_id", env.SLACK_CLIENT_ID);
  url.searchParams.set("scope", "chat:write,incoming-webhook");
  url.searchParams.set("redirect_uri", env.SLACK_CALLBACK_URL);
  url.searchParams.set("state", state);
  return req.session.save((error) => {
    if (error) {
      console.error("Could not save Slack OAuth state:", error);
      return res.status(500).json({ message: "Could not start Slack authorization" });
    }
    return res.redirect(url.toString());
  });
}

export async function slackCallback(req: Request, res: Response) {
  const state = String(req.query.state || "");
  const expected = req.session.slackOAuthState || "";
  delete req.session.slackOAuthState;
  const expectedBuffer = Buffer.from(expected);
  const stateBuffer = Buffer.from(state);
  if (!expected || !state || expectedBuffer.length !== stateBuffer.length || !timingSafeEqual(expectedBuffer, stateBuffer)) {
    return redirectToFrontend(res, "invalid-state");
  }
  if (req.query.error) return redirectToFrontend(res, "denied");
  if (!req.user || !env.SLACK_CLIENT_ID || !env.SLACK_CLIENT_SECRET || !env.SLACK_CALLBACK_URL) {
    return redirectToFrontend(res, "unavailable");
  }
  try {
    const tokenResponse = await fetch("https://slack.com/api/oauth.v2.access", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: env.SLACK_CLIENT_ID, client_secret: env.SLACK_CLIENT_SECRET, code: String(req.query.code || ""), redirect_uri: env.SLACK_CALLBACK_URL }),
    });
    const token = await tokenResponse.json() as { ok?: boolean; access_token?: string; team?: { id?: string; name?: string }; incoming_webhook?: { channel_id?: string; channel?: string } };
    if (!tokenResponse.ok || !token.ok || !token.access_token) throw new Error("Slack authorization was not successful");
    const channelId = token.incoming_webhook?.channel_id;
    if (!channelId) throw new Error("Slack did not return an incoming webhook channel");
    await prisma.slackIntegration.upsert({
      where: { userId: req.user.id },
      create: { userId: req.user.id, teamId: token.team?.id, teamName: token.team?.name, encryptedAccessToken: encrypt(token.access_token), channelId, isActive: true },
      update: { teamId: token.team?.id, teamName: token.team?.name, encryptedAccessToken: encrypt(token.access_token), channelId, isActive: true },
    });
    return redirectToFrontend(res, "connected");
  } catch (error) {
    console.error("Slack OAuth callback failed:", error);
    return redirectToFrontend(res, "failed");
  }
}

export async function slackStatus(req: Request, res: Response) {
  if (!req.user) return res.status(401).json({ message: "Login required" });
  const integration = await prisma.slackIntegration.findUnique({ where: { userId: req.user.id }, select: { isActive: true, teamName: true, channelId: true } });
  return res.json({
    connected: Boolean(integration?.isActive && integration.channelId),
    configured: Boolean(env.SLACK_CLIENT_ID && env.SLACK_CLIENT_SECRET && env.SLACK_CALLBACK_URL),
    teamName: integration?.teamName || null,
  });
}

export async function disconnectSlack(req: Request, res: Response) {
  if (!req.user) return res.status(401).json({ message: "Login required" });
  await prisma.slackIntegration.updateMany({ where: { userId: req.user.id }, data: { isActive: false } });
  return res.json({ connected: false });
}
