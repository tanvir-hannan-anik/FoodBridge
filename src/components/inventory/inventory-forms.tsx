"use client";

import { useEffect, useState } from "react";
import { useI18n } from "@/components/i18n-provider";
import { Alert, Button, Input, Select } from "@/components/ui";
import { useFormAction } from "@/components/ui/use-form-action";
import { DEVICE_KINDS, FOOD_CATEGORIES, UNITS } from "@/db/schema";
import { CATEGORY_LABEL, UNIT_LABEL } from "@/lib/donations/meta";
import type { FormState } from "@/lib/validation";

type Action = (state: FormState, formData: FormData) => Promise<FormState>;

/** Every format the intake layer understands (lib/intake): tables, documents, photos (OCR), voice notes (speech-to-text). */
export const IMPORT_ACCEPT = ".csv,.tsv,.txt,.xlsx,.json,.xml,.md,.html,.htm,.pdf,.jpg,.jpeg,.png,.webp,.mp3,.m4a,.wav,.ogg,.webm";

function Feedback({ state }: { state: FormState }) {
  return (
    <>
      {state?.message && <Alert tone="error">{state.message}</Alert>}
      {state?.success && <Alert tone="success">{state.success}</Alert>}
    </>
  );
}

/** Bulk upload of a stock list in any supported format. */
export function InventoryImportForm({ action: serverAction }: { action: Action }) {
  const { state, action, onSubmit, pending } = useFormAction(serverAction);
  const { t } = useI18n();
  return (
    <form action={action} onSubmit={onSubmit} className="space-y-3" noValidate>
      <Feedback state={state} />
      <Input
        label="Stock file"
        name="file"
        type="file"
        accept={IMPORT_ACCEPT}
        className="py-2"
        hint="CSV, Excel, JSON, XML, Markdown or HTML tables, a PDF, a photo of a stock sheet, or a voice note. Columns like Item, Qty, Unit, Expiry are recognised. Up to 5 MB."
        error={state?.errors?.file}
      />
      <Button type="submit" variant="outline" loading={pending} className="rounded-full">
        {t("Import items")}
      </Button>
    </form>
  );
}

/** One stock line typed in by hand. */
export function InventoryItemForm({ action: serverAction }: { action: Action }) {
  const { state, action, onSubmit, pending } = useFormAction(serverAction);
  const { t } = useI18n();
  const e = state?.errors;
  const [tzOffset, setTzOffset] = useState("0");
  // eslint-disable-next-line react-hooks/set-state-in-effect -- device timezone is only known on the client
  useEffect(() => setTzOffset(String(new Date().getTimezoneOffset())), []);
  return (
    <form action={action} onSubmit={onSubmit} className="space-y-3" noValidate>
      <Feedback state={state} />
      <input type="hidden" name="tzOffset" value={tzOffset} />
      <Input label="Item" name="name" placeholder="e.g. Sliced bread" error={e?.name} />
      <div className="grid grid-cols-2 gap-3">
        <Select label="Category" name="category" options={FOOD_CATEGORIES.map((c) => ({ value: c, label: CATEGORY_LABEL[c] }))} error={e?.category} />
        <Input label="SKU" name="sku" optional error={e?.sku} />
        <Input label="Quantity" name="quantity" type="number" step="any" min="0.1" error={e?.quantity} />
        <Select label="Unit" name="unit" options={UNITS.map((u) => ({ value: u, label: UNIT_LABEL[u] }))} error={e?.unit} />
        <Input label="Price per unit (৳)" name="unitPrice" type="number" step="any" min="0" optional error={e?.unitPrice} />
        <Input label="Best before" name="expiresAt" type="datetime-local" error={e?.expiresAt} />
      </div>
      <Button type="submit" variant="outline" loading={pending} className="rounded-full">
        {t("Add item")}
      </Button>
    </form>
  );
}

const KIND_LABEL = { fridge: "Fridge", freezer: "Freezer", room: "Store room", vehicle: "Delivery box / vehicle" } as const;

/** Registers a temperature sensor; the success message carries its key (shown once). */
export function SensorForm({ action: serverAction }: { action: Action }) {
  const { state, action, onSubmit, pending } = useFormAction(serverAction);
  const { t } = useI18n();
  const e = state?.errors;
  return (
    <form action={action} onSubmit={onSubmit} className="space-y-3" noValidate>
      {state?.message && <Alert tone="error">{state.message}</Alert>}
      {state?.success && (
        <Alert tone="success">
          <span className="break-all">{state.success}</span>
        </Alert>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Input label="Sensor name" name="name" placeholder="e.g. Dairy fridge" error={e?.name} />
        <Select label="Kind" name="kind" options={DEVICE_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))} error={e?.kind} />
        <Input label="Lowest safe °C" name="minTemp" type="number" step="0.1" optional hint="Leave empty for the usual range." error={e?.minTemp} />
        <Input label="Highest safe °C" name="maxTemp" type="number" step="0.1" optional error={e?.maxTemp} />
      </div>
      <Button type="submit" variant="outline" loading={pending} className="rounded-full">
        {t("Add sensor")}
      </Button>
    </form>
  );
}

type LiveReading = { deviceId: string; temperature: number; humidity: number | null; anomaly: boolean; recordedAt: string };

/** Real-time sensor feed over Server-Sent Events (/api/iot/stream). EventSource reconnects on its own. */
export function LiveSensorFeed({ devices }: { devices: { id: string; name: string }[] }) {
  const { t, dateTime, number } = useI18n();
  const [readings, setReadings] = useState<LiveReading[]>([]);
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    if (!devices.length) return;
    const source = new EventSource("/api/iot/stream");
    source.addEventListener("hello", () => setConnected(true));
    source.addEventListener("reading", (event) => {
      const reading = JSON.parse((event as MessageEvent<string>).data) as LiveReading;
      setReadings((list) => [reading, ...list].slice(0, 12));
    });
    source.onerror = () => setConnected(false);
    return () => source.close();
  }, [devices.length]);

  if (!devices.length) return null;
  const name = (id: string) => devices.find((d) => d.id === id)?.name ?? id.slice(0, 8);
  return (
    <div aria-live="polite">
      <p className="mb-2 flex items-center gap-2 text-xs font-semibold text-ink-600">
        <span className={connected ? "size-2 rounded-full bg-brand-500" : "size-2 rounded-full bg-ink-300"} />
        {t(connected ? "Live — new readings appear here" : "Connecting…")}
      </p>
      {readings.length ? (
        <ul className="divide-y divide-cream-200 text-sm">
          {readings.map((r) => (
            <li key={`${r.deviceId}-${r.recordedAt}`} className="flex items-center justify-between gap-3 py-1.5">
              <span className="font-medium text-brand-950">{name(r.deviceId)}</span>
              <span className={r.anomaly ? "font-semibold text-red-700" : "text-ink-700"}>
                {number(Math.round(r.temperature * 10) / 10)} °C{r.humidity !== null ? ` · ${number(Math.round(r.humidity))}%` : ""}
              </span>
              <span className="text-xs text-ink-500">{dateTime(new Date(r.recordedAt))}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-ink-500">{t("Waiting for the next reading…")}</p>
      )}
    </div>
  );
}
