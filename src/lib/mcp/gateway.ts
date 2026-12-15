import "server-only";

import { createServer, type IncomingMessage } from "node:http";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { WebSocketServer } from "ws";
import { resolveApiToken } from "@/lib/api-tokens/service";
import { createFoodBridgeMcpServer } from "./server";
import { WebSocketServerTransport } from "./transports/websocket";

/*
 * MCP gateway: the FoodBridge MCP server on the transports a serverless route can't hold open.
 *   SSE (legacy, MCP 2024-11-05)  GET /sse → event stream; POST /messages?sessionId=…
 *   WebSocket                     /ws?token=fbk_…  (subprotocol "mcp")
 *   health                        GET /health
 * Auth: personal API token with the "read" scope (Bearer header, or ?token= for WebSocket clients,
 * which can't set headers). One MCP server instance per connection, scoped to the token's owner.
 * Started by scripts/mcp-gateway.ts; Streamable HTTP is served by the app at /api/mcp.
 */

async function authenticate(req: IncomingMessage, url: URL) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, "") ?? url.searchParams.get("token") ?? "";
  const caller = await resolveApiToken(token);
  return caller && caller.scopes.includes("read") && caller.user.status === "active" ? caller.user : null;
}

export function startMcpGateway(port: number) {
  const sse = new Map<string, SSEServerTransport>();

  const http = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    try {
      if (req.method === "GET" && url.pathname === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ ok: true, transports: ["sse", "websocket"], sessions: sse.size }));
        return;
      }
      if (req.method === "GET" && url.pathname === "/sse") {
        const user = await authenticate(req, url);
        if (!user) return void res.writeHead(401).end("Invalid API token");
        const transport = new SSEServerTransport("/messages", res);
        sse.set(transport.sessionId, transport);
        res.on("close", () => sse.delete(transport.sessionId));
        await createFoodBridgeMcpServer(user).connect(transport);
        return;
      }
      if (req.method === "POST" && url.pathname === "/messages") {
        const transport = sse.get(url.searchParams.get("sessionId") ?? "");
        if (!transport) return void res.writeHead(404).end("Unknown session");
        await transport.handlePostMessage(req, res);
        return;
      }
      res.writeHead(404).end("Not found");
    } catch (error) {
      console.error("[mcp-gateway]", error);
      if (!res.headersSent) res.writeHead(500).end("MCP gateway error");
    }
  });

  const wss = new WebSocketServer({ noServer: true, handleProtocols: (protocols) => (protocols.has("mcp") ? "mcp" : false) });
  http.on("upgrade", async (req, socket, head) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
    const user = url.pathname === "/ws" ? await authenticate(req, url) : null;
    if (!user) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      const server = createFoodBridgeMcpServer(user);
      ws.on("close", () => void server.close());
      void server.connect(new WebSocketServerTransport(ws));
    });
  });

  return new Promise<{ close: () => Promise<void> }>((resolve) =>
    http.listen(port, () => resolve({ close: () => new Promise<void>((done) => { wss.close(); http.closeAllConnections(); http.close(() => done()); }) })),
  );
}
