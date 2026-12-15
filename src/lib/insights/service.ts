import "server-only";

import { sql } from "drizzle-orm";
import { getDb } from "@/db";
import { providerStatus } from "@/lib/ai/llm";
import { tokenSavings } from "@/lib/ai/optimize/tokens";
import { ragStatus } from "@/lib/ai/retrieval";
import { kvBackend } from "@/lib/cache/kv";
import { detectSeriesAnomalies } from "./anomaly";
import { holtWinters, type Point } from "./forecast";
import { latestModel, listModels } from "./models";
import { currentWeather } from "./weather";

/*
 * Admin "Insights" dashboard data (Segment 24): donation volume history, a 14-day forecast,
 * anomalous days, cold-chain sensor and inventory-risk summaries, the ML model registry and the
 * AI stack's live status (LLM providers + token usage incl. cached tokens, RAG index, prompt
 * compression savings, cache backend).
 */

const TZ = process.env.APP_TIMEZONE ?? "Asia/Dhaka";

/** Donations posted per day for the last `days` days, zero-filled, in the app timezone. */
export async function dailyDonations(days = 90): Promise<Point[]> {
  const db = await getDb();
  const { rows } = await db.execute<{ day: string; n: number }>(sql`
    SELECT to_char((created_at AT TIME ZONE ${TZ})::date, 'YYYY-MM-DD') AS day, count(*)::int AS n
    FROM donations WHERE created_at > now() - make_interval(days => ${days}) GROUP BY 1`);
  const byDay = new Map(rows.map((r) => [r.day, Number(r.n)]));
  const today = new Date(new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date()));
  return Array.from({ length: days }, (_, i) => {
    const date = new Date(today.getTime() - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10);
    return { date, value: byDay.get(date) ?? 0 };
  });
}

export async function donationForecast() {
  const history = await dailyDonations(90);
  const published = await latestModel("donation_forecast");
  const today = history.at(-1)!.date;
  if (published?.payload.type === "forecast" && published.payload.points.some((p) => p.date > today)) {
    return { history, method: `${published.payload.method} (${published.framework} @${published.version})`, points: published.payload.points.filter((p) => p.date > today).slice(0, 14) };
  }
  const local = holtWinters(history, 14);
  return { history, method: local.method, points: local.points };
}

export async function getAdminInsights() {
  const db = await getDb();
  const [forecast, models, weather, rag] = await Promise.all([donationForecast(), listModels(10), currentWeather(), ragStatus().catch(() => null)]);
  const { rows: sensorRows } = await db.execute<{ devices: number; readings: number; anomalies: number }>(sql`
    SELECT (SELECT count(*)::int FROM iot_devices) AS devices,
           count(*)::int AS readings, count(*) FILTER (WHERE anomaly)::int AS anomalies
    FROM sensor_readings WHERE recorded_at > now() - interval '24 hours'`);
  const { rows: inventoryRows } = await db.execute<{ open: number; soon: number; donated: number; wasted: number }>(sql`
    SELECT count(*) FILTER (WHERE status IN ('IN_STOCK','DISCOUNTED'))::int AS open,
           count(*) FILTER (WHERE status IN ('IN_STOCK','DISCOUNTED') AND expires_at < now() + interval '48 hours')::int AS soon,
           count(*) FILTER (WHERE status = 'DONATED')::int AS donated,
           count(*) FILTER (WHERE status = 'WASTED')::int AS wasted
    FROM inventory_items`);
  return {
    forecast,
    anomalies: detectSeriesAnomalies(forecast.history),
    sensors: sensorRows[0] ?? { devices: 0, readings: 0, anomalies: 0 },
    inventory: inventoryRows[0] ?? { open: 0, soon: 0, donated: 0, wasted: 0 },
    models: models.map((m) => ({ ...m, metrics: m.metrics ? (JSON.parse(m.metrics) as Record<string, number>) : null })),
    weather,
    ai: { providers: providerStatus(), rag, savings: tokenSavings(), cache: kvBackend() },
  };
}
export type AdminInsights = Awaited<ReturnType<typeof getAdminInsights>>;
