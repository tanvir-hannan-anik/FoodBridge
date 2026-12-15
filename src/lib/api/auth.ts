import "server-only";

import type { ApiScope, Role, User } from "@/db/schema";
import { resolveApiToken } from "@/lib/api-tokens/service";
import { getCurrentUser } from "@/lib/auth/dal";
import { kvRateLimited } from "@/lib/cache/kv";

/*
 * Authentication for the public REST API (/api/v1/*) and the MCP endpoint.
 *   Authorization: Bearer fbk_…   a personal API token (machine clients), limited to its scopes
 *   fb_session cookie             the signed-in website user (same-origin only), all role scopes
 * Both re-read the user from the database; blocked accounts are refused. Rate limit: 120
 * requests/minute per user, shared across server instances through the KV store (Redis).
 */

export type ApiCaller = { user: User; scopes: ApiScope[]; via: "token" | "session" };

const SESSION_SCOPES: ApiScope[] = ["read", "donations:write", "inventory:write", "webhooks"];

export const apiError = (status: number, error: string, extra: Record<string, unknown> = {}) =>
  Response.json({ error, ...extra }, { status, headers: { "Cache-Control": "no-store" } });

export const apiOk = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

/** Resolves the caller or returns the error Response to send. */
export async function authenticateApi(
  request: Request,
  opts: { scope: ApiScope; roles?: Role[]; activeOnly?: boolean },
): Promise<ApiCaller | Response> {
  const header = request.headers.get("authorization") ?? "";
  let caller: ApiCaller | null = null;
  if (/^Bearer\s+fbk_/i.test(header)) {
    const resolved = await resolveApiToken(header.replace(/^Bearer\s+/i, "").trim());
    if (!resolved) return apiError(401, "Invalid or revoked API token.");
    caller = { ...resolved, via: "token" };
  } else {
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) return apiError(403, "Cross-origin requests need an API token.");
    const user = await getCurrentUser();
    if (!user) return apiError(401, "Authentication required: send Authorization: Bearer <API token>.");
    caller = { user, scopes: user.role === "admin" ? [...SESSION_SCOPES, "ml:publish"] : SESSION_SCOPES, via: "session" };
  }
  if (!caller.scopes.includes(opts.scope)) return apiError(403, `This token lacks the “${opts.scope}” permission.`);
  if (opts.roles && !opts.roles.includes(caller.user.role)) return apiError(403, `Only ${opts.roles.join(" / ")} accounts can do this.`);
  if ((opts.activeOnly ?? true) && caller.user.status !== "active") return apiError(403, "This account is not verified/active yet.");
  if (await kvRateLimited(`api:${caller.user.id}`, 120, 60)) return apiError(429, "Too many requests. Slow down (120/min).");
  return caller;
}
