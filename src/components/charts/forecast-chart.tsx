"use client";

/**
 * Recharts donation-volume chart for /admin/insights (Segment 24): the last 60 days of donations,
 * the 14-day forecast with its 95% band, and red dots on anomalous days (robust z-score).
 */
import { Area, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Scatter, Tooltip, XAxis, YAxis } from "recharts";
import { useI18n } from "@/components/i18n-provider";

export type ForecastChartRow = { date: string; actual?: number; forecast?: number; band?: [number, number]; anomaly?: number };

export function DonationForecastChart({ rows }: { rows: ForecastChartRow[] }) {
  const { t } = useI18n();
  return (
    <div className="h-80" role="img" aria-label={t("Donations per day with a 14-day forecast")}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
          <CartesianGrid stroke="#e3d4b3" strokeDasharray="3 3" vertical={false} />
          <XAxis dataKey="date" tick={{ fill: "#525b56", fontSize: 11 }} tickFormatter={(d: string) => d.slice(5)} minTickGap={24} />
          <YAxis allowDecimals={false} tick={{ fill: "#525b56", fontSize: 11 }} />
          <Tooltip contentStyle={{ borderRadius: 12, borderColor: "#e3d4b3" }} />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          <Area dataKey="band" name={t("95% range")} stroke="none" fill="#f9c25a" fillOpacity={0.3} isAnimationActive={false} />
          <Line dataKey="actual" name={t("Donations")} stroke="#1a7d4f" strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line dataKey="forecast" name={t("Forecast")} stroke="#d97706" strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false} />
          <Scatter dataKey="anomaly" name={t("Unusual day")} fill="#b91c1c" isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
