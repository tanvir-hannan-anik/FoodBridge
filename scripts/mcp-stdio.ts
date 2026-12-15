/*
 * FoodBridge MCP server over **stdio**, for desktop MCP hosts (Claude Desktop, Claude Code,
 * Cursor, VS Code). Configured in .mcp.json / .cursor/mcp.json / .vscode/mcp.json.
 *
 * Two modes:
 *   proxy  (FOODBRIDGE_MCP_URL set)  forwards every request to a running FoodBridge's
 *          /api/mcp (Streamable HTTP) with your API token, so it works against production
 *          and never opens the database itself.
 *   direct (otherwise)               opens the database (DATABASE_URL, or a DATABASE_DIR that no
 *          dev server is using) and serves the same tools in-process.
 * Both need FOODBRIDGE_API_TOKEN (Profile → API tokens, "read" permission).
 *
 *   npx tsx --conditions=react-server scripts/mcp-stdio.ts
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";

// stdout carries the protocol: route every log line to stderr.
console.log = console.error;
console.info = console.error;

const token = process.env.FOODBRIDGE_API_TOKEN ?? "";

async function proxy(url: string) {
  const upstream = new Client({ name: "foodbridge-stdio-proxy", version: "1.0.0" });
  await upstream.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { Authorization: `Bearer ${token}` } } }));
  const server = new Server({ name: "foodbridge", version: "1.0.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, () => upstream.listTools());
  server.setRequestHandler(CallToolRequestSchema, (req) => upstream.callTool(req.params));
  await server.connect(new StdioServerTransport());
  console.error(`[foodbridge-mcp] stdio proxy → ${url}`);
}

async function direct() {
  const { resolveApiToken } = await import("../src/lib/api-tokens/service");
  const { createFoodBridgeMcpServer } = await import("../src/lib/mcp/server");
  const caller = await resolveApiToken(token);
  if (!caller || !caller.scopes.includes("read")) throw new Error("FOODBRIDGE_API_TOKEN is missing, revoked or lacks the read scope.");
  await createFoodBridgeMcpServer(caller.user).connect(new StdioServerTransport());
  console.error(`[foodbridge-mcp] stdio server for ${caller.user.role} ${caller.user.id}`);
}

(process.env.FOODBRIDGE_MCP_URL ? proxy(process.env.FOODBRIDGE_MCP_URL) : direct()).catch((error) => {
  console.error("[foodbridge-mcp]", error instanceof Error ? error.message : error);
  process.exit(1);
});
