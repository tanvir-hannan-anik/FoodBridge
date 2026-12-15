import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { iotDevices, sensorReadings, type DeviceKind } from "@/db/schema";
import { judgeReading } from "@/lib/insights/anomaly";
import { latestModel } from "@/lib/insights/models";
import { notify } from "@/lib/notifications/service";
import { emitEvent } from "@/lib/webhooks/service";

/*
 * IoT cold-chain monitoring (Segment 24). Donors register fridges, freezers, rooms or delivery
 * vans; each device gets a secret key (`fbd_…`, shown once, stored hashed) and streams readings
 * to POST /api/iot/readings (HTTP, or MQTT through the bridge in data-platform/iot). Each reading
 * is checked for anomalies (out of band, or drifting from the device's own recent readings) and
 * the owner is alerted at most every ALERT_COOLDOWN_MINUTES. Inventory items linked to a device
 * use its excursion rate as a waste-risk feature.
 */

export const DEVICE_PRESETS: Record<DeviceKind, { minTemp: number; maxTemp: number }> = {
  fridge: { minTemp: 0, maxTemp: 5 },
  freezer: { minTemp: -25, maxTemp: -15 },
  room: { minTemp: 10, maxTemp: 30 },
  vehicle: { minTemp: 0, maxTemp: 8 },
};
const ALERT_COOLDOWN_MINUTES = 30;
const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");

export async function registerDevice(ownerId: string, input: { name: string; kind: DeviceKind; minTemp?: number; maxTemp?: number }) {
  const preset = DEVICE_PRESETS[input.kind];
  const key = `fbd_${randomBytes(24).toString("base64url")}`;
  const db = await getDb();
  const [row] = await db
    .insert(iotDevices)
    .values({ ownerId, name: input.name, kind: input.kind, keyHash: hashKey(key), minTemp: input.minTemp ?? preset.minTemp, maxTemp: input.maxTemp ?? preset.maxTemp })
    .returning({ id: iotDevices.id });
  return { id: row.id, key };
}

export async function removeDevice(ownerId: string, deviceId: string) {
  const db = await getDb();
  const rows = await db.delete(iotDevices).where(and(eq(iotDevices.id, deviceId), eq(iotDevices.ownerId, ownerId))).returning({ id: iotDevices.id });
  return rows.length > 0;
}

export async function listDevices(ownerId: string) {
  const db = await getDb();
  const devices = await db.select().from(iotDevices).where(eq(iotDevices.ownerId, ownerId)).orderBy(iotDevices.createdAt);
  if (!devices.length) return [];
  const latest = await db.execute<{ device_id: string; temperature: number; humidity: number | null; anomaly: boolean; recorded_at: string }>(sql`
    SELECT DISTINCT ON (device_id) device_id, temperature, humidity, anomaly, recorded_at
    FROM sensor_readings WHERE device_id IN (${sql.join(devices.map((d) => sql`${d.id}`), sql`, `)})
    ORDER BY device_id, recorded_at DESC`);
  const excursions = await excursionRates(devices.map((d) => d.id));
  return devices.map((d) => {
    const last = latest.rows.find((r) => r.device_id === d.id);
    return {
      id: d.id,
      name: d.name,
      kind: d.kind,
      minTemp: d.minTemp,
      maxTemp: d.maxTemp,
      lastSeenAt: d.lastSeenAt,
      last: last ? { temperature: Number(last.temperature), humidity: last.humidity === null ? null : Number(last.humidity), anomaly: last.anomaly, at: new Date(last.recorded_at) } : null,
      excursion24h: excursions.get(d.id) ?? 0,
    };
  });
}

/** Share of readings in the last 24 h flagged as anomalies, per device (0–1). */
export async function excursionRates(deviceIds: string[]) {
  if (!deviceIds.length) return new Map<string, number>();
  const db = await getDb();
  const rows = await db
    .select({ deviceId: sensorReadings.deviceId, total: sql<number>`count(*)::int`, bad: sql<number>`count(*) FILTER (WHERE ${sensorReadings.anomaly})::int` })
    .from(sensorReadings)
    .where(and(inArray(sensorReadings.deviceId, deviceIds), gt(sensorReadings.recordedAt, new Date(Date.now() - 24 * 3_600_000))))
    .groupBy(sensorReadings.deviceId);
  return new Map(rows.map((r) => [r.deviceId, r.total ? r.bad / r.total : 0]));
}

export type ReadingInput = { temperature: number; humidity?: number | null; recordedAt?: Date };

/** Stores readings sent with a device key. Returns null for an unknown key. */
export async function ingestReadings(deviceKey: string, readings: ReadingInput[]) {
  const db = await getDb();
  const [device] = await db.select().from(iotDevices).where(eq(iotDevices.keyHash, hashKey(deviceKey))).limit(1);
  if (!device) return null;
  const recent = (await db.select({ t: sensorReadings.temperature }).from(sensorReadings).where(eq(sensorReadings.deviceId, device.id)).orderBy(desc(sensorReadings.recordedAt)).limit(50)).map((r) => r.t);
  const learned = await latestModel("sensor_anomaly");
  const band = learned?.payload.type === "bands" && learned.payload.devices[device.id] ? learned.payload.devices[device.id] : { low: device.minTemp, high: device.maxTemp };

  const verdicts = readings.map((r) => ({ r, v: judgeReading(r.temperature, band, recent) }));
  await db.insert(sensorReadings).values(verdicts.map(({ r, v }) => ({ deviceId: device.id, temperature: r.temperature, humidity: r.humidity ?? null, anomaly: v.anomaly, recordedAt: r.recordedAt ?? new Date() })));

  const worst = verdicts.find((x) => x.v.anomaly);
  const cooled = !device.alertedAt || Date.now() - device.alertedAt.getTime() > ALERT_COOLDOWN_MINUTES * 60_000;
  await db.transaction(async (tx) => {
    await tx.update(iotDevices).set({ lastSeenAt: new Date(), ...(worst && cooled ? { alertedAt: new Date() } : {}) }).where(eq(iotDevices.id, device.id));
    if (worst && cooled) {
      const what = worst.v.reason === "too_warm" ? "too warm" : worst.v.reason === "too_cold" ? "too cold" : "changing unusually";
      await notify(tx, device.ownerId, null, "sensor_alert", `Your ${device.kind} “${device.name}” is ${what} (${worst.r.temperature.toFixed(1)} °C). Check the food inside.`);
      await emitEvent(tx, "sensor.alert", [device.ownerId], { deviceId: device.id, kind: device.kind, temperature: worst.r.temperature, reason: worst.v.reason });
    }
  });
  return { deviceId: device.id, stored: readings.length, anomalies: verdicts.filter((x) => x.v.anomaly).length };
}

/** Readings after `since` for the owner's devices (live stream for the inventory page). */
export async function readingsSince(ownerId: string, since: Date) {
  const db = await getDb();
  return db
    .select({ deviceId: sensorReadings.deviceId, temperature: sensorReadings.temperature, humidity: sensorReadings.humidity, anomaly: sensorReadings.anomaly, recordedAt: sensorReadings.recordedAt })
    .from(sensorReadings)
    .innerJoin(iotDevices, eq(iotDevices.id, sensorReadings.deviceId))
    .where(and(eq(iotDevices.ownerId, ownerId), gt(sensorReadings.recordedAt, since)))
    .orderBy(sensorReadings.recordedAt)
    .limit(200);
}
