import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb } from "@/db";
import { apiTokens, users, API_SCOPES, type ApiScope, type User } from "@/db/schema";
import { recordActivity } from "@/lib/admin/log";

/*
 * Personal API tokens (Segment 24) for machine clients acting for a user: the Python MCP servers
 * (foodbridge-donation-mcp, foodbridge-inventory-mcp), agent frameworks (AutoGen, OpenAI Agents
 * SDK, Google ADK), MCP clients (Cursor, VS Code, Claude), Zapier, Airflow and the IoT simulator.
 *
 *   - Format `fbk_<43 url-safe chars>`; shown once; only its SHA-256 is stored.
 *   - A token acts as its owner: every endpoint applies the owner's role, status and ownership
 *     rules exactly as for the website. Scopes can only narrow that, never widen it.
 *   - Revoked on demand, and implicitly when the owner is suspended/deactivated (status check).
 */

export const TOKEN_PREFIX = "fbk_";
const MAX_TOKENS_PER_USER = 10;

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Scopes a role may hold. ml:publish (model registry) is admin-only. */
export function allowedScopes(role: User["role"]): ApiScope[] {
  if (role === "admin") return [...API_SCOPES];
  if (role === "donor") return ["read", "donations:write", "inventory:write", "webhooks"];
  return ["read", "donations:write", "webhooks"];
}

export async function listApiTokens(userId: string) {
  const db = await getDb();
  return db
    .select({ id: apiTokens.id, name: apiTokens.name, scopes: apiTokens.scopes, lastUsedAt: apiTokens.lastUsedAt, createdAt: apiTokens.createdAt })
    .from(apiTokens)
    .where(and(eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)))
    .orderBy(desc(apiTokens.createdAt));
}

/** Creates a token and returns its plain value (the only time it is visible), or an error string. */
export async function createApiToken(user: User, name: string, scopes: ApiScope[]): Promise<{ token: string } | string> {
  const allowed = allowedScopes(user.role);
  const granted = scopes.filter((s) => allowed.includes(s));
  if (!granted.length) return "Choose at least one permission.";
  if ((await listApiTokens(user.id)).length >= MAX_TOKENS_PER_USER) return "You already have 10 active tokens. Revoke one first.";
  const token = TOKEN_PREFIX + randomBytes(32).toString("base64url");
  const db = await getDb();
  const [row] = await db.insert(apiTokens).values({ userId: user.id, name, tokenHash: hashToken(token), scopes: granted.join(",") }).returning({ id: apiTokens.id });
  await recordActivity({ actorId: user.id, action: "api_token_created", targetType: "user", targetId: user.id, note: `${name} (${granted.join(", ")}) ${row.id}` });
  return { token };
}

export async function revokeApiToken(userId: string, tokenId: string) {
  const db = await getDb();
  const rows = await db
    .update(apiTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiTokens.id, tokenId), eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)))
    .returning({ id: apiTokens.id });
  if (rows.length) await recordActivity({ actorId: userId, action: "api_token_revoked", targetType: "user", targetId: userId, note: tokenId });
  return rows.length > 0;
}

/** Resolves a bearer token to its active owner and scopes; null for unknown, revoked or blocked. */
export async function resolveApiToken(token: string): Promise<{ user: User; scopes: ApiScope[] } | null> {
  if (!token.startsWith(TOKEN_PREFIX) || token.length < 40) return null;
  const db = await getDb();
  const [row] = await db
    .select({ token: apiTokens, user: users })
    .from(apiTokens)
    .innerJoin(users, eq(users.id, apiTokens.userId))
    .where(and(eq(apiTokens.tokenHash, hashToken(token)), isNull(apiTokens.revokedAt)))
    .limit(1);
  if (!row || row.user.status === "suspended" || row.user.status === "deactivated") return null;
  // Throttle the write: last-used is informative, not an audit trail.
  if (!row.token.lastUsedAt || Date.now() - row.token.lastUsedAt.getTime() > 60_000) {
    await db.update(apiTokens).set({ lastUsedAt: new Date() }).where(eq(apiTokens.id, row.token.id));
  }
  const allowed = allowedScopes(row.user.role);
  return { user: row.user, scopes: row.token.scopes.split(",").filter((s): s is ApiScope => allowed.includes(s as ApiScope)) };
}
