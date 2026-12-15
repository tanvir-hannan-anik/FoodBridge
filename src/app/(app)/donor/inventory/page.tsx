import type { Metadata } from "next";
import Link from "next/link";
import { addInventoryItem, addSensor, deleteSensor, importInventory, updateInventoryStatus } from "@/app/actions/inventory";
import { Table, Td } from "@/components/admin/admin-ui";
import { InventoryImportForm, InventoryItemForm, LiveSensorFeed, SensorForm } from "@/components/inventory/inventory-forms";
import { PageHeader } from "@/components/layout/page-header";
import { Badge, Card, CardBody, CardHeader } from "@/components/ui";
import { requireRole } from "@/lib/auth/dal";
import { UNIT_SHORT } from "@/lib/donations/meta";
import { getI18n } from "@/lib/i18n-server";
import { ACTION_META, INVENTORY_STATUS_LABEL, RISK_TONE } from "@/lib/inventory/meta";
import { donateHref, listInventory } from "@/lib/inventory/service";
import { listDevices } from "@/lib/iot/service";

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getI18n();
  return { title: t("Inventory") };
}

/**
 * Inventory intelligence for shops, restaurants and bakeries (Segment 24). Each stock line gets a
 * waste-risk score from the ML model (lib/insights/waste-risk.ts: expiry, category, weather, fridge
 * sensor excursions) and a recommendation from the rule engine (lib/insights/rules.ts):
 * keep / discount / donate / check storage / remove. "Donate" opens the normal donation form
 * pre-filled; the donor still checks and posts it, so the donation workflow is unchanged.
 */
export default async function DonorInventoryPage() {
  const donor = await requireRole("donor");
  const [items, devices, { t, dateTime, number }] = await Promise.all([listInventory(donor.id), listDevices(donor.id), getI18n()]);
  const atRisk = items.filter((i) => i.band === "high" || i.band === "critical").length;

  return (
    <>
      <PageHeader
        eyebrow="Inventory intelligence"
        title="Stock at risk"
        description="Upload your stock list and connect fridge sensors. We score each item’s risk of going to waste and suggest when to discount it and when to donate it."
      />

      <div className="mb-6 grid grid-cols-3 gap-3">
        {[
          { label: "Items tracked", value: items.length },
          { label: "High risk", value: atRisk },
          { label: "Sensors", value: devices.length },
        ].map((s) => (
          <Card key={s.label} className="p-4">
            <p className="text-xs font-semibold tracking-wide text-ink-500 uppercase">{t(s.label)}</p>
            <p className="mt-1 font-display text-2xl font-semibold text-brand-950">{number(s.value)}</p>
          </Card>
        ))}
      </div>

      <Card className="mb-6">
        <CardHeader title="Your stock" description="Riskiest first within each expiry. Scores update as time passes, the weather changes and sensors report." />
        <Table
          head={[t("Item"), t("Best before"), t("Waste risk"), t("Suggested"), t("Actions")]}
          label="Your stock"
          empty={items.length === 0 ? <p className="px-6 py-5 text-sm text-ink-500">{t("No stock yet. Import a file or add an item below.")}</p> : undefined}
        >
          {[...items]
            .sort((a, b) => b.risk - a.risk)
            .map((item) => {
              const action = ACTION_META[item.recommendation.action];
              return (
                <tr key={item.id}>
                  <Td>
                    <p className="font-semibold text-brand-950">{item.name}</p>
                    <p className="text-xs text-ink-500">
                      {number(item.quantity)} {t(UNIT_SHORT[item.unit])} · {t(INVENTORY_STATUS_LABEL[item.status])}
                      {item.discountPct ? ` −${number(item.discountPct)}%` : ""}
                    </p>
                  </Td>
                  <Td className="text-xs">{dateTime(item.expiresAt)}</Td>
                  <Td>
                    <Badge tone={RISK_TONE[item.band]}>{`${number(Math.round(item.risk * 100))}%`}</Badge>
                    <p className="mt-1 text-[11px] text-ink-500">{item.model}</p>
                  </Td>
                  <Td className="max-w-xs">
                    <Badge tone={action.tone}>
                      {item.recommendation.discountPct ? `${t(action.label)} ${number(item.recommendation.discountPct)}%` : t(action.label)}
                    </Badge>
                    <p className="mt-1 text-xs text-ink-600">{t(item.recommendation.reason)}</p>
                  </Td>
                  <Td>
                    <div className="flex flex-wrap gap-1.5">
                      {item.recommendation.action !== "discard" && (
                        <Link href={donateHref(item)} className="rounded-full bg-brand-600 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-700">
                          {t("Donate")}
                        </Link>
                      )}
                      {item.recommendation.discountPct && item.status !== "DISCOUNTED" && (
                        <StatusButton action={updateInventoryStatus.bind(null, item.id, "DISCOUNTED", item.recommendation.discountPct)} label={t("Discount")} />
                      )}
                      <StatusButton action={updateInventoryStatus.bind(null, item.id, "SOLD", null)} label={t("Sold")} />
                      <StatusButton action={updateInventoryStatus.bind(null, item.id, "DONATED", null)} label={t("Donated")} />
                      <StatusButton action={updateInventoryStatus.bind(null, item.id, "WASTED", null)} label={t("Wasted")} />
                    </div>
                  </Td>
                </tr>
              );
            })}
        </Table>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Import stock" description="From your POS or spreadsheet, a delivery note PDF, a photo or a voice note." />
          <CardBody>
            <InventoryImportForm action={importInventory} />
            <p className="mt-4 text-xs text-ink-500">
              {t("You can also email the file to your FoodBridge inbox, or send it from Zapier, n8n or an AI agent with an API token (Profile → API tokens).")}
            </p>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Add an item" />
          <CardBody>
            <InventoryItemForm action={addInventoryItem} />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Temperature sensors" description="Fridges and delivery boxes report readings to /api/iot/readings with their device key." />
          <CardBody className="space-y-5">
            {devices.length > 0 && (
              <ul className="divide-y divide-cream-200 text-sm">
                {devices.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-3 py-2">
                    <div>
                      <p className="font-semibold text-brand-950">{d.name}</p>
                      <p className="text-xs text-ink-500">
                        {t("Safe {min}–{max} °C", { min: d.minTemp, max: d.maxTemp })}
                        {d.last ? ` · ${t("last {temp} °C, {when}", { temp: Math.round(d.last.temperature * 10) / 10, when: dateTime(d.last.at) })}` : ` · ${t("no readings yet")}`}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {d.excursion24h > 0 && <Badge tone="danger">{t("{n}% out of range", { n: Math.round(d.excursion24h * 100) })}</Badge>}
                      <form action={deleteSensor.bind(null, d.id)}>
                        <button type="submit" className="text-xs font-semibold text-red-700 hover:underline">
                          {t("Remove")}
                        </button>
                      </form>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <SensorForm action={addSensor} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Live readings" description="Streamed as they arrive (Server-Sent Events)." />
          <CardBody>
            {devices.length ? <LiveSensorFeed devices={devices.map((d) => ({ id: d.id, name: d.name }))} /> : <p className="text-sm text-ink-500">{t("Add a sensor to see live readings.")}</p>}
          </CardBody>
        </Card>
      </div>
    </>
  );
}

function StatusButton({ action, label }: { action: (formData: FormData) => Promise<void>; label: string }) {
  return (
    <form action={action}>
      <button type="submit" className="rounded-full border border-brand-900/15 px-3 py-1 text-xs font-semibold text-brand-900 hover:bg-cream-100">
        {label}
      </button>
    </form>
  );
}
