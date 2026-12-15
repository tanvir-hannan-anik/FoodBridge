import { apiError, apiOk, authenticateApi } from "@/lib/api/auth";
import { createDonationFor, listDonationsFor } from "@/lib/api/v1";

/** GET: donations relevant to the caller. POST: a donor posts a donation (same validation as the web form). */
export async function GET(request: Request) {
  const caller = await authenticateApi(request, { scope: "read" });
  if (caller instanceof Response) return caller;
  const limit = Math.min(50, Math.max(1, Number(new URL(request.url).searchParams.get("limit")) || 20));
  return apiOk({ donations: await listDonationsFor(caller.user, limit) });
}

export async function POST(request: Request) {
  const caller = await authenticateApi(request, { scope: "donations:write", roles: ["donor"] });
  if (caller instanceof Response) return caller;
  const result = await createDonationFor(caller.user, await request.json().catch(() => null));
  if ("errors" in result) return apiError(400, "Invalid donation", { fields: result.errors });
  return apiOk({ id: result.id, url: `/donor/donations/${result.id}` }, 201);
}
