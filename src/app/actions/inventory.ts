"use server";

import { revalidatePath } from "next/cache";
import { INVENTORY_STATUSES, type InventoryStatus } from "@/db/schema";
import { requireRole } from "@/lib/auth/dal";
import { MAX_IMPORT_BYTES, parseInventoryFile } from "@/lib/intake";
import { addInventoryItems, setItemStatus } from "@/lib/inventory/service";
import { registerDevice, removeDevice } from "@/lib/iot/service";
import { isId } from "@/lib/utils";
import { deviceSchema, fieldErrors, formValues, inventoryItemSchema, type FormState } from "@/lib/validation";

/*
 * Donor inventory intelligence (Segment 24): bulk import of stock files (CSV, XLSX, JSON, XML,
 * Markdown, HTML, PDF, photos via OCR, voice notes via speech-to-text), manual stock lines,
 * status changes and cold-chain sensor registration. Thin: auth → validate → service → revalidate.
 */

const PATH = "/donor/inventory";

/** Upload a stock file; every supported format is parsed into rows that pass inventoryRowSchema. */
export async function importInventory(_: FormState, formData: FormData): Promise<FormState> {
  const donor = await requireRole("donor");
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { errors: { file: ["Choose a file to import."] } };
  if (file.size > MAX_IMPORT_BYTES) return { errors: { file: ["Files can be at most 5 MB."] } };

  const result = await parseInventoryFile({ name: file.name, type: file.type, bytes: Buffer.from(await file.arrayBuffer()) }).catch((error: unknown) => {
    console.error("[inventory] import failed", error);
    return null;
  });
  if (!result) return { message: "We couldn’t read that file. Try CSV or Excel, or a clearer photo." };
  if (!result.rows.length) {
    const first = result.errors[0];
    return { message: first ? `No items could be imported. Row ${first.row}: ${first.message}` : "No items found in that file." };
  }
  const added = await addInventoryItems(donor.id, result.rows, result.source);
  revalidatePath(PATH);
  return {
    success: result.errors.length
      ? `Imported ${added} items (${result.source}, read by ${result.engine}). ${result.errors.length} rows were skipped.`
      : `Imported ${added} items (${result.source}, read by ${result.engine}).`,
  };
}

export async function addInventoryItem(_: FormState, formData: FormData): Promise<FormState> {
  const donor = await requireRole("donor");
  const parsed = inventoryItemSchema.safeParse(formValues(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  await addInventoryItems(donor.id, [parsed.data], "manual");
  revalidatePath(PATH);
  return { success: "Item added." };
}

/** Marks a stock line sold / discounted / donated / wasted (bound with the item id and status). */
export async function updateInventoryStatus(itemId: string, status: InventoryStatus, discountPct: number | null) {
  const donor = await requireRole("donor");
  if (!isId(itemId) || !(INVENTORY_STATUSES as readonly string[]).includes(status)) return;
  await setItemStatus(donor.id, itemId, status, discountPct);
  revalidatePath(PATH);
}

/** Registers a sensor. The device key is shown once, in the success message. */
export async function addSensor(_: FormState, formData: FormData): Promise<FormState> {
  const donor = await requireRole("donor");
  const parsed = deviceSchema.safeParse(formValues(formData));
  if (!parsed.success) return { errors: fieldErrors(parsed.error) };
  const { key } = await registerDevice(donor.id, parsed.data);
  revalidatePath(PATH);
  return { success: `Sensor added. Copy its key now — it won’t be shown again: ${key}` };
}

export async function deleteSensor(deviceId: string) {
  const donor = await requireRole("donor");
  if (!isId(deviceId)) return;
  await removeDevice(donor.id, deviceId);
  revalidatePath(PATH);
}
