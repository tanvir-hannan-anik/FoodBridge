import "server-only";

import { and, eq, inArray } from "drizzle-orm";
import * as z from "zod";
import { getDb } from "@/db";
import { donations, foodRequests, users, type DonationStatus, type User } from "@/db/schema";
import { recordActivity } from "@/lib/admin/log";
import { adminCompleteDonation, adminConfirmDelivery, adminOfferToVolunteer, getAdminDonation, listAdminDonations, listVolunteerChoices } from "@/lib/admin/service";
import { ACTIVE_STATUSES } from "@/lib/donations/meta";
import { createDonation, getDonorDonation, listDonorDonations } from "@/lib/donations/service";
import { acceptRequest, completeDonation, confirmReceived, getNgoDonation, listAvailableDonations } from "@/lib/ngo/service";
import { acceptMatch, matchOpenNeeds } from "@/lib/requests/service";
import { cleanText, donationSchema } from "@/lib/validation";
import { acceptTask, confirmDelivery, confirmPickup, getVolunteerTask, listOpenTasks, startDelivery } from "@/lib/volunteer/service";

/*
 * FoodBridge REST API v1: donation operations for machine clients (the Python
 * foodbridge-donation-mcp server, AutoGen / OpenAI Agents SDK / Google ADK agents, Zapier, n8n).
 *
 * Nothing here has its own business rules: each operation calls the same service the website
 * uses, with the caller's role and ownership (restrictTo…), so the workflow invariants
 * (transitionInTx, allocateInTx, dispatch, safety holds, expiry) apply unchanged. Responses are
 * explicit projections: no phone numbers, street addresses, coordinates or photos.
 */

type Row = { id: string; foodType: string; quantity: number; unit: string; status: string; expiresAt: Date; pickupAt?: Date; category?: string };
const project = (r: Row) => ({
  id: r.id,
  foodType: r.foodType,
  category: r.category ?? null,
  quantity: r.quantity,
  unit: r.unit,
  status: r.status,
  pickupAt: r.pickupAt?.toISOString() ?? null,
  expiresAt: r.expiresAt.toISOString(),
});

/** Donations relevant to the caller: available food (NGO), open tasks (volunteer), own active donations (donor), all active (admin). */
export async function listDonationsFor(user: User, limit = 20) {
  if (user.role === "ngo") return (await listAvailableDonations(user.id, {}, limit)).map((r) => ({ ...project(r), area: r.donorArea }));
  if (user.role === "volunteer") return (await listOpenTasks(user, limit)).map((r) => ({ ...project(r), toPickupKm: r.toPickupKm }));
  if (user.role === "donor") return (await listDonorDonations(user.id, "active", limit)).map(project);
  return (await listAdminDonations({}, 100)).filter((r) => ACTIVE_STATUSES.includes(r.status)).slice(0, limit).map(project);
}

/** Same body as the website's donation form (datetime-local strings + tzOffset minutes). */
export async function createDonationFor(user: User, body: unknown): Promise<{ id: string } | { errors: Record<string, string[] | undefined> }> {
  const clean = Object.fromEntries(Object.entries((body ?? {}) as Record<string, unknown>).map(([k, v]) => [k, typeof v === "string" ? cleanText(v) : v]));
  const parsed = donationSchema.safeParse(clean);
  if (!parsed.success) return { errors: z.flattenError(parsed.error).fieldErrors as Record<string, string[] | undefined> };
  const id = await createDonation(user.id, parsed.data, null);
  await matchOpenNeeds();
  return { id };
}

export async function donationDetailsFor(user: User, donationId: string) {
  const row =
    user.role === "donor"
      ? await getDonorDonation(user.id, donationId)
      : user.role === "ngo"
        ? await getNgoDonation(user.id, donationId)
        : user.role === "volunteer"
          ? await getVolunteerTask(user, donationId)
          : await getAdminDonation(donationId);
  if (!row) return null;
  const events =
    "events" in row && Array.isArray(row.events)
      ? row.events.map((e: { status: string; createdAt: Date }) => ({ status: e.status, at: e.createdAt.toISOString() }))
      : [];
  return { ...project(row as unknown as Row), deliverBy: "deliverBy" in row && row.deliverBy instanceof Date ? row.deliverBy.toISOString() : null, events };
}

