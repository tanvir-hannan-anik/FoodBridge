---
name: foodbridge-mcp
description: Use when adding or changing FoodBridge MCP tools, transports (Streamable HTTP, stdio, SSE, WebSocket) or the Python MCP servers and agents that use them.
---

# FoodBridge MCP

| Server | Code | Transport |
|---|---|---|
| foodbridge (TS, read-only tools) | `src/lib/mcp/server.ts` | `/api/mcp` (Streamable HTTP), `scripts/mcp-stdio.ts` (stdio), `src/lib/mcp/gateway.ts` (SSE + WebSocket) |
| foodbridge-donation-mcp (Python) | `mcp-servers/foodbridge-donation-mcp/server.py` | Streamable HTTP :8811/mcp |
| foodbridge-inventory-mcp (Python) | `mcp-servers/foodbridge-inventory-mcp/server.py` | Streamable HTTP :8812/mcp |

- Auth is a personal API token (`fbk_…`, Profile → API tokens), checked by `authenticateApi()` / `resolveApiToken()`.
- TS tools must call the same services the UI uses, scoped to the caller. Python tools call `/api/v1` only.
- Test with `npm run mcp:test` and `npm run platform:test` (covers all four transports).
- Client configs: `.mcp.json` (Claude Code), `.cursor/mcp.json`, `.vscode/mcp.json`.
- Agents: `agents/` (AutoGen, OpenAI Agents SDK, Google ADK). In the app: LangGraph (`src/lib/ai/graph.ts`) and Hermes (`src/lib/ai/agents/hermes.ts`).
