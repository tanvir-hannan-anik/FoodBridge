# FoodBridge feature map

This file maps every AI, data and integration capability to the code that implements it. It is generated from [`src/lib/docs/capabilities.ts`](../src/lib/docs/capabilities.ts) by `npm run docs:features`; the same data is shown live on `/docs` under “Capability map”.

**Modes:**
- **Always on**: runs in the app.
- **On with a key**: built in, switched on by an environment variable, with a fallback otherwise.
- **Runnable service**: a separate program in this repo.
- **Config in repo**: configuration shipped in this repo.
- **Process only**: how the team worked; it can't be shown in code.

## Token optimisation

| Capability | Mode | How | Code | Enable |
|---|---|---|---|---|
| Graphify (knowledge-graph context) | Always on | Retrieved chunks over the token budget are replaced by knowledge-graph triples in a <knowledge_graph> block; repo graph via the graphify skill (graphify-out/). | [`src/lib/ai/optimize/graphify.ts`](../src/lib/ai/optimize/graphify.ts)<br>[`src/lib/ai/retrieval/knowledge-graph.ts`](../src/lib/ai/retrieval/knowledge-graph.ts)<br>[`CLAUDE.md#knowledge-graph`](../CLAUDE.md) |  |
| Caveman prompt compression | Always on | Phrase shortening + stop-word dropping that keeps negations, numbers, quotes and Bangla; applied to the cached knowledge prefix. | [`src/lib/ai/optimize/caveman.ts`](../src/lib/ai/optimize/caveman.ts)<br>[`src/lib/ai/optimize/index.ts`](../src/lib/ai/optimize/index.ts) | PROMPT_COMPRESSION=off disables |
| Anthropic prompt caching | On with a key | cache_control: ephemeral on the stable knowledge prefix system block; cache_read_input_tokens counted. | [`src/lib/ai/llm/anthropic.ts`](../src/lib/ai/llm/anthropic.ts) | ANTHROPIC_API_KEY |
| Gemini context caching | On with a key | Explicit cachedContents (1 h TTL) for the knowledge prefix, cache name kept in KV; cachedContentTokenCount counted. | [`src/lib/ai/llm/gemini.ts`](../src/lib/ai/llm/gemini.ts) | GEMINI_API_KEY (GEMINI_CONTEXT_CACHE=off disables) |
| Savings telemetry | Always on | Tokens before/after per technique and cached tokens per provider, shown on /admin/insights. | [`src/lib/ai/optimize/tokens.ts`](../src/lib/ai/optimize/tokens.ts)<br>[`src/app/(app)/admin/insights/page.tsx`](../src/app/(app)/admin/insights/page.tsx) |  |

## LLMs (one gateway, fallback chain)

| Capability | Mode | How | Code | Enable |
|---|---|---|---|---|
| Gemini | On with a key | generateContent with JSON schema + embeddings + vision/audio for OCR and speech. | [`src/lib/ai/llm/gemini.ts`](../src/lib/ai/llm/gemini.ts) | GEMINI_API_KEY, GEMINI_MODEL |
| Claude | On with a key | Messages API with prompt caching. | [`src/lib/ai/llm/anthropic.ts`](../src/lib/ai/llm/anthropic.ts) | ANTHROPIC_API_KEY, AI_MODEL |
| ChatGPT (OpenAI) | On with a key | Chat Completions (json_schema) + embeddings + Whisper. | [`src/lib/ai/llm/openai-compatible.ts`](../src/lib/ai/llm/openai-compatible.ts)<br>[`src/lib/intake/speech.ts`](../src/lib/intake/speech.ts) | OPENAI_API_KEY, OPENAI_MODEL |
| Grok (xAI) | On with a key | OpenAI-compatible endpoint api.x.ai. | [`src/lib/ai/llm/openai-compatible.ts`](../src/lib/ai/llm/openai-compatible.ts) | XAI_API_KEY, GROK_MODEL |
| Llama (and any OpenRouter model) | On with a key | OpenRouter or a local runtime serving Llama 3.x. | [`src/lib/ai/llm/openai-compatible.ts`](../src/lib/ai/llm/openai-compatible.ts)<br>[`src/lib/ai/llm/local.ts`](../src/lib/ai/llm/local.ts) | OPENROUTER_API_KEY / LOCAL_LLM_MODEL=llama3.2 |
| Provider order + fallback | Always on | askStructured() tries providers in order and zod-validates every reply. | [`src/lib/ai/llm/index.ts`](../src/lib/ai/llm/index.ts)<br>[`src/lib/ai/provider.ts`](../src/lib/ai/provider.ts) | AI_PROVIDER_ORDER |

