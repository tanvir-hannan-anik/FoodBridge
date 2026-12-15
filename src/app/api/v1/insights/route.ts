import { apiOk, authenticateApi } from "@/lib/api/auth";
import { getAdminInsights } from "@/lib/insights/service";

/** Admin insights as JSON (same data as /admin/insights): forecast, anomalies, sensors, inventory, models, AI stack. */
export async function GET(request: Request) {
  const caller = await authenticateApi(request, { scope: "read", roles: ["admin"] });
  if (caller instanceof Response) return caller;
  return apiOk(await getAdminInsights());
}
