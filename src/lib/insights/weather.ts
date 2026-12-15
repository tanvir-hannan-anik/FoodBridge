import "server-only";

import { kvRemember } from "@/lib/cache/kv";

/*
 * External API pull: current weather from Open-Meteo (free, no key). Heat and humidity speed up
 * spoilage of cooked and fresh food in Bangladesh, so ambient temperature is a feature of the
 * waste-risk model. Cached for 30 minutes per ~10 km grid cell in the KV store.
 */

export type Weather = { temperature: number; humidity: number; source: "open-meteo" | "default" };

const DHAKA = { lat: 23.8103, lng: 90.4125 };

export async function currentWeather(lat = DHAKA.lat, lng = DHAKA.lng): Promise<Weather> {
  const cell = `${lat.toFixed(1)},${lng.toFixed(1)}`;
  return kvRemember(`weather:${cell}`, 1800, async () => {
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lng.toFixed(3)}&current=temperature_2m,relative_humidity_2m`;
      const res = await fetch(url, { signal: AbortSignal.timeout(3_000), cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { current?: { temperature_2m?: number; relative_humidity_2m?: number } };
      if (typeof data.current?.temperature_2m !== "number") throw new Error("no temperature");
      return { temperature: data.current.temperature_2m, humidity: data.current.relative_humidity_2m ?? 70, source: "open-meteo" as const };
    } catch {
      // Dhaka annual average, so the model still runs offline.
      return { temperature: 28, humidity: 75, source: "default" as const };
    }
  });
}
