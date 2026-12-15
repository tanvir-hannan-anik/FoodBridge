import { apiError, authenticateApi } from "@/lib/api/auth";
import { handleMcpRequest } from "@/lib/mcp/http";

/*
 * FoodBridge MCP server over Streamable HTTP (stateless, JSON responses).
 * Auth: the signed-in session cookie (same origin) or `Authorization: Bearer fbk_…` (a personal
 * API token with the "read" scope) for external MCP clients: Cursor, VS Code, Claude, LangGraph,
 * AutoGen, OpenAI Agents SDK, Google ADK. Tools are read-only and scoped to the token's owner.
 * Other transports of the same server: stdio (scripts/mcp-stdio.ts), legacy SSE and WebSocket
 * (scripts/mcp-gateway.ts).
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const caller = await authenticateApi(request, { scope: "read" });
  if (caller instanceof Response) return caller;
  return handleMcpRequest(request, caller.user);
}

export function GET() {
  return apiError(405, "This endpoint is stateless Streamable HTTP: POST JSON-RPC. For SSE or WebSocket use the MCP gateway (scripts/mcp-gateway.ts).");
}
export const DELETE = GET;
