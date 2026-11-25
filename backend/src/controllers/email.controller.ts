import { Request, Response } from "express";
import { prisma } from "../lib/prisma";
import { searchEmails } from "../services/search.service";

export async function listScheduled(req: Request, res: Response) {
  if (!req.user) return res.status(401).json({ message: "Login required" });
  const emails = await prisma.scheduledEmail.findMany({
    where: { campaign: { userId: req.user.id }, status: { in: ["PENDING", "QUEUED", "SENDING"] } },
    include: { campaign: { select: { subject: true, body: true } }, emailAccount: { select: { email: true } } },
    orderBy: { scheduledAt: "asc" }, take: 500,
  });
  return res.json({ emails: emails.map((e) => ({ id: e.id, recipient: e.recipientEmail, subject: e.campaign.subject, preview: e.campaign.body.replace(/\s+/g, " ").slice(0, 120), scheduledAt: e.scheduledAt, status: e.status, sender: e.emailAccount.email })) });
}
export async function listSent(req: Request, res: Response) {
  if (!req.user) return res.status(401).json({ message: "Login required" });
  const emails = await prisma.scheduledEmail.findMany({
    where: { campaign: { userId: req.user.id }, status: "SENT" },
    include: { campaign: { select: { subject: true, body: true } }, emailAccount: { select: { email: true } } },
    orderBy: { sentAt: "desc" }, take: 500,
  });
  return res.json({ emails: emails.map((e) => ({ id: e.id, recipient: e.recipientEmail, subject: e.campaign.subject, preview: e.campaign.body.replace(/\s+/g, " ").slice(0, 120), sentAt: e.sentAt, status: e.status, sender: e.emailAccount.email })) });
}
export async function search(req: Request, res: Response) {
  if (!req.user) return res.status(401).json({ message: "Login required" });
  const q = String(req.query.q || "").trim();
  if (q.length < 2) return res.status(400).json({ message: "Search query must be at least 2 characters" });
  try { return res.json({ emails: await searchEmails(req.user.id, q) }); }
  catch (error) { return res.status(503).json({ message: error instanceof Error ? error.message : "Search unavailable" }); }
}
