import * as z from "zod";
import { ingestReadings } from "@/lib/iot/service";
import { kvRateLimited } from "@/lib/cache/kv";

/*
 * IoT ingestion endpoint for cold-chain sensors (fridges, freezers, rooms, delivery vans).
 *   POST /api/iot/readings
 *   X-Device-Key: fbd_…            (or Authorization: Bearer fbd_…)
 *   { "temperature": 4.2, "humidity": 61 }  or  { "readings": [{ temperature, humidity?, recordedAt? }, …] }
 * Devices post directly over HTTPS (ESP32 / Raspberry Pi), or through the MQTT bridge in
 * data-platform/iot/mqtt_bridge.py. Each reading is checked for anomalies on arrival.
 */

const reading = z.object({
  temperature: z.number().min(-60).max(90),
  humidity: z.number().min(0).max(100).nullish(),
  recordedAt: z.coerce.date().optional(),
});
const body = z.union([z.object({ readings: z.array(reading).min(1).max(500) }), reading]);

export async function POST(request: Request) {
  const key = request.headers.get("x-device-key") ?? request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  if (!key.startsWith("fbd_")) return Response.json({ error: "Missing device key." }, { status: 401 });
  if (await kvRateLimited(`iot:${key.slice(0, 16)}`, 120, 60)) return Response.json({ error: "Too many readings (120/min)." }, { status: 429 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Send {temperature, humidity?} or {readings: [...]}" }, { status: 400 });
  const readings = "readings" in parsed.data ? parsed.data.readings : [parsed.data];
  // Ignore timestamps from the future (clock drift) and older than a week.
  const now = Date.now();
  const clean = readings.map((r) => ({ ...r, recordedAt: r.recordedAt && r.recordedAt.getTime() <= now + 60_000 && r.recordedAt.getTime() > now - 7 * 86_400_000 ? r.recordedAt : new Date() }));
  const result = await ingestReadings(key, clean);
  if (!result) return Response.json({ error: "Unknown device key." }, { status: 401 });
  return Response.json(result, { headers: { "Cache-Control": "no-store" } });
}