## RAG

| Capability | Mode | How | Code | Enable |
|---|---|---|---|---|
| Naive RAG (BM25 keyword) | Always on | Approved knowledge docs ranked by BM25. | [`src/lib/ai/rag.ts`](../src/lib/ai/rag.ts)<br>[`src/lib/ai/knowledge.ts`](../src/lib/ai/knowledge.ts) |  |
| Vector DB (pgvector) | Always on | knowledge_chunks vector(768) with an HNSW cosine index in Postgres/PGlite (pglite-pgvector); in-memory fallback. | [`src/lib/ai/retrieval/vector-store.ts`](../src/lib/ai/retrieval/vector-store.ts)<br>[`src/db/index.ts`](../src/db/index.ts) |  |
| Embeddings | Always on | Gemini or OpenAI embeddings, local Ollama, or a deterministic hashing embedder offline; query embeddings cached in KV. | [`src/lib/ai/retrieval/embeddings.ts`](../src/lib/ai/retrieval/embeddings.ts) | EMBEDDINGS_PROVIDER |
| Semantic chunking | Always on | Sentence embeddings; split where neighbour similarity drops below the 30th percentile (180–900 chars). | [`src/lib/ai/retrieval/chunking.ts`](../src/lib/ai/retrieval/chunking.ts) |  |
| Contextual RAG | Always on | Each chunk is prefixed with document context before embedding (template, or LLM with CONTEXTUAL_RAG=llm using the cached document). | [`src/lib/ai/retrieval/contextual.ts`](../src/lib/ai/retrieval/contextual.ts) |  |
| Knowledge graph | Always on | Domain ontology (roles, statuses, objects) + co-occurrence edges built from the knowledge base. | [`src/lib/ai/retrieval/knowledge-graph.ts`](../src/lib/ai/retrieval/knowledge-graph.ts) |  |
| Graph RAG | Always on | Query entities expanded over graph relations, chunks scored by IDF-weighted entity overlap. | [`src/lib/ai/retrieval/graph-rag.ts`](../src/lib/ai/retrieval/graph-rag.ts) |  |
| Hybrid fusion | Always on | Reciprocal rank fusion of vector, graph and keyword results with a role boost. | [`src/lib/ai/retrieval/index.ts`](../src/lib/ai/retrieval/index.ts) |  |
| Agentic RAG | Always on | LangGraph plan → retrieve → grade → rewrite loop (max 2 rounds), rule-based without an LLM. | [`src/lib/ai/retrieval/agentic-rag.ts`](../src/lib/ai/retrieval/agentic-rag.ts)<br>[`src/lib/ai/graph.ts`](../src/lib/ai/graph.ts) |  |
| Graph DB (Neo4j) export | Runnable service | Users, donations, NGOs and deliveries synced to Neo4j for graph analytics. | [`data-platform/foodbridge_data/storage/graph_neo4j.py`](../data-platform/foodbridge_data/storage/graph_neo4j.py) | NEO4J_URI |

## MCP

