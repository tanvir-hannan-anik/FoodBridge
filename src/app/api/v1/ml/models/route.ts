import { apiError, apiOk, authenticateApi } from "@/lib/api/auth";
import { listModels, publishModel, publishModelSchema } from "@/lib/insights/models";

/** Model registry. POST is used by data-platform/ml (Airflow `publish_models` task) with an admin token. */
export async function GET(request: Request) {
  const caller = await authenticateApi(request, { scope: "read" });
  if (caller instanceof Response) return caller;
  return apiOk({ models: await listModels(50) });
}

export async function POST(request: Request) {
  const caller = await authenticateApi(request, { scope: "ml:publish", roles: ["admin"] });
  if (caller instanceof Response) return caller;
  const body = publishModelSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return apiError(400, "Invalid model", { issues: body.error.issues.slice(0, 10).map((i) => `${i.path.join(".")}: ${i.message}`) });
  return apiOk({ id: await publishModel(caller.user, body.data) }, 201);
}
