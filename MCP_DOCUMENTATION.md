# FoodBridge MCP

FoodBridge has three MCP servers, reachable over four transports, and is used by several MCP clients. Every server works for the person who owns the API token and uses the same domain services as the website. An agent can never skip a workflow rule.

| Server | Language | Tools | Code |
|---|---|---|---|
| `foodbridge` | TypeScript (`@modelcontextprotocol/sdk` 1.32) | `get_available_donations`, `get_donation_status`, `get_volunteer_assignments` (read-only) | `src/lib/mcp/server.ts` |
| `foodbridge-donation-mcp` | Python (`mcp` FastMCP / MCPServer) | `create_donation`, `get_donation_details`, `match_donation_with_ngo`, `assign_volunteer`, `update_delivery_status`, `list_my_donations` | `mcp-servers/foodbridge-donation-mcp/server.py` |
| `foodbridge-inventory-mcp` | Python | `list_near_expiry_items`, `forecast_waste_risk`, `recommend_discount_action`, `generate_inventory_alerts` | `mcp-servers/foodbridge-inventory-mcp/server.py` |

The Python servers call the REST API v1 (`docs/API.md`) with `FOODBRIDGE_API_TOKEN`. Status changes still go through `transitionInTx`, food-safety windows are still enforced, and ownership filters still apply.

## Transports

| Transport | Endpoint | Code | Start |
|---|---|---|---|
| Streamable HTTP (stateless, JSON) | `POST /api/mcp` | `src/app/api/mcp/route.ts`, `src/lib/mcp/http.ts` | part of the app |
| stdio | process | `scripts/mcp-stdio.ts` (proxy to `/api/mcp`, or direct DB) | `npm run mcp:stdio` |
| SSE (legacy, 2024-11-05) | `GET /sse`, `POST /messages?sessionId=` | `src/lib/mcp/gateway.ts` | `npm run mcp:gateway` (port 8765) |
| WebSocket (subprotocol `mcp`) | `ws://…/ws?token=fbk_…` | `src/lib/mcp/transports/websocket.ts` | same gateway |
| Streamable HTTP (Python) | `:8811/mcp`, `:8812/mcp` | `mcp-servers/foodbridge_common.py` (`MCP_TRANSPORT=stdio\|sse` also work) | `python server.py` |

## Authentication

- **API token:** a personal token (`Authorization: Bearer fbk_…`) from **Profile → API tokens**, with the `read` scope.
- **Session:** a same-origin browser session also works.
- **Re-checked on every use:** account status and session version are re-checked, and blocked accounts and revoked tokens fail immediately.
- **Rate limit:** 120 requests per minute per user.
- **WebSocket:** clients can't set headers, so they pass `?token=` instead.
- **n8n secret:** `INTEGRATION_SECRET` is never accepted for MCP.

## Clients

| Client | How |
|---|---|
| LangGraph (in-app assistant) | `src/lib/ai/graph.ts` → `mcp_lookup` node → `src/lib/mcp/client.ts` (in-memory transport) |
| Hermes agent (local Hermes models) | `src/lib/ai/agents/hermes.ts`: `<tool_call>` loop over the same tools |
| Claude Code | `.mcp.json` |
| Cursor | `.cursor/mcp.json` |
| VS Code (Copilot agent mode) | `.vscode/mcp.json` (token entered as a secret input) |
| AutoGen / OpenAI Agents SDK / Google ADK | `agents/` (see `agents/README.md`) |

The configs also register **Supabase MCP** (`@supabase/mcp-server-supabase --read-only`, for the chat-orders inbox) and **Filesystem MCP** (`@modelcontextprotocol/server-filesystem`, scoped to `docs/` and `data-platform/`).

## Privacy

Tools use explicit field projections. Contact details, private addresses, coordinates, photos, notes and credentials are never returned. A missing donation and an inaccessible one return the same error. Admin-only actions aren't exposed as read tools.

## Verification

```sh
npm run mcp:test        # tools, permissions, privacy, LangGraph as MCP client
npm run platform:test   # API tokens; MCP over Streamable HTTP (/api/mcp), SSE and WebSocket (gateway)
python -m py_compile mcp-servers/*/server.py
```

`platform:test` connects real SDK clients over all three TypeScript transports with personal API tokens, lists tools and calls them against a temporary PGlite database. The Python servers were checked for tool registration under `mcp` 2.x and end to end against a local server (see `aidlc-docs/construction/build-and-test.md`). These tests don't cover a deployed reverse proxy, OAuth discovery or live LLM calls.