| Capability | Mode | How | Code | Enable |
|---|---|---|---|---|
| FoodBridge MCP server (TypeScript) | Always on | get_available_donations, get_donation_status, get_volunteer_assignments; role-scoped. | [`src/lib/mcp/server.ts`](../src/lib/mcp/server.ts)<br>[`src/app/api/mcp/route.ts`](../src/app/api/mcp/route.ts) |  |
| foodbridge-donation-mcp (Python) | Runnable service | FastMCP over Streamable HTTP: create_donation, get_donation_details, match_donation_with_ngo, assign_volunteer, update_delivery_status → REST API v1. | [`mcp-servers/foodbridge-donation-mcp/server.py`](../mcp-servers/foodbridge-donation-mcp/server.py)<br>[`src/lib/api/v1.ts`](../src/lib/api/v1.ts) |  |
| foodbridge-inventory-mcp (Python) | Runnable service | FastMCP: list_near_expiry_items, forecast_waste_risk, recommend_discount_action, generate_inventory_alerts. | [`mcp-servers/foodbridge-inventory-mcp/server.py`](../mcp-servers/foodbridge-inventory-mcp/server.py) |  |
| Streamable HTTP transport | Always on | POST /api/mcp (stateless, session or API token). | [`src/app/api/mcp/route.ts`](../src/app/api/mcp/route.ts)<br>[`src/lib/mcp/http.ts`](../src/lib/mcp/http.ts) |  |
| stdio transport | Runnable service | Local process for Claude Desktop / Cursor / VS Code; direct DB or proxy to /api/mcp. | [`scripts/mcp-stdio.ts`](../scripts/mcp-stdio.ts) | npm run mcp:stdio |
| SSE (legacy) transport | Runnable service | GET /sse + POST /messages on the MCP gateway. | [`src/lib/mcp/gateway.ts`](../src/lib/mcp/gateway.ts)<br>[`scripts/mcp-gateway.ts`](../scripts/mcp-gateway.ts) | npm run mcp:gateway |
| WebSocket transport | Runnable service | Custom Transport over ws (subprotocol mcp) on the gateway. | [`src/lib/mcp/transports/websocket.ts`](../src/lib/mcp/transports/websocket.ts)<br>[`src/lib/mcp/gateway.ts`](../src/lib/mcp/gateway.ts) |  |
| MCP client: LangGraph | Always on | The in-app assistant calls MCP tools as a client (and via the Hermes agent). | [`src/lib/mcp/client.ts`](../src/lib/mcp/client.ts)<br>[`src/lib/ai/mcp.ts`](../src/lib/ai/mcp.ts)<br>[`src/lib/ai/agents/hermes.ts`](../src/lib/ai/agents/hermes.ts) |  |
| MCP clients: VS Code / Cursor / Claude Code | Config in repo | Workspace MCP configs for all FoodBridge servers + Supabase MCP + Filesystem MCP. | [`.vscode/mcp.json`](../.vscode/mcp.json)<br>[`.cursor/mcp.json`](../.cursor/mcp.json)<br>[`.mcp.json`](../.mcp.json) |  |
| Supabase MCP / Filesystem MCP | Config in repo | Read-only Supabase MCP for the chat-orders inbox; Filesystem MCP scoped to docs and data. | [`.mcp.json`](../.mcp.json) | SUPABASE_ACCESS_TOKEN |

## Agentic frameworks

| Capability | Mode | How | Code | Enable |
|---|---|---|---|---|
| LangGraph | Always on | Assistant graph (classify → retrieve/MCP → answer), visitor graph, agentic RAG graph. | [`src/lib/ai/graph.ts`](../src/lib/ai/graph.ts)<br>[`src/lib/ai/guest.ts`](../src/lib/ai/guest.ts)<br>[`src/lib/ai/retrieval/agentic-rag.ts`](../src/lib/ai/retrieval/agentic-rag.ts) |  |
| Hermes (function calling) | On with a key | Hermes <tool_call> loop over MCP tools for local Hermes models. | [`src/lib/ai/agents/hermes.ts`](../src/lib/ai/agents/hermes.ts) | LOCAL_LLM_MODEL=hermes3 |
| AutoGen | Runnable service | AgentChat team (dispatcher + inventory analyst) using both Python MCP servers as tools. | [`agents/autogen/team.py`](../agents/autogen/team.py) |  |
| OpenAI Agents SDK | Runnable service | Triage agent with handoffs to donation and inventory agents over MCPServerStreamableHttp. | [`agents/openai-agents/triage.py`](../agents/openai-agents/triage.py) |  |
| Google ADK | Runnable service | root_agent with McpToolset (StreamableHTTPConnectionParams) — `adk web agents/google-adk`. | [`agents/google-adk/foodbridge_agent/agent.py`](../agents/google-adk/foodbridge_agent/agent.py) |  |

## Local LLMs

