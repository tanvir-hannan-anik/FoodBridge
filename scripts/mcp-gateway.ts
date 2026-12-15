/*
 * Starts the FoodBridge MCP gateway (src/lib/mcp/gateway.ts): legacy SSE + WebSocket transports.
 *
 *   SSE        GET  http://localhost:8765/sse   (Authorization: Bearer fbk_…), POST /messages?sessionId=…
 *   WebSocket  ws://localhost:8765/ws?token=fbk_…   (subprotocol "mcp")
 *
 *   MCP_GATEWAY_PORT=8765 npx tsx --conditions=react-server scripts/mcp-gateway.ts   (npm run mcp:gateway)
 * Uses DATABASE_URL, or a DATABASE_DIR no other process has open (PGlite is single-process).
 */
const PORT = Number(process.env.MCP_GATEWAY_PORT ?? 8765);

async function main() {
  const { startMcpGateway } = await import("../src/lib/mcp/gateway");
  await startMcpGateway(PORT);
  console.log(`[mcp-gateway] SSE http://localhost:${PORT}/sse · WebSocket ws://localhost:${PORT}/ws`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
