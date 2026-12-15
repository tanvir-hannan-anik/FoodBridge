# Units of work

| Unit | Scope | Main code |
|---|---|---|
| U1 | LLM gateway, providers, local LLMs, token optimisation | `src/lib/ai/llm/`, `src/lib/ai/optimize/` |
| U2 | Retrieval stack | `src/lib/ai/retrieval/` |
| U3 | API tokens, REST API v1, MCP transports | `src/lib/api-tokens/`, `src/lib/api/`, `src/app/api/v1/`, `src/lib/mcp/` |
| U4 | Python MCP servers and agents | `mcp-servers/`, `agents/` |
| U5 | Inventory, intake, IoT, webhooks | `src/lib/inventory/`, `src/lib/intake/`, `src/lib/iot/`, `src/lib/webhooks/` |
| U6 | Insights and visualisation | `src/lib/insights/`, `src/components/charts/`, `/admin/insights` |
| U7 | Data platform, deployment, AI-DLC docs | `data-platform/`, `deploy/`, `.devcontainer/`, `aidlc-docs/` |

Dependencies: U1 → U2 → (assistant). U3 → U4. U5 → U6 → U7.
