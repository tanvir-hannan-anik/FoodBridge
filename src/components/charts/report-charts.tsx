"use client";

/**
 * Chart.js (via react-chartjs-2) charts for the report pages (Segment 24 — data visualisation).
 * Server pages pass plain report rows; nothing here fetches data. Colours follow the design tokens in globals.css.
 */
import { ArcElement, BarElement, CategoryScale, Chart as ChartJS, Legend, LinearScale, Tooltip, type ChartOptions } from "chart.js";
import { Bar, Doughnut } from "react-chartjs-2";
import { useI18n } from "@/components/i18n-provider";

ChartJS.register(CategoryScale, LinearScale, BarElement, ArcElement, Tooltip, Legend);

export const CHART_COLORS = {
  donated: "#80d2a6", // brand-300
  distributed: "#1a7d4f", // brand-600
  expired: "#d97706", // accent-600
  grid: "#e3d4b3", // cream-300
  text: "#525b56", // ink-600
  series: ["#1a7d4f", "#f59e0b", "#4bb780", "#b45309", "#145037", "#f9c25a", "#6b756f"],
};

export type MonthlyPoint = { label: string; postedMeals: number; mealsDelivered: number; expiredMeals: number };

/** Meals donated vs distributed vs expired per month (grouped bars, oldest month first). */
export function MonthlyMealsChart({ points }: { points: MonthlyPoint[] }) {
  const { t } = useI18n();
  const data = {
    labels: points.map((p) => p.label),
    datasets: [
      { label: t("Food donated"), data: points.map((p) => p.postedMeals), backgroundColor: CHART_COLORS.donated, borderRadius: 4 },
      { label: t("Food distributed"), data: points.map((p) => p.mealsDelivered), backgroundColor: CHART_COLORS.distributed, borderRadius: 4 },
      { label: t("Expired food"), data: points.map((p) => p.expiredMeals), backgroundColor: CHART_COLORS.expired, borderRadius: 4 },
    ],
  };
  const options: ChartOptions<"bar"> = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { position: "bottom", labels: { color: CHART_COLORS.text, boxWidth: 12 } } },
    scales: {
      x: { grid: { display: false }, ticks: { color: CHART_COLORS.text } },
      y: { beginAtZero: true, grid: { color: CHART_COLORS.grid }, ticks: { color: CHART_COLORS.text, precision: 0 }, title: { display: true, text: t("Meals"), color: CHART_COLORS.text } },
    },
  };
  return (
    <div className="h-72" role="img" aria-label={t("Meals donated, distributed and expired by month")}>
      <Bar data={data} options={options} />
    </div>
  );
}

/** Share of meals by a breakdown (food category, donor type…). */
export function ShareDoughnut({ slices, label }: { slices: { label: string; value: number }[]; label: string }) {
  const { t } = useI18n();
  const shown = slices.filter((s) => s.value > 0);
  const data = {
    labels: shown.map((s) => s.label),
    datasets: [{ data: shown.map((s) => s.value), backgroundColor: shown.map((_, i) => CHART_COLORS.series[i % CHART_COLORS.series.length]), borderWidth: 0 }],
  };
  const options: ChartOptions<"doughnut"> = {
    responsive: true,
    maintainAspectRatio: false,
    cutout: "62%",
    plugins: { legend: { position: "right", labels: { color: CHART_COLORS.text, boxWidth: 12 } } },
  };
  if (!shown.length) return <p className="py-10 text-center text-sm text-ink-500">{t("No data for these filters yet.")}</p>;
  return (
    <div className="h-64" role="img" aria-label={t(label)}>
      <Doughnut data={data} options={options} />
    </div>
  );
}
