import "server-only";

import { and, asc, eq, inArray, isNull, lt, or } from "drizzle-orm";
import { getDb } from "@/db";
import { inventoryItems, users, type InventoryItem, type InventorySource, type InventoryStatus } from "@/db/schema";
import { encodeDraft, type DonationDraft } from "@/lib/ai/schemas";
import { recommendAction, type Recommendation } from "@/lib/insights/rules";
import { buildFeatures, predictWasteRisk, type RiskBand } from "@/lib/insights/waste-risk";
import { currentWeather } from "@/lib/insights/weather";
import { excursionRates } from "@/lib/iot/service";
import { notify } from "@/lib/notifications/service";
import { emitEvent } from "@/lib/webhooks/service";
import type { InventoryRow } from "./meta";

/*
 * Inventory intelligence for shops, supermarkets and grocery partners (Segment 24):
 * stock lines with expiry → waste-risk score (ML model, see lib/insights/waste-risk.ts) using
 * weather (Open-Meteo) and cold-chain sensor excursions (IoT) → rule-engine recommendation
 * (keep / discount / donate / check storage / remove) → one tap to discount, or to open the
 * donation form pre-filled from the item. Exposed to agents by foodbridge-inventory-mcp through
 * /api/v1/inventory/*. Ownership is enforced in every query (owner_id).
 */

const OPEN: InventoryStatus[] = ["IN_STOCK", "DISCOUNTED"];
const MAX_ITEMS_PER_IMPORT = 500;

export type ScoredItem = InventoryItem & { hoursToExpiry: number; risk: number; band: RiskBand; model: string; recommendation: Recommendation; excursion: number };

async function score(items: InventoryItem[], ownerId: string): Promise<ScoredItem[]> {
  if (!items.length) return [];
  const db = await getDb();
  const [owner] = await db.select({ lat: users.lat, lng: users.lng }).from(users).where(eq(users.id, ownerId)).limit(1);
  const weather = await currentWeather(owner?.lat ?? undefined, owner?.lng ?? undefined);
  const excursions = await excursionRates([...new Set(items.map((i) => i.deviceId).filter((d): d is string => !!d))]);
  return Promise.all(
    items.map(async (item) => {
      const excursion = item.deviceId ? (excursions.get(item.deviceId) ?? 0) : 0;
      const features = buildFeatures({ expiresAt: item.expiresAt, category: item.category, ambientTemp: weather.temperature, excursion, quantity: item.quantity });
      const { risk, band, model } = await predictWasteRisk(features);
      const hoursToExpiry = (item.expiresAt.getTime() - Date.now()) / 3_600_000;
      return { ...item, hoursToExpiry, risk, band, model, excursion, recommendation: recommendAction({ hoursToExpiry, risk, excursion, category: item.category, status: item.status }) };
    }),
  );
}

export async function listInventory(ownerId: string, filter: "open" | "all" = "open", limit = 200) {
  const db = await getDb();
  const rows = await db
    .select()
    .from(inventoryItems)
    .where(and(eq(inventoryItems.ownerId, ownerId), filter === "open" ? inArray(inventoryItems.status, OPEN) : undefined))
    .orderBy(asc(inventoryItems.expiresAt))
    .limit(limit);
  return score(rows, ownerId);
}

/** Open items expiring within `hours`, riskiest first (inventory MCP: list_near_expiry_items). */
export async function nearExpiryItems(ownerId: string, hours = 48) {
  const db = await getDb();
  const rows = await db
    .select()
    .from(inventoryItems)
    .where(and(eq(inventoryItems.ownerId, ownerId), inArray(inventoryItems.status, OPEN), lt(inventoryItems.expiresAt, new Date(Date.now() + hours * 3_600_000))))
    .orderBy(asc(inventoryItems.expiresAt));
  return (await score(rows, ownerId)).sort((a, b) => b.risk - a.risk);
}

export async function getInventoryItem(ownerId: string, itemId: string) {
  const db = await getDb();
  const [row] = await db.select().from(inventoryItems).where(and(eq(inventoryItems.id, itemId), eq(inventoryItems.ownerId, ownerId))).limit(1);
  return row ? (await score([row], ownerId))[0] : null;
}

export async function addInventoryItems(ownerId: string, rows: InventoryRow[], source: InventorySource, deviceId: string | null = null) {
  if (!rows.length) return 0;
  const db = await getDb();
  await db.insert(inventoryItems).values(rows.slice(0, MAX_ITEMS_PER_IMPORT).map((r) => ({ ownerId, ...r, source, deviceId })));
  return Math.min(rows.length, MAX_ITEMS_PER_IMPORT);
}