/** NGO requests and system matches waiting on this donation (match candidates). */
export async function matchCandidates(user: User, donationId: string) {
  const db = await getDb();
  const [d] = await db.select({ donorId: donations.donorId }).from(donations).where(eq(donations.id, donationId));
  if (!d || (user.role === "donor" && d.donorId !== user.id) || (user.role !== "donor" && user.role !== "admin")) return null;
  const rows = await db
    .select({ requestId: foodRequests.id, kind: foodRequests.status, quantity: foodRequests.quantity, people: foodRequests.people, ngo: users.organizationName, ngoArea: users.area, createdAt: foodRequests.createdAt })
    .from(foodRequests)
    .innerJoin(users, eq(users.id, foodRequests.ngoId))
    .where(and(eq(foodRequests.donationId, donationId), inArray(foodRequests.status, ["PENDING", "MATCHED"])));
  return rows.map((r) => ({ ...r, kind: r.kind === "PENDING" ? "direct_request" : "system_match", createdAt: r.createdAt.toISOString() }));
}

/** Accepts one NGO for the donation: donor → direct request; NGO / admin → system match. Returns an error string or null. */
export async function matchDonationWithNgo(user: User, donationId: string, requestId: string): Promise<string | null> {
  const db = await getDb();
  const [req] = await db.select({ donationId: foodRequests.donationId, status: foodRequests.status, ngoId: foodRequests.ngoId }).from(foodRequests).where(eq(foodRequests.id, requestId));
  if (!req || req.donationId !== donationId) return "That request isn’t for this donation.";
  if (user.role === "donor" && req.status === "PENDING") return acceptRequest(user.id, requestId);
  if (user.role === "ngo" && req.status === "MATCHED" && req.ngoId === user.id) return acceptMatch(requestId, { ngoId: user.id, actorId: user.id });
  if (user.role === "admin" && req.status === "MATCHED") return acceptMatch(requestId, { actorId: user.id });
  return "You can’t accept this request.";
}

/** Volunteer: accept the task yourself. Admin: offer it to a chosen volunteer (or list candidates). */
export async function assignVolunteer(user: User, donationId: string, volunteerId: string | null) {
  if (user.role === "volunteer") return (await acceptTask(user.id, donationId)) ? { ok: true as const } : { error: "This task isn’t available to you (taken, offered to someone else, or expired)." };
  if (user.role !== "admin") return { error: "Only volunteers (for themselves) and admins can assign." };
  if (!volunteerId) return { candidates: (await listVolunteerChoices(donationId)).slice(0, 10) };
  const result = await adminOfferToVolunteer(user.id, donationId, volunteerId);
  if (result !== true) return { error: result };
  await recordActivity({ actorId: user.id, action: "api_assign_volunteer", targetType: "donation", targetId: donationId, note: volunteerId });
  return { ok: true as const, offered: true };
}

export const statusUpdateSchema = z.object({
  status: z.enum(["PICKED_UP", "IN_TRANSIT", "DELIVERED", "COMPLETED"]),
  note: z.string().trim().max(300).optional(),
  mealsServed: z.coerce.number().int().min(1).max(100_000).optional(),
});

/** Moves a delivery forward through the normal workflow for the caller's role. */
export async function updateDeliveryStatus(user: User, donationId: string, input: z.infer<typeof statusUpdateSchema>): Promise<string | null> {
  const note = input.note ? cleanText(input.note) : null;
  const to: DonationStatus = input.status;
  let ok: boolean | string = false;
  if (user.role === "volunteer") {
    if (to === "PICKED_UP") ok = await confirmPickup(user.id, donationId, note, null);
    else if (to === "IN_TRANSIT") ok = await startDelivery(user.id, donationId);
    else if (to === "DELIVERED") ok = await confirmDelivery(user.id, donationId, note, null);
  } else if (user.role === "ngo") {
    if (to === "DELIVERED") ok = await confirmReceived(user.id, donationId);
    else if (to === "COMPLETED") ok = input.mealsServed ? await completeDonation(user.id, donationId, input.mealsServed) : "mealsServed is required to complete.";
  } else if (user.role === "admin") {
    if (to === "DELIVERED") ok = await adminConfirmDelivery(user.id, donationId, note ?? "Confirmed through the API");
    else if (to === "COMPLETED") ok = input.mealsServed ? await adminCompleteDonation(user.id, donationId, input.mealsServed) : "mealsServed is required to complete.";
  }
  if (typeof ok === "string") return ok;
  return ok ? null : `Can’t move this donation to ${to} (wrong current status, not yours, or not allowed for your role).`;
}
