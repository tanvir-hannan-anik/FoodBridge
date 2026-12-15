import * as z from "zod";
import { apiError, apiOk, authenticateApi } from "@/lib/api/auth";
import { matchCandidates, matchDonationWithNgo } from "@/lib/api/v1";
import { isId } from "@/lib/utils";

/** GET: NGO requests / system matches waiting on the donation. POST {requestId}: accept one (allocateInTx). */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/donations/[id]/match">) {
  const caller = await authenticateApi(request, { scope: "read", roles: ["donor", "admin"] });
  if (caller instanceof Response) return caller;
  const { id } = await ctx.params;
  const candidates = isId(id) ? await matchCandidates(caller.user, id) : null;
  return candidates ? apiOk({ candidates }) : apiError(404, "Not found or not permitted.");
}

export async function POST(request: Request, ctx: RouteContext<"/api/v1/donations/[id]/match">) {
  const caller = await authenticateApi(request, { scope: "donations:write", roles: ["donor", "ngo", "admin"] });
  if (caller instanceof Response) return caller;
  const { id } = await ctx.params;
  const body = z.object({ requestId: z.string().uuid() }).safeParse(await request.json().catch(() => null));
  if (!isId(id) || !body.success) return apiError(400, "Send {\"requestId\": \"<uuid>\"} for a donation id.");
  const error = await matchDonationWithNgo(caller.user, id, body.data.requestId);
  return error ? apiError(409, error) : apiOk({ ok: true, status: "MATCHED" });
}
