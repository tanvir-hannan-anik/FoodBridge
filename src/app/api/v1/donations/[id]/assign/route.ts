import * as z from "zod";
import { apiError, apiOk, authenticateApi } from "@/lib/api/auth";
import { assignVolunteer } from "@/lib/api/v1";
import { isId } from "@/lib/utils";

/** Volunteer: accept this pickup. Admin: {volunteerId} offers it to that volunteer; without it, lists candidates. */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/donations/[id]/assign">) {
  const caller = await authenticateApi(request, { scope: "donations:write", roles: ["volunteer", "admin"] });
  if (caller instanceof Response) return caller;
  const { id } = await ctx.params;
  const body = z.object({ volunteerId: z.string().uuid().nullish() }).safeParse((await request.json().catch(() => ({}))) ?? {});
  if (!isId(id) || !body.success) return apiError(400, "Invalid donation or volunteer id.");
  const result = await assignVolunteer(caller.user, id, body.data.volunteerId ?? null);
  return "error" in result && result.error ? apiError(409, result.error) : apiOk(result);
}
