import { env } from "../config/env";
import { prisma } from "../lib/prisma";

const indexName = "reachinbox-emails";
function headers(): HeadersInit {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  if (env.ELASTICSEARCH_USERNAME && env.ELASTICSEARCH_PASSWORD) {
    h.Authorization = `Basic ${Buffer.from(`${env.ELASTICSEARCH_USERNAME}:${env.ELASTICSEARCH_PASSWORD}`).toString("base64")}`;
  }
  return h;
}
export async function indexScheduledEmail(id: string) {
  if (!env.ELASTICSEARCH_URL) return;
  const email = await prisma.scheduledEmail.findUnique({
    where: { id },
    include: { campaign: { select: { userId: true, subject: true, body: true } }, emailAccount: { select: { email: true } } },
  });
  if (!email) return;
  const response = await fetch(`${env.ELASTICSEARCH_URL.replace(/\/$/, "")}/${indexName}/_doc/${encodeURIComponent(id)}`, {
    method: "PUT", headers: headers(),
    body: JSON.stringify({
      id: email.id, userId: email.campaign.userId, recipient: email.recipientEmail,
      subject: email.campaign.subject, body: email.campaign.body,
      sender: email.emailAccount.email, status: email.status,
      scheduledAt: email.scheduledAt, sentAt: email.sentAt, updatedAt: email.updatedAt,
    }),
  });
  if (!response.ok) throw new Error(`Elasticsearch indexing failed (${response.status}): ${await response.text()}`);
}
export async function searchEmails(userId: string, q: string) {
  if (!env.ELASTICSEARCH_URL) throw new Error("Elasticsearch is not configured. Set ELASTICSEARCH_URL.");
  const response = await fetch(`${env.ELASTICSEARCH_URL.replace(/\/$/, "")}/${indexName}/_search`, {
    method: "POST", headers: headers(),
    body: JSON.stringify({ size: 100, query: { bool: { must: [{ multi_match: { query: q, fields: ["recipient", "subject", "body", "sender"] } }], filter: [{ term: { "userId.keyword": userId } }] } }, sort: [{ scheduledAt: "desc" }] }),
  });
  if (!response.ok) throw new Error(`Elasticsearch search failed (${response.status})`);
  const data = await response.json() as { hits?: { hits?: Array<{ _source?: unknown }> } };
  return (data.hits?.hits || []).map((hit) => hit._source);
}
