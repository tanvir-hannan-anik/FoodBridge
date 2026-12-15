import * as z from "zod";
import { WEBHOOK_EVENTS } from "@/db/schema";
import { apiError, apiOk, authenticateApi } from "@/lib/api/auth";
import { isAllowedTarget, listSubscriptions, subscribe, unsubscribe } from "@/lib/webhooks/service";

/*
 * Zapier REST Hooks (also usable from n8n, Make, Pipedream). Auth: Bearer API token with the
 * "webhooks" scope.
 *   POST   { event, targetUrl }  → { id }     Zapier calls this when a Zap is turned on
 *   DELETE { id }                             Zapier calls this when the Zap is turned off
 *   GET                                       lists your subscriptions
 * Events: donation.created, donation.status_changed, inventory.alert, sensor.alert.
 */

export async function GET(request: Request) {
  const caller = await authenticateApi(request, { scope: "webhooks", activeOnly: false });
  if (caller instanceof Response) return caller;
  return apiOk({ subscriptions: await listSubscriptions(caller.user.id) });
}

export async function POST(request: Request) {
  const caller = await authenticateApi(request, { scope: "webhooks" });
  if (caller instanceof Response) return caller;
  const body = z.object({ event: z.enum(WEBHOOK_EVENTS), targetUrl: z.string().url().max(500) }).safeParse(await request.json().catch(() => null));
  if (!body.success) return apiError(400, `Send {event: ${WEBHOOK_EVENTS.join(" | ")}, targetUrl}.`);
  if (!isAllowedTarget(body.data.targetUrl)) return apiError(400, "targetUrl must be a public https URL.");
  if ((await listSubscriptions(caller.user.id)).length >= 20) return apiError(409, "You already have 20 webhook subscriptions.");
  return apiOk({ id: await subscribe(caller.user.id, body.data.event, body.data.targetUrl) }, 201);
}

export async function DELETE(request: Request) {
  const caller = await authenticateApi(request, { scope: "webhooks", activeOnly: false });
  if (caller instanceof Response) return caller;
  const body = z.object({ id: z.string().uuid() }).safeParse(await request.json().catch(() => null));
  if (!body.success) return apiError(400, "Send {id}.");
  return (await unsubscribe(caller.user.id, body.data.id)) ? apiOk({ ok: true }) : apiError(404, "Not found.");
}
