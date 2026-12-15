import type { Metadata } from "next";
import { Table, Td } from "@/components/admin/admin-ui";
import { DonationForecastChart, type ForecastChartRow } from "@/components/charts/forecast-chart";
import { PageHeader } from "@/components/layout/page-header";
import { Badge, Card, CardBody, CardHeader } from "@/components/ui";
import { requireRole } from "@/lib/auth/dal";
import { getI18n } from "@/lib/i18n-server";
import { getAdminInsights } from "@/lib/insights/service";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t("AI & data") };
}

/**
 * Admin "AI & data" dashboard (Segment 24): donation forecast + anomaly detection (Recharts),
 * cold-chain sensors and retail inventory risk, the ML model registry (models trained by
 * data-platform/ml and published to /api/v1/ml/models) and the live AI stack: LLM providers in
 * fallback order with token usage (incl. prompt-cache hits), RAG index, prompt compression savings
 * and the cache backend. Read-only; nothing here changes the workflow.
 */
export default async function AdminInsightsPage() {
  await requireRole("admin");
  const data = await getAdminInsights();
  const { t, number, dateTime } = await getI18n();

  const anomalyDates = new Map(data.anomalies.map((a) => [a.date, a.value]));
  const rows: ForecastChartRow[] = [
    ...data.forecast.history.slice(-60).map((p) => ({ date: p.date, actual: p.value, anomaly: anomalyDates.get(p.date) })),
    ...data.forecast.points.map((p) => ({ date: p.date, forecast: Math.round(p.yhat * 10) / 10, band: [Math.max(0, Math.round(p.lower * 10) / 10), Math.round(p.upper * 10) / 10] as [number, number] })),
  ];
  const nextWeek = data.forecast.points.slice(0, 7).reduce((s, p) => s + p.yhat, 0);

  const stats: { label: string; value: string; hint: string }[] = [
    { label: "Expected next 7 days", value: number(Math.round(nextWeek)), hint: t("donations (forecast)") },
    { label: "Unusual days", value: number(data.anomalies.length), hint: t("last 90 days") },
    { label: "Sensor alerts (24 h)", value: number(data.sensors.anomalies), hint: t("{n} readings from {d} devices", { n: data.sensors.readings, d: data.sensors.devices }) },
    { label: "Stock expiring in 48 h", value: number(data.inventory.soon), hint: t("{n} items tracked", { n: data.inventory.open }) },
    { label: "Dhaka now", value: `${number(Math.round(data.weather.temperature))}°C`, hint: t("{n}% humidity · {source}", { n: Math.round(data.weather.humidity), source: data.weather.source }) },
  ];

  return (
    <>
      <PageHeader
        eyebrow="Admin"
        title="AI & data"
        description="Forecasts, anomalies, sensors, stock at risk, trained models and the state of the AI assistant. Read-only."
      />

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-5">
        {stats.map((s) => (
          <Card key={s.label} className="p-4">
            <p className="text-xs font-semibold tracking-wide text-ink-500 uppercase">{t(s.label)}</p>
            <p className="mt-1 font-display text-2xl font-semibold text-brand-950">{s.value}</p>
            <p className="mt-0.5 text-xs text-ink-500">{s.hint}</p>
          </Card>
        ))}
      </div>

      <Card className="mb-6">
        <CardHeader title="Donations per day" description="Last 60 days, the next 14 days forecast and unusual days (robust z-score above 3.5)." />
        <CardBody>
          <DonationForecastChart rows={rows} />
          <p className="mt-3 text-xs text-ink-500">{t("Method: {m}", { m: data.forecast.method })}</p>
        </CardBody>
      </Card>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Trained models" description="Published by the data platform (scikit-learn, PyTorch, Prophet/statsmodels, IsolationForest)." />
          <Table
            head={[t("Model"), t("Framework"), t("Metrics"), t("Published")]}
            label="Trained models"
            empty={data.models.length === 0 ? <p className="px-6 py-5 text-sm text-ink-500">{t("No models published yet — the built-in baseline is used.")}</p> : undefined}
          >
            {data.models.map((m) => (
              <tr key={`${m.name}@${m.version}`}>
                <Td className="font-semibold text-brand-950">
                  {m.name}
                  <span className="ml-1 text-xs font-normal text-ink-500">@{m.version}</span>
                </Td>
                <Td>{m.framework}</Td>
                <Td className="text-xs">{m.metrics ? Object.entries(m.metrics).map(([k, v]) => `${k} ${Math.round(v * 1000) / 1000}`).join(" · ") : "—"}</Td>
                <Td className="text-xs">{dateTime(m.createdAt)}</Td>
              </tr>
            ))}
          </Table>
        </Card>

        <Card>
          <CardHeader title="Language models" description="Tried in this order; the next one answers if one fails. Token counts since the server started." />
          <Table head={[t("Provider"), t("Model"), t("Calls"), t("Tokens in / out"), t("Cached")]} label="Language models">
            {data.ai.providers.map((p) => (
              <tr key={p.id}>
                <Td>
                  <span className="font-semibold text-brand-950">{p.label}</span>{" "}
                  <Badge tone={p.ready ? "success" : "neutral"}>{p.ready ? "On" : "Off"}</Badge>
                </Td>
                <Td className="text-xs">{p.model ?? "—"}</Td>
                <Td>{p.usage ? `${number(p.usage.calls)}${p.usage.failures ? ` (+${number(p.usage.failures)} ✕)` : ""}` : "—"}</Td>
                <Td className="text-xs">{p.usage ? `${number(p.usage.inputTokens)} / ${number(p.usage.outputTokens)}` : "—"}</Td>
                <Td className="text-xs">{p.usage ? number(p.usage.cachedTokens) : "—"}</Td>
              </tr>
            ))}
          </Table>
        </Card>

        <Card>
          <CardHeader title="Knowledge retrieval (RAG)" />
          <CardBody className="space-y-2 text-sm text-ink-700">
            {data.ai.rag ? (
              <>
                <p>{t("Vector store: {b} · {n} chunks · embeddings: {e}", { b: data.ai.rag.vectorBackend, n: data.ai.rag.chunks, e: data.ai.rag.embedder })}</p>
                {data.ai.rag.graph && <p>{t("Knowledge graph: {n} entities, {e} links", { n: data.ai.rag.graph.nodes, e: data.ai.rag.graph.edges })}</p>}
                <p className="text-xs text-ink-500">
                  {t("Semantic chunking with context headers; vector, graph and keyword results are fused; an agent plans, grades and rewrites queries.")}
                </p>
              </>
            ) : (
              <p>{t("The index has not been built yet.")}</p>
            )}
            <p>{t("Cache: {c}", { c: data.ai.cache === "redis" ? "Redis (REST)" : t("in-memory") })}</p>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Prompt savings" description="Graphify (graph summaries) and Caveman compression, measured on real prompts." />
          <Table head={[t("Technique"), t("Prompts"), t("Tokens before → after"), t("Saved")]} label="Prompt savings" empty={data.ai.savings.length === 0 ? <p className="px-6 py-5 text-sm text-ink-500">{t("No prompts measured yet.")}</p> : undefined}>
            {data.ai.savings.map((s) => (
              <tr key={s.technique}>
                <Td className="font-semibold text-brand-950">{s.technique}</Td>
                <Td>{number(s.calls)}</Td>
                <Td className="text-xs">
                  {number(s.before)} → {number(s.after)}
                </Td>
                <Td>{number(s.savedPct)}%</Td>
              </tr>
            ))}
          </Table>
        </Card>
      </div>
    </>
  );
}
