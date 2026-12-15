/*
 * Time-series forecasting in TypeScript (no Python needed at request time):
 *   - Holt-Winters additive with weekly seasonality (period 7) when there are ≥ 2 full weeks,
 *   - Holt's linear trend otherwise.
 * Prediction intervals are ±1.96 × the standard deviation of one-step-ahead residuals, widening
 * with √h. A Prophet / statsmodels forecast published by the data platform replaces this when it
 * is newer (see service.ts).
 */

export type Point = { date: string; value: number };
export type ForecastPoint = { date: string; yhat: number; lower: number; upper: number };

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export function holtWinters(series: Point[], horizon = 14, { alpha = 0.4, beta = 0.1, gamma = 0.3, period = 7 } = {}): { method: string; points: ForecastPoint[] } {
  const y = series.map((p) => p.value);
  if (y.length < 3) {
    const mean = y.length ? y.reduce((a, b) => a + b, 0) / y.length : 0;
    const last = series.at(-1)?.date ?? new Date().toISOString().slice(0, 10);
    return { method: "mean", points: Array.from({ length: horizon }, (_, h) => ({ date: addDays(last, h + 1), yhat: mean, lower: 0, upper: mean * 2 })) };
  }
  const seasonal = y.length >= period * 2;
  let level = y[0];
  let trend = y[1] - y[0];
  const season = seasonal
    ? Array.from({ length: period }, (_, i) => y[i] - y.slice(0, period).reduce((a, b) => a + b, 0) / period)
    : new Array(period).fill(0);
  const residuals: number[] = [];
  for (let t = 1; t < y.length; t++) {
    const s = season[t % period];
    const predicted = level + trend + s;
    residuals.push(y[t] - predicted);
    const prevLevel = level;
    level = alpha * (y[t] - s) + (1 - alpha) * (level + trend);
    trend = beta * (level - prevLevel) + (1 - beta) * trend;
    if (seasonal) season[t % period] = gamma * (y[t] - level) + (1 - gamma) * s;
  }
  const sd = Math.sqrt(residuals.reduce((a, r) => a + r * r, 0) / Math.max(1, residuals.length));
  const last = series[series.length - 1].date;
  return {
    method: seasonal ? "holt-winters (additive, weekly)" : "holt linear trend",
    points: Array.from({ length: horizon }, (_, i) => {
      const h = i + 1;
      const yhat = Math.max(0, level + h * trend + season[(y.length - 1 + h) % period]);
      const band = 1.96 * sd * Math.sqrt(h);
      return { date: addDays(last, h), yhat, lower: Math.max(0, yhat - band), upper: yhat + band };
    }),
  };
}
