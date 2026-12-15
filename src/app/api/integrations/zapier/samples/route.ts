import { WEBHOOK_EVENTS, type WebhookEvent } from "@/db/schema";
import { apiError, apiOk, authenticateApi } from "@/lib/api/auth";

/** Sample payloads Zapier shows while a Zap is being set up (performList for REST hook triggers). */
const SAMPLES: Record<WebhookEvent, Record<string, unknown>> = {
  "donation.created": { donationId: "00000000-0000-4000-8000-000000000001", foodType: "Chicken biryani", category: "cooked", quantity: 40, unit: "plates", expiresAt: "2026-12-14T20:00:00.000Z", pickupAt: "2026-12-14T17:00:00.000Z" },
  "donation.status_changed": { donationId: "00000000-0000-4000-8000-000000000001", foodType: "Chicken biryani", status: "PICKED_UP", release: false, unmatch: false },
  "inventory.alert": { itemId: "00000000-0000-4000-8000-000000000002", name: "Sliced bread", risk: 0.72, action: "discount", discountPct: 50, expiresAt: "2026-12-15T09:00:00.000Z" },
  "sensor.alert": { deviceId: "00000000-0000-4000-8000-000000000003", kind: "fridge", temperature: 9.4, reason: "too_warm" },
};

export async function GET(request: Request) {
  const caller = await authenticateApi(request, { scope: "webhooks", activeOnly: false });
  if (caller instanceof Response) return caller;
  const event = new URL(request.url).searchParams.get("event") as WebhookEvent | null;
  if (!event || !WEBHOOK_EVENTS.includes(event)) return apiError(400, `?event=${WEBHOOK_EVENTS.join("|")}`);
  return apiOk([{ event, occurredAt: new Date().toISOString(), data: SAMPLES[event] }]);
}
