import * as z from "zod";
import { apiError, apiOk, authenticateApi } from "@/lib/api/auth";
import { inventoryRowSchema } from "@/lib/inventory/meta";
import { addInventoryItems, listInventory, projectItem } from "@/lib/inventory/service";

/** GET: open stock with waste risk + recommended action. POST {items: [...]}: add stock lines (source "api"). */
export async function GET(request: Request) {
  const caller = await authenticateApi(request, { scope: "read", roles: ["donor"] });
  if (caller instanceof Response) return caller;
  const all = new URL(request.url).searchParams.get("status") === "all";
  return apiOk({ items: (await listInventory(caller.user.id, all ? "all" : "open")).map(projectItem) });
}

export async function POST(request: Request) {
  const caller = await authenticateApi(request, { scope: "inventory:write", roles: ["donor"] });
  if (caller instanceof Response) return caller;
  const body = z.object({ items: z.array(inventoryRowSchema).min(1).max(500) }).safeParse(await request.json().catch(() => null));
  if (!body.success) return apiError(400, "Invalid items", { issues: body.error.issues.slice(0, 20).map((i) => `${i.path.join(".")}: ${i.message}`) });
  return apiOk({ added: await addInventoryItems(caller.user.id, body.data.items, "api") }, 201);
}
