/*
 * Anomaly detection without a model server:
 *   - robust z-score (median / MAD), which a few extreme days can't distort the way a mean/σ
 *     z-score can; |z| > 3.5 is the usual cut-off (Iglewicz & Hoaglin),
 *   - hard bands for cold-chain sensors (the device's configured min/max) plus a robust z-score
 *     against the device's own recent readings, to catch drift inside the band (door left open).
 * The data platform's IsolationForest (data-platform/ml/anomaly.py) can publish tighter per-device
 * bands as the `sensor_anomaly` model; those override the configured band when present.
 */

export function median(values: number[]) {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Modified z-score of `x` against `sample` (0 when the sample has no spread). */
export function robustZ(x: number, sample: number[]) {
  const med = median(sample);
  const mad = median(sample.map((v) => Math.abs(v - med)));
  return mad === 0 ? 0 : (0.6745 * (x - med)) / mad;
}

export const Z_THRESHOLD = 3.5;

/** Flags points of a series whose robust z-score (against the whole series) passes the threshold. */
export function detectSeriesAnomalies<T extends { value: number }>(series: T[]) {
  const values = series.map((p) => p.value);
  return series
    .map((p) => ({ ...p, z: robustZ(p.value, values) }))
    .filter((p) => Math.abs(p.z) > Z_THRESHOLD);
}

export type SensorVerdict = { anomaly: boolean; reason: "too_warm" | "too_cold" | "drift" | null; z: number };

export function judgeReading(temperature: number, band: { low: number; high: number }, recent: number[]): SensorVerdict {
  if (temperature > band.high) return { anomaly: true, reason: "too_warm", z: robustZ(temperature, recent) };
  if (temperature < band.low) return { anomaly: true, reason: "too_cold", z: robustZ(temperature, recent) };
  const z = recent.length >= 10 ? robustZ(temperature, recent) : 0;
  return Math.abs(z) > Z_THRESHOLD ? { anomaly: true, reason: "drift", z } : { anomaly: false, reason: null, z };
}
