import { apiOk, authenticateApi } from "@/lib/api/auth";
import { nearExpiryItems, projectItem } from "@/lib/inventory/service";

/** Open stock expiring within ?hours= (default 48, max 720), riskiest first. Used by foodbridge-inventory-mcp. */
export async function GET(request: Request) {
  const caller = await authenticateApi(request, { scope: "read", roles: ["donor"] });
  if (caller instanceof Response) return caller;
  const hours = Math.min(720, Math.max(1, Number(new URL(request.url).searchParams.get("hours")) || 48));
  return apiOk({ hours, items: (await nearExpiryItems(caller.user.id, hours)).map(projectItem) });
}
