import { apiError, apiOk, authenticateApi } from "@/lib/api/auth";
import { donationDetailsFor } from "@/lib/api/v1";
import { isId } from "@/lib/utils";

/** Status, times and timeline of a donation the caller may see (donor owner, NGO, volunteer, admin). */
export async function GET(request: Request, ctx: RouteContext<"/api/v1/donations/[id]">) {
  const caller = await authenticateApi(request, { scope: "read" });
  if (caller instanceof Response) return caller;
  const { id } = await ctx.params;
  const donation = isId(id) ? await donationDetailsFor(caller.user, id) : null;
  return donation ? apiOk({ donation }) : apiError(404, "Not found or not permitted.");
}
