import * as z from "zod";
import { INVENTORY_STATUSES } from "@/db/schema";
import { apiError, apiOk, authenticateApi } from "@/lib/api/auth";
import { getInventoryItem, projectItem, setItemStatus } from "@/lib/inventory/service";
import { isId } from "@/lib/utils";

export async function GET(request: Request, ctx: RouteContext<"/api/v1/inventory/[id]">) {
  const caller = await authenticateApi(request, { scope: "read", roles: ["donor"] });
  if (caller instanceof Response) return caller;
  const { id } = await ctx.params;
  const item = isId(id) ? await getInventoryItem(caller.user.id, id) : null;
  return item ? apiOk({ item: projectItem(item) }) : apiError(404, "Not found.");
}

/** Apply an action: {status: "DISCOUNTED", discountPct: 30} | SOLD | DONATED | WASTED | IN_STOCK. */
export async function PATCH(request: Request, ctx: RouteContext<"/api/v1/inventory/[id]">) {
  const caller = await authenticateApi(request, { scope: "inventory:write", roles: ["donor"] });
  if (caller instanceof Response) return caller;
  const { id } = await ctx.params;
  const body = z.object({ status: z.enum(INVENTORY_STATUSES), discountPct: z.number().int().min(1).max(90).nullish() }).safeParse(await request.json().catch(() => null));
  if (!isId(id) || !body.success) return apiError(400, "Send {status, discountPct?}.");
  if (body.data.status === "DISCOUNTED" && !body.data.discountPct) return apiError(400, "discountPct is required for DISCOUNTED.");
  return (await setItemStatus(caller.user.id, id, body.data.status, body.data.discountPct ?? null)) ? apiOk({ ok: true }) : apiError(404, "Not found.");
}