| Capability | Mode | How | Code | Enable |
|---|---|---|---|---|
| Runtimes: Ollama, llama.cpp, GPT4All | On with a key | OpenAI-compatible local endpoints; Ollama embeddings. | [`src/lib/ai/llm/local.ts`](../src/lib/ai/llm/local.ts) | LOCAL_LLM_RUNTIME, LOCAL_LLM_MODEL, LOCAL_LLM_URL |
| Models: Llama 3, Qwen 2.5, DeepSeek, Gemma 2, GLM, Kimi, Hermes | On with a key | Model registry with tags per runtime; evaluation script compares them on donation extraction. | [`src/lib/ai/llm/local.ts`](../src/lib/ai/llm/local.ts)<br>[`scripts/local-llm-eval.ts`](../scripts/local-llm-eval.ts) |  |

## Workflow automation

| Capability | Mode | How | Code | Enable |
|---|---|---|---|---|
| n8n | On with a key | WhatsApp/Messenger inbound (text or voice), Supabase chat orders, webhooks out. | [`src/app/api/integrations/inbound/route.ts`](../src/app/api/integrations/inbound/route.ts)<br>[`integrations/n8n/README.md`](../integrations/n8n/README.md) | INTEGRATION_SECRET |
| Zapier | Always on | REST hooks subscribe/unsubscribe, auth test and sample payloads; signed deliveries from the outbox. | [`src/app/api/integrations/zapier`](../src/app/api/integrations/zapier)<br>[`src/lib/webhooks/service.ts`](../src/lib/webhooks/service.ts) |  |
| Webhook outbox | Always on | donation.created, donation.status_changed, inventory.alert, sensor.alert written in the same transaction, delivered with HMAC signatures and retries. | [`src/lib/webhooks/service.ts`](../src/lib/webhooks/service.ts)<br>[`src/lib/donations/service.ts`](../src/lib/donations/service.ts)<br>[`src/lib/housekeeping.ts`](../src/lib/housekeeping.ts) | WEBHOOK_SIGNING_SECRET |
| Apache Airflow | Runnable service | Daily DAG: export → warehouse → lakehouse → graph → train models → publish → forecast. | [`data-platform/airflow/dags/foodbridge_data_pipeline.py`](../data-platform/airflow/dags/foodbridge_data_pipeline.py) |  |
| LangGraph | Always on | Agent workflows in the app (see Agentic frameworks). | [`src/lib/ai/graph.ts`](../src/lib/ai/graph.ts) |  |

## Data sources & acquisition