export async function setItemStatus(ownerId: string, itemId: string, status: InventoryStatus, discountPct: number | null = null) {
  const db = await getDb();
  const rows = await db
    .update(inventoryItems)
    .set({ status, discountPct: status === "DISCOUNTED" ? discountPct : null, updatedAt: new Date() })
    .where(and(eq(inventoryItems.id, itemId), eq(inventoryItems.ownerId, ownerId)))
    .returning({ id: inventoryItems.id });
  return rows.length > 0;
}

export async function linkItemDevice(ownerId: string, itemId: string, deviceId: string | null) {
  const db = await getDb();
  await db.update(inventoryItems).set({ deviceId, updatedAt: new Date() }).where(and(eq(inventoryItems.id, itemId), eq(inventoryItems.ownerId, ownerId)));
}

/** A donation-form draft for this item (the donor still checks and posts the form). */
export function donationDraftFor(item: Pick<InventoryItem, "name" | "category" | "quantity" | "unit" | "expiresAt">): DonationDraft {
  const hours = Math.max(0, (item.expiresAt.getTime() - Date.now()) / 3_600_000);
  return {
    foodType: item.name.slice(0, 120),
    category: item.category,
    quantity: item.quantity,
    unit: item.unit,
    condition: hours < 24 ? "consume_soon" : "good",
    preparedMinutesAgo: null,
    bestBeforeInHours: Math.round(hours * 10) / 10,
    pickupInMinutes: 30,
    pickupAddress: null,
    instructions: "From our shop inventory (FoodBridge inventory intelligence).",
    missing: ["prepared time", "pickup address"],
  };
}

export const donateHref = (item: Parameters<typeof donationDraftFor>[0]) => `/donor/donate?draft=${encodeDraft(donationDraftFor(item))}`;

/**
 * Housekeeping: one inventory alert per item when it becomes high risk (re-alerts after 12 h),
 * to the owner in-app and to their webhooks (inventory.alert).
 */
export async function sweepInventoryAlerts(limit = 200) {
  const db = await getDb();
  const candidates = await db
    .select()
    .from(inventoryItems)
    .where(
      and(
        inArray(inventoryItems.status, OPEN),
        lt(inventoryItems.expiresAt, new Date(Date.now() + 48 * 3_600_000)),
        or(isNull(inventoryItems.alertedAt), lt(inventoryItems.alertedAt, new Date(Date.now() - 12 * 3_600_000))),
      ),
    )
    .limit(limit);
  const byOwner = new Map<string, InventoryItem[]>();
  for (const item of candidates) byOwner.set(item.ownerId, [...(byOwner.get(item.ownerId) ?? []), item]);
  let alerts = 0;
  for (const [ownerId, items] of byOwner) {
    for (const item of await score(items, ownerId)) {
      if (item.band !== "high" && item.band !== "critical") continue;
      await db.transaction(async (tx) => {
        await tx.update(inventoryItems).set({ alertedAt: new Date() }).where(eq(inventoryItems.id, item.id));
        await notify(tx, ownerId, null, "inventory_alert", `“${item.name}” is at ${Math.round(item.risk * 100)}% risk of going to waste. Suggested: ${item.recommendation.reason}`);
        await emitEvent(tx, "inventory.alert", [ownerId], { itemId: item.id, name: item.name, risk: item.risk, action: item.recommendation.action, discountPct: item.recommendation.discountPct, expiresAt: item.expiresAt.toISOString() });
      });
      alerts++;
    }
  }
  return alerts;
}

/** API / MCP projection of a scored item. */
export function projectItem(i: ScoredItem) {
  return {
    id: i.id,
    name: i.name,
    sku: i.sku,
    category: i.category,
    quantity: i.quantity,
    unit: i.unit,
    unitPrice: i.unitPrice,
    expiresAt: i.expiresAt.toISOString(),
    hoursToExpiry: Math.round(i.hoursToExpiry * 10) / 10,
    status: i.status,
    discountPct: i.discountPct,
    wasteRisk: Math.round(i.risk * 1000) / 1000,
    riskBand: i.band,
    model: i.model,
    storageExcursion24h: Math.round(i.excursion * 100) / 100,
    recommendation: i.recommendation,
    donateUrl: donateHref(i),
  };
}
