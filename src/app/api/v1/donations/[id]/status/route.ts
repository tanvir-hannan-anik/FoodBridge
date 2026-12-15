import * as z from "zod";
import { apiError, apiOk, authenticateApi } from "@/lib/api/auth";
import { statusUpdateSchema, updateDeliveryStatus } from "@/lib/api/v1";
import { isId } from "@/lib/utils";

/** Delivery progress through the normal workflow: PICKED_UP, IN_TRANSIT, DELIVERED (volunteer/NGO/admin), COMPLETED (NGO/admin). */
export async function POST(request: Request, ctx: RouteContext<"/api/v1/donations/[id]/status">) {
  const caller = await authenticateApi(request, { scope: "donations:write", roles: ["volunteer", "ngo", "admin"] });
  if (caller instanceof Response) return caller;
  const { id } = await ctx.params;
  const body = statusUpdateSchema.safeParse(await request.json().catch(() => null));
  if (!isId(id)) return apiError(404, "Not found.");
  if (!body.success) return apiError(400, "Invalid status update", { fields: z.flattenError(body.error).fieldErrors });
  const error = await updateDeliveryStatus(caller.user, id, body.data);
  return error ? apiError(409, error) : apiOk({ ok: true, status: body.data.status });
}