| Capability | Mode | How | Code | Enable |
|---|---|---|---|---|
| Internal database | Always on | Postgres (PGlite locally) via Drizzle. | [`src/db/schema.ts`](../src/db/schema.ts)<br>[`src/db/index.ts`](../src/db/index.ts) |  |
| External API pull | Always on | Open-Meteo weather feeds the waste-risk model (cached). | [`src/lib/insights/weather.ts`](../src/lib/insights/weather.ts) |  |
| Partner data (REST API v1 + Supabase) | Always on | Partners post donations/inventory with API tokens; chat orders mirrored from Supabase. | [`src/app/api/v1`](../src/app/api/v1)<br>[`src/lib/chat-orders/supabase.ts`](../src/lib/chat-orders/supabase.ts) |  |
| Bulk upload CSV / XLSX / JSON / XML / Markdown / HTML / PDF | Always on | One intake layer normalises every format into validated stock rows. | [`src/lib/intake/parsers.ts`](../src/lib/intake/parsers.ts)<br>[`src/lib/intake/index.ts`](../src/lib/intake/index.ts)<br>[`src/app/api/v1/inventory/import/route.ts`](../src/app/api/v1/inventory/import/route.ts) |  |
| Images (OCR) | On with a key | Tesseract OCR service, or Gemini vision. | [`src/lib/intake/ocr.ts`](../src/lib/intake/ocr.ts)<br>[`data-platform/foodbridge_data/services/ocr_stt_service.py`](../data-platform/foodbridge_data/services/ocr_stt_service.py) | OCR_SERVICE_URL or GEMINI_API_KEY |
| Audio (speech-to-text) | On with a key | faster-whisper service, OpenAI Whisper or Gemini audio; voice notes from chat apps. | [`src/lib/intake/speech.ts`](../src/lib/intake/speech.ts) | WHISPER_SERVER_URL / OPENAI_API_KEY / GEMINI_API_KEY |
| Video | Runnable service | ffmpeg extracts audio + key frames → Whisper + OCR. | [`data-platform/foodbridge_data/ingest/video.py`](../data-platform/foodbridge_data/ingest/video.py) |  |
| AI extraction | On with a key | LLM structured extraction from free text (zod-validated) with a rule-based fallback. | [`src/lib/intake/index.ts`](../src/lib/intake/index.ts) |  |
| Email inbound | On with a key | Inbound webhook (SendGrid/Mailgun/Postmark style) + IMAP poller. | [`src/app/api/integrations/email/route.ts`](../src/app/api/integrations/email/route.ts)<br>[`src/lib/integrations/email.ts`](../src/lib/integrations/email.ts)<br>[`data-platform/foodbridge_data/ingest/email_poller.py`](../data-platform/foodbridge_data/ingest/email_poller.py) | EMAIL_INBOUND_SECRET |
| IoT / streaming | Always on | Device-key ingestion, robust anomaly detection, SSE live stream, MQTT bridge + simulator. | [`src/app/api/iot/readings/route.ts`](../src/app/api/iot/readings/route.ts)<br>[`src/app/api/iot/stream/route.ts`](../src/app/api/iot/stream/route.ts)<br>[`src/lib/iot/service.ts`](../src/lib/iot/service.ts)<br>[`data-platform/foodbridge_data/iot/mqtt_bridge.py`](../data-platform/foodbridge_data/iot/mqtt_bridge.py) |  |
| MCP acquisition | Always on | Agents read and write through the MCP servers (above). | [`src/lib/mcp/server.ts`](../src/lib/mcp/server.ts) |  |

## Storage

| Capability | Mode | How | Code | Enable |
|---|---|---|---|---|
| Relational (Postgres / PGlite) | Always on | System of record. | [`src/db/index.ts`](../src/db/index.ts) |  |
| Vector (pgvector) | Always on | knowledge_chunks. | [`src/lib/ai/retrieval/vector-store.ts`](../src/lib/ai/retrieval/vector-store.ts) |  |
| Cache / KV (Redis) | On with a key | Upstash/Vercel KV REST for rate limits, embeddings, weather, Gemini cache names; in-memory fallback. | [`src/lib/cache/kv.ts`](../src/lib/cache/kv.ts) | KV_REST_API_URL / UPSTASH_REDIS_REST_URL |
| Warehouse (DuckDB) | Runnable service | Star schema loaded from PII-free analytics views. | [`data-platform/foodbridge_data/storage/warehouse_duckdb.py`](../data-platform/foodbridge_data/storage/warehouse_duckdb.py) |  |
| Lakehouse (Delta Lake) | Runnable service | Partitioned Delta tables (bronze/silver). | [`data-platform/foodbridge_data/storage/lakehouse_delta.py`](../data-platform/foodbridge_data/storage/lakehouse_delta.py) |  |
| NoSQL (MongoDB) | Runnable service | Raw intake documents and sensor archive. | [`data-platform/foodbridge_data/storage/nosql_mongo.py`](../data-platform/foodbridge_data/storage/nosql_mongo.py) |  |
| Graph DB (Neo4j) | Runnable service | Donor → donation → NGO → volunteer graph. | [`data-platform/foodbridge_data/storage/graph_neo4j.py`](../data-platform/foodbridge_data/storage/graph_neo4j.py) |  |

## Visualisation & insights

