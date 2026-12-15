import * as z from "zod";
import { DEVICE_KINDS } from "@/db/schema";
import { apiError, apiOk, authenticateApi } from "@/lib/api/auth";
import { listDevices, registerDevice } from "@/lib/iot/service";

/** GET: your cold-chain sensors with last reading. POST {name, kind, minTemp?, maxTemp?}: register one (device key returned once). */
export async function GET(request: Request) {
  const caller = await authenticateApi(request, { scope: "read", roles: ["donor"] });
  if (caller instanceof Response) return caller;
  return apiOk({ devices: await listDevices(caller.user.id) });
}

export async function POST(request: Request) {
  const caller = await authenticateApi(request, { scope: "inventory:write", roles: ["donor"] });
  if (caller instanceof Response) return caller;
  const body = z
    .object({ name: z.string().trim().min(2).max(60), kind: z.enum(DEVICE_KINDS), minTemp: z.number().min(-40).max(40).optional(), maxTemp: z.number().min(-40).max(60).optional() })
    .safeParse(await request.json().catch(() => null));
  if (!body.success) return apiError(400, "Send {name, kind: fridge|freezer|room|vehicle, minTemp?, maxTemp?}.");
  const device = await registerDevice(caller.user.id, body.data);
  return apiOk({ ...device, note: "Store the key now; it is not shown again. Send readings to POST /api/iot/readings with X-Device-Key." }, 201);
}
