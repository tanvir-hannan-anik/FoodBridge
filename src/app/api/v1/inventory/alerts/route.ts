import { apiOk, authenticateApi } from "@/lib/api/auth";
import { listDevices } from "@/lib/iot/service";
import { nearExpiryItems, projectItem } from "@/lib/inventory/service";

/** Current alerts: high/critical waste-risk stock plus cold-chain sensors out of range or silent for 30 min. */
export async function GET(request: Request) {
  const caller = await authenticateApi(request, { scope: "read", roles: ["donor"] });
  if (caller instanceof Response) return caller;
  const items = (await nearExpiryItems(caller.user.id, 72)).filter((i) => i.band === "high" || i.band === "critical" || i.recommendation.action === "check_storage");
  const devices = await listDevices(caller.user.id);
  const sensorAlerts = devices
    .filter((d) => d.last?.anomaly || !d.lastSeenAt || Date.now() - d.lastSeenAt.getTime() > 30 * 60_000)
    .map((d) => ({ deviceId: d.id, name: d.name, kind: d.kind, lastTemperature: d.last?.temperature ?? null, reason: d.last?.anomaly ? "out_of_range" : "offline", excursion24h: d.excursion24h }));
  return apiOk({ generatedAt: new Date().toISOString(), inventory: items.map(projectItem), sensors: sensorAlerts });
}