| Capability | Mode | How | Code | Enable |
|---|---|---|---|---|
| Recharts | Always on | Donation forecast with 95% band and anomaly points. | [`src/components/charts/forecast-chart.tsx`](../src/components/charts/forecast-chart.tsx) |  |
| Chart.js | Always on | Monthly meals and category share on admin/NGO reports. | [`src/components/charts/report-charts.tsx`](../src/components/charts/report-charts.tsx) |  |
| Metabase / Superset | Config in repo | Docker Compose + read-only analytics views (analytics_donations_daily, analytics_sensor_hourly). | [`deploy/analytics/docker-compose.yml`](../deploy/analytics/docker-compose.yml)<br>[`src/db/index.ts`](../src/db/index.ts) |  |
| scikit-learn | Runnable service | Logistic regression waste-risk model + IsolationForest sensor bands, published to the model registry. | [`data-platform/foodbridge_data/ml/train_waste_risk.py`](../data-platform/foodbridge_data/ml/train_waste_risk.py)<br>[`data-platform/foodbridge_data/ml/sensor_anomaly.py`](../data-platform/foodbridge_data/ml/sensor_anomaly.py) |  |
| PyTorch | Runnable service | MLP waste-risk model exported as JSON weights; served in TypeScript. | [`data-platform/foodbridge_data/ml/train_waste_mlp.py`](../data-platform/foodbridge_data/ml/train_waste_mlp.py)<br>[`src/lib/insights/waste-risk.ts`](../src/lib/insights/waste-risk.ts) |  |
| Forecasting (Prophet / statsmodels / Holt-Winters) | Always on | In-app Holt-Winters; Prophet or statsmodels forecasts published from Python. | [`src/lib/insights/forecast.ts`](../src/lib/insights/forecast.ts)<br>[`data-platform/foodbridge_data/ml/forecast_donations.py`](../data-platform/foodbridge_data/ml/forecast_donations.py) |  |
| Anomaly detection | Always on | Robust z-score (median/MAD) on sensors and daily volumes. | [`src/lib/insights/anomaly.ts`](../src/lib/insights/anomaly.ts) |  |
| Rule engine | Always on | Ordered, documented rules R1–R6 turn risk into an action. | [`src/lib/insights/rules.ts`](../src/lib/insights/rules.ts) |  |
| Model registry | Always on | ml_models table; admin publishes via /api/v1/ml/models; inference picks the latest. | [`src/lib/insights/models.ts`](../src/lib/insights/models.ts)<br>[`src/app/api/v1/ml/models/route.ts`](../src/app/api/v1/ml/models/route.ts) |  |

## AI-assisted development lifecycle

| Capability | Mode | How | Code | Enable |
|---|---|---|---|---|
| AWS AI-DLC workflow | Config in repo | Inception → construction artefacts, state and audit log for Segment 24. | [`aidlc-docs/`](../aidlc-docs/) |  |
| Cursor Rules + PRD | Config in repo | Project rules and the product requirements document. | [`.cursor/rules/`](../.cursor/rules/)<br>[`FoodBridge_PRD.md`](../FoodBridge_PRD.md) |  |
| Claude Skills + AGENTS.md + CLAUDE.md | Config in repo | Repo skills for the workflow, data platform and MCP; agent guides. | [`.claude/skills/`](../.claude/skills/)<br>[`AGENTS.md`](../AGENTS.md)<br>[`CLAUDE.md`](../CLAUDE.md) |  |
| Live /docs module | Always on | Admin-edited docs with live metrics, a generated route manifest and this capability map. | [`src/app/docs/page.tsx`](../src/app/docs/page.tsx)<br>[`src/lib/docs/capabilities.ts`](../src/lib/docs/capabilities.ts) |  |
| Frontend AI builders (Lovable, Cursor, Claude Artifacts, Gemini Canvas, ChatGPT Canvas) | Process only | Used during design; their output was rewritten into this codebase, so it can't be told apart in the code. | [`food-bridge/ (design prototype)`](../food-bridge/) |  |

## Tunnelling (local webhooks and demos)

| Capability | Mode | How | Code | Enable |
|---|---|---|---|---|
| ngrok, cloudflared, localtunnel, Pinggy, Serveo, PageKite, Expose, frp | Config in repo | One launcher prints the command for each tool and runs the chosen one; frp client config included. | [`scripts/tunnel.mjs`](../scripts/tunnel.mjs)<br>[`deploy/tunnels/frpc.toml`](../deploy/tunnels/frpc.toml) | npm run tunnel -- <tool> |
| GitHub Codespaces port forwarding | Config in repo | Dev container forwards the app, MCP gateway and Python MCP ports. | [`.devcontainer/devcontainer.json`](../.devcontainer/devcontainer.json) |  |
