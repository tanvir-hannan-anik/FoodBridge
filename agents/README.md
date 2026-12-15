# FoodBridge agents

These are three agent frameworks driving the same FoodBridge MCP servers. All business rules stay in the app: the agents can only do what the API token's owner may do.

| Framework | File | Pattern |
|---|---|---|
| AutoGen AgentChat | `autogen/team.py` | Round-robin team (inventory analyst + dispatcher), `McpWorkbench` with `StreamableHttpServerParams` |
| OpenAI Agents SDK | `openai-agents/triage.py` | Triage agent with handoffs; `MCPServerStreamableHttp` |
| Google ADK | `google-adk/foodbridge_agent/agent.py` | `root_agent` with three `McpToolset`s (`adk web agents/google-adk`) |
| LangGraph | `src/lib/ai/graph.ts` (in the app) | Assistant graph, MCP client, agentic RAG |
| Hermes | `src/lib/ai/agents/hermes.ts` (in the app) | Hermes `<tool_call>` loop for local Hermes models |

## Run

```bash
# 1. The app (http://localhost:3000) and a personal API token from Profile → API tokens
export FOODBRIDGE_API_TOKEN=fbk_...
# 2. The Python MCP servers
pip install -r mcp-servers/requirements.txt
python mcp-servers/foodbridge-donation-mcp/server.py   # :8811/mcp
python mcp-servers/foodbridge-inventory-mcp/server.py  # :8812/mcp
# 3. An agent
pip install -r agents/requirements.txt
export OPENAI_API_KEY=...        # or OPENAI_BASE_URL=http://localhost:11434/v1 for Ollama
python agents/autogen/team.py "Donate anything at high risk"
python agents/openai-agents/triage.py "What should I discount today?"
GOOGLE_API_KEY=... adk web agents/google-adk
```
