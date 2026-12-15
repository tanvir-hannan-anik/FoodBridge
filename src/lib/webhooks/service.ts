import "server-only";

import { createHmac } from "node:crypto";
import { and, asc, eq, inArray, isNull, lt } from "drizzle-orm";
import { getDb } from "@/db";
import { integrationEvents, webhookSubscriptions, type WebhookEvent } from "@/db/schema";

/*
 * Outbound webhooks (Segment 24) for workflow automation platforms: Zapier (REST Hooks),
 * n8n, Make or any HTTPS endpoint.
 *
 *   1. A workflow calls emitEvent() inside its own transaction: one integration_events row
 *      (transactional outbox, so an event exists only if the change committed).
 *   2. Housekeeping calls flushIntegrationEvents(): each event is POSTed as JSON to every
 *      subscription of the event's owners, signed with X-FoodBridge-Signature (HMAC-SHA256 of
 *      the body with WEBHOOK_SIGNING_SECRET). Failures retry up to 5 times.
 *   3. Zapier subscribes / unsubscribes through /api/integrations/zapier/subscribe.
 * Payloads carry ids, food, quantities and statuses, never contact details or addresses.
 */

type Conn = Pick<Awaited<ReturnType<typeof getDb>>, "insert">;
const MAX_ATTEMPTS = 5;

export async function emitEvent(conn: Conn, event: WebhookEvent, ownerIds: (string | null | undefined)[], payload: Record<string, unknown>) {
  const owners = [...new Set(ownerIds.filter((id): id is string => !!id))];
  if (!owners.length) return;
  await conn.insert(integrationEvents).values({ event, ownerIds: owners.join(","), payload: JSON.stringify({ event, occurredAt: new Date().toISOString(), data: payload }) });
}

export async function subscribe(ownerId: string, event: WebhookEvent, targetUrl: string) {
  const db = await getDb();
  const [row] = await db.insert(webhookSubscriptions).values({ ownerId, event, targetUrl }).returning({ id: webhookSubscriptions.id });
  return row.id;
}

export async function unsubscribe(ownerId: string, id: string) {
  const db = await getDb();
  const rows = await db.delete(webhookSubscriptions).where(and(eq(webhookSubscriptions.id, id), eq(webhookSubscriptions.ownerId, ownerId))).returning({ id: webhookSubscriptions.id });
  return rows.length > 0;
}

export async function listSubscriptions(ownerId: string) {
  const db = await getDb();
  return db.select().from(webhookSubscriptions).where(eq(webhookSubscriptions.ownerId, ownerId));
}

/** Only public https URLs (http for localhost in development), so webhooks can't probe the internal network. */
export function isAllowedTarget(url: string) {
  try {
    const u = new URL(url);
    if (u.protocol === "https:") return !/^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1)/.test(u.hostname);
    return process.env.NODE_ENV !== "production" && u.protocol === "http:" && /^(localhost|127\.0\.0\.1)$/.test(u.hostname);
  } catch {
    return false;
  }
}

export function sign(body: string) {
  const secret = process.env.WEBHOOK_SIGNING_SECRET;
  return secret ? `sha256=${createHmac("sha256", secret).update(body).digest("hex")}` : null;
}

/** Delivers pending events (called by housekeeping). */
export async function flushIntegrationEvents(limit = 50) {
  const db = await getDb();
  const pending = await db
    .select()
    .from(integrationEvents)
    .where(and(isNull(integrationEvents.deliveredAt), lt(integrationEvents.attempts, MAX_ATTEMPTS)))
    .orderBy(asc(integrationEvents.createdAt))
    .limit(limit);
  if (!pending.length) return 0;
  const owners = [...new Set(pending.flatMap((e) => e.ownerIds.split(",")))];
  const subs = await db.select().from(webhookSubscriptions).where(inArray(webhookSubscriptions.ownerId, owners));
  let delivered = 0;
  for (const event of pending) {
    const targets = subs.filter((s) => s.event === event.event && event.ownerIds.split(",").includes(s.ownerId));
    let ok = true;
    for (const target of targets) {
      try {
        const signature = sign(event.payload);
        const res = await fetch(target.targetUrl, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-FoodBridge-Event": event.event, ...(signature ? { "X-FoodBridge-Signature": signature } : {}) },
          body: event.payload,
          signal: AbortSignal.timeout(5_000),
          redirect: "manual",
        });
        // Zapier REST Hooks: 410 Gone means the Zap was turned off; drop the subscription.
        if (res.status === 410) await db.delete(webhookSubscriptions).where(eq(webhookSubscriptions.id, target.id));
        else if (!res.ok) ok = false;
      } catch {
        ok = false;
      }
    }
    await db
      .update(integrationEvents)
      .set(ok ? { deliveredAt: new Date(), attempts: event.attempts + 1 } : { attempts: event.attempts + 1 })
      .where(eq(integrationEvents.id, event.id));
    if (ok) delivered++;
  }
  return delivered;
}
