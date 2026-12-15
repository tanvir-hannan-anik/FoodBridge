import * as z from "zod";
import { FOOD_CATEGORIES, UNITS, type FoodCategory, type InventoryStatus, type Unit } from "@/db/schema";
import type { BadgeTone } from "@/components/ui/badge";
import type { InventoryAction } from "@/lib/insights/rules";

/*
 * Inventory intelligence (Segment 24): labels and the normalised import row. Every intake channel
 * (web form, CSV/XLSX/JSON/XML/PDF/Markdown/HTML upload, OCR of a photographed list, voice note,
 * email, REST API, the Python ingestion CLI) produces rows that must pass inventoryRowSchema.
 */

export const INVENTORY_STATUS_LABEL: Record<InventoryStatus, string> = {
  IN_STOCK: "In stock",
  DISCOUNTED: "Discounted",
  DONATED: "Donated",
  SOLD: "Sold",
  WASTED: "Wasted",
};

export const ACTION_META: Record<InventoryAction, { label: string; tone: BadgeTone }> = {
  discard: { label: "Remove from sale", tone: "danger" },
  check_storage: { label: "Check storage", tone: "danger" },
  donate: { label: "Donate now", tone: "brand" },
  discount: { label: "Discount", tone: "warning" },
  keep: { label: "Keep selling", tone: "neutral" },
};

export const RISK_TONE: Record<"low" | "medium" | "high" | "critical", BadgeTone> = { low: "success", medium: "warning", high: "danger", critical: "danger" };

/** Common words people use in spreadsheets → our category / unit values. */
const CATEGORY_ALIASES: Record<string, FoodCategory> = {
  meal: "cooked", food: "cooked", biryani: "cooked", rice: "cooked", curry: "cooked", cooked: "cooked",
  bread: "bakery", cake: "bakery", bun: "bakery", bakery: "bakery", biscuit: "packaged",
  milk: "dairy", yogurt: "dairy", doi: "dairy", cheese: "dairy", dairy: "dairy",
  vegetable: "fruits_veg", vegetables: "fruits_veg", fruit: "fruits_veg", fruits: "fruits_veg", produce: "fruits_veg",
  meat: "raw", fish: "raw", chicken: "raw", egg: "raw", eggs: "raw", raw: "raw",
  packaged: "packaged", snacks: "packaged", noodles: "packaged", juice: "packaged", canned: "packaged",
};
const UNIT_ALIASES: Record<string, Unit> = {
  kg: "kg", kgs: "kg", kilo: "kg", kilogram: "kg", kilograms: "kg",
  l: "litres", ltr: "litres", liter: "litres", litre: "litres", liters: "litres", litres: "litres",
  pc: "pieces", pcs: "pieces", piece: "pieces", pieces: "pieces", unit: "pieces", units: "pieces", item: "pieces", items: "pieces",
  pkt: "packets", pack: "packets", packs: "packets", packet: "packets", packets: "packets",
  box: "boxes", boxes: "boxes", carton: "boxes", cartons: "boxes", plate: "plates", plates: "plates", portion: "plates", portions: "plates",
};

export function normaliseCategory(value: unknown): FoodCategory {
  const v = String(value ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if ((FOOD_CATEGORIES as readonly string[]).includes(v)) return v as FoodCategory;
  const word = Object.keys(CATEGORY_ALIASES).find((k) => v.includes(k));
  return word ? CATEGORY_ALIASES[word] : "other";
}

export function normaliseUnit(value: unknown): Unit {
  const v = String(value ?? "").trim().toLowerCase();
  if ((UNITS as readonly string[]).includes(v)) return v as Unit;
  return UNIT_ALIASES[v] ?? "pieces";
}

/** Dates as written in shop sheets: ISO, 14/12/2026, 14-12-2026, 2026/12/14, Excel serial numbers. */
export function parseLooseDate(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "number" && value > 30_000 && value < 80_000) return new Date(Date.UTC(1899, 11, 30) + value * 86_400_000);
  const s = String(value ?? "").trim();
  const dmy = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/);
  if (dmy) return new Date(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]), Number(dmy[4] ?? 23), Number(dmy[5] ?? 59));
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t);
}

export const inventoryRowSchema = z.object({
  name: z.string().trim().min(2, "Each item needs a name.").max(120),
  sku: z.string().trim().max(60).nullish().transform((v) => v || null),
  category: z.unknown().optional().transform(normaliseCategory),
  quantity: z.coerce.number().positive("Quantity must be more than 0.").max(100_000),
  unit: z.unknown().optional().transform(normaliseUnit),
  unitPrice: z
    .union([z.literal(""), z.null(), z.coerce.number().min(0).max(1_000_000)])
    .optional()
    .transform((v) => (typeof v === "number" ? v : null)),
  expiresAt: z.unknown().optional().transform((v, ctx) => {
    const d = parseLooseDate(v);
    if (!d) ctx.addIssue({ code: "custom", message: "Expiry date is missing or not a date." });
    return d ?? new Date(0);
  }),
});
export type InventoryRow = z.output<typeof inventoryRowSchema>;

/** Header names people use → our field names (lower-cased, spaces removed). */
export const HEADER_ALIASES: Record<string, keyof z.input<typeof inventoryRowSchema>> = {
  name: "name", item: "name", product: "name", productname: "name", description: "name", food: "name", itemname: "name",
  sku: "sku", code: "sku", barcode: "sku",
  category: "category", type: "category", group: "category",
  quantity: "quantity", qty: "quantity", stock: "quantity", amount: "quantity", count: "quantity",
  unit: "unit", uom: "unit", units: "unit",
  price: "unitPrice", unitprice: "unitPrice", mrp: "unitPrice", cost: "unitPrice",
  expiry: "expiresAt", expires: "expiresAt", expiresat: "expiresAt", expirydate: "expiresAt", bestbefore: "expiresAt", bbd: "expiresAt", exp: "expiresAt", useby: "expiresAt",
};
