/*
 * Capability map: every AI, data and integration capability FoodBridge implements, with where it
 * lives in the code and how it is switched on. Single source for the "Capability map" section of
 * /docs and for docs/FEATURE_MAP.md (`npm run docs:features`). Client-safe (no imports).
 *
 * mode:
 *   core      always on in the running app
 *   env       built in, switched on by an environment variable / key (falls back gracefully)
 *   service   separate runnable program in this repo (Python MCP servers, agents, data platform, scripts)
 *   config    configuration shipped in the repo (MCP client configs, Docker Compose, tunnels, AI-DLC rules)
 *   process   how the team worked; not provable from code (stated honestly)
 */

export type CapabilityMode = "core" | "env" | "service" | "config" | "process";
export type Capability = { name: string; mode: CapabilityMode; how: string; code: string[]; enable?: string };
export type CapabilityGroup = { id: string; title: string; items: Capability[] };

export const CAPABILITY_MODE_LABEL: Record<CapabilityMode, string> = {
  core: "Always on",
  env: "On with a key",
  service: "Runnable service",
  config: "Config in repo",
  process: "Process only",
};

export const CAPABILITIES: CapabilityGroup[] = [
  {
    id: "token-optimisation",
    title: "Token optimisation",
    items: [
      { name: "Graphify (knowledge-graph context)", mode: "core", how: "Retrieved chunks over the token budget are replaced by knowledge-graph triples in a <knowledge_graph> block; repo graph via the graphify skill (graphify-out/).", code: ["src/lib/ai/optimize/graphify.ts", "src/lib/ai/retrieval/knowledge-graph.ts", "CLAUDE.md#knowledge-graph"] },
      { name: "Caveman prompt compression", mode: "core", how: "Phrase shortening + stop-word dropping that keeps negations, numbers, quotes and Bangla; applied to the cached knowledge prefix.", code: ["src/lib/ai/optimize/caveman.ts", "src/lib/ai/optimize/index.ts"], enable: "PROMPT_COMPRESSION=off disables" },
      { name: "Anthropic prompt caching", mode: "env", how: "cache_control: ephemeral on the stable knowledge prefix system block; cache_read_input_tokens counted.", code: ["src/lib/ai/llm/anthropic.ts"], enable: "ANTHROPIC_API_KEY" },
      { name: "Gemini context caching", mode: "env", how: "Explicit cachedContents (1 h TTL) for the knowledge prefix, cache name kept in KV; cachedContentTokenCount counted.", code: ["src/lib/ai/llm/gemini.ts"], enable: "GEMINI_API_KEY (GEMINI_CONTEXT_CACHE=off disables)" },
      { name: "Savings telemetry", mode: "core", how: "Tokens before/after per technique and cached tokens per provider, shown on /admin/insights.", code: ["src/lib/ai/optimize/tokens.ts", "src/app/(app)/admin/insights/page.tsx"] },
    ],
  },
  {
    id: "llms",
    title: "LLMs (one gateway, fallback chain)",
    items: [
      { name: "Gemini", mode: "env", how: "generateContent with JSON schema + embeddings + vision/audio for OCR and speech.", code: ["src/lib/ai/llm/gemini.ts"], enable: "GEMINI_API_KEY, GEMINI_MODEL" },
      { name: "Claude", mode: "env", how: "Messages API with prompt caching.", code: ["src/lib/ai/llm/anthropic.ts"], enable: "ANTHROPIC_API_KEY, AI_MODEL" },
      { name: "ChatGPT (OpenAI)", mode: "env", how: "Chat Completions (json_schema) + embeddings + Whisper.", code: ["src/lib/ai/llm/openai-compatible.ts", "src/lib/intake/speech.ts"], enable: "OPENAI_API_KEY, OPENAI_MODEL" },
      { name: "Grok (xAI)", mode: "env", how: "OpenAI-compatible endpoint api.x.ai.", code: ["src/lib/ai/llm/openai-compatible.ts"], enable: "XAI_API_KEY, GROK_MODEL" },
      { name: "Llama (and any OpenRouter model)", mode: "env", how: "OpenRouter or a local runtime serving Llama 3.x.", code: ["src/lib/ai/llm/openai-compatible.ts", "src/lib/ai/llm/local.ts"], enable: "OPENROUTER_API_KEY / LOCAL_LLM_MODEL=llama3.2" },
      { name: "Provider order + fallback", mode: "core", how: "askStructured() tries providers in order and zod-validates every reply.", code: ["src/lib/ai/llm/index.ts", "src/lib/ai/provider.ts"], enable: "AI_PROVIDER_ORDER" },
    ],
  },
  {
    id: "rag",
    title: "RAG",
    items: [
      { name: "Naive RAG (BM25 keyword)", mode: "core", how: "Approved knowledge docs ranked by BM25.", code: ["src/lib/ai/rag.ts", "src/lib/ai/knowledge.ts"] },
      { name: "Vector DB (pgvector)", mode: "core", how: "knowledge_chunks vector(768) with an HNSW cosine index in Postgres/PGlite (pglite-pgvector); in-memory fallback.", code: ["src/lib/ai/retrieval/vector-store.ts", "src/db/index.ts"] },
      { name: "Embeddings", mode: "core", how: "Gemini or OpenAI embeddings, local Ollama, or a deterministic hashing embedder offline; query embeddings cached in KV.", code: ["src/lib/ai/retrieval/embeddings.ts"], enable: "EMBEDDINGS_PROVIDER" },
      { name: "Semantic chunking", mode: "core", how: "Sentence embeddings; split where neighbour similarity drops below the 30th percentile (180–900 chars).", code: ["src/lib/ai/retrieval/chunking.ts"] },
      { name: "Contextual RAG", mode: "core", how: "Each chunk is prefixed with document context before embedding (template, or LLM with CONTEXTUAL_RAG=llm using the cached document).", code: ["src/lib/ai/retrieval/contextual.ts"] },
      { name: "Knowledge graph", mode: "core", how: "Domain ontology (roles, statuses, objects) + co-occurrence edges built from the knowledge base.", code: ["src/lib/ai/retrieval/knowledge-graph.ts"] },
      { name: "Graph RAG", mode: "core", how: "Query entities expanded over graph relations, chunks scored by IDF-weighted entity overlap.", code: ["src/lib/ai/retrieval/graph-rag.ts"] },
      { name: "Hybrid fusion", mode: "core", how: "Reciprocal rank fusion of vector, graph and keyword results with a role boost.", code: ["src/lib/ai/retrieval/index.ts"] },
      { name: "Agentic RAG", mode: "core", how: "LangGraph plan → retrieve → grade → rewrite loop (max 2 rounds), rule-based without an LLM.", code: ["src/lib/ai/retrieval/agentic-rag.ts", "src/lib/ai/graph.ts"] },
      { name: "Graph DB (Neo4j) export", mode: "service", how: "Users, donations, NGOs and deliveries synced to Neo4j for graph analytics.", code: ["data-platform/foodbridge_data/storage/graph_neo4j.py"], enable: "NEO4J_URI" },
    ],
  },
  {
    id: "mcp",
    title: "MCP",
    items: [
      { name: "FoodBridge MCP server (TypeScript)", mode: "core", how: "get_available_donations, get_donation_status, get_volunteer_assignments; role-scoped.", code: ["src/lib/mcp/server.ts", "src/app/api/mcp/route.ts"] },
      { name: "foodbridge-donation-mcp (Python)", mode: "service", how: "FastMCP over Streamable HTTP: create_donation, get_donation_details, match_donation_with_ngo, assign_volunteer, update_delivery_status → REST API v1.", code: ["mcp-servers/foodbridge-donation-mcp/server.py", "src/lib/api/v1.ts"] },
      { name: "foodbridge-inventory-mcp (Python)", mode: "service", how: "FastMCP: list_near_expiry_items, forecast_waste_risk, recommend_discount_action, generate_inventory_alerts.", code: ["mcp-servers/foodbridge-inventory-mcp/server.py"] },
      { name: "Streamable HTTP transport", mode: "core", how: "POST /api/mcp (stateless, session or API token).", code: ["src/app/api/mcp/route.ts", "src/lib/mcp/http.ts"] },
      { name: "stdio transport", mode: "service", how: "Local process for Claude Desktop / Cursor / VS Code; direct DB or proxy to /api/mcp.", code: ["scripts/mcp-stdio.ts"], enable: "npm run mcp:stdio" },
      { name: "SSE (legacy) transport", mode: "service", how: "GET /sse + POST /messages on the MCP gateway.", code: ["src/lib/mcp/gateway.ts", "scripts/mcp-gateway.ts"], enable: "npm run mcp:gateway" },
      { name: "WebSocket transport", mode: "service", how: "Custom Transport over ws (subprotocol mcp) on the gateway.", code: ["src/lib/mcp/transports/websocket.ts", "src/lib/mcp/gateway.ts"] },
      { name: "MCP client: LangGraph", mode: "core", how: "The in-app assistant calls MCP tools as a client (and via the Hermes agent).", code: ["src/lib/mcp/client.ts", "src/lib/ai/mcp.ts", "src/lib/ai/agents/hermes.ts"] },
      { name: "MCP clients: VS Code / Cursor / Claude Code", mode: "config", how: "Workspace MCP configs for all FoodBridge servers + Supabase MCP + Filesystem MCP.", code: [".vscode/mcp.json", ".cursor/mcp.json", ".mcp.json"] },
      { name: "Supabase MCP / Filesystem MCP", mode: "config", how: "Read-only Supabase MCP for the chat-orders inbox; Filesystem MCP scoped to docs and data.", code: [".mcp.json"], enable: "SUPABASE_ACCESS_TOKEN" },
    ],
  },
  {
    id: "agents",
    title: "Agentic frameworks",
    items: [
      { name: "LangGraph", mode: "core", how: "Assistant graph (classify → retrieve/MCP → answer), visitor graph, agentic RAG graph.", code: ["src/lib/ai/graph.ts", "src/lib/ai/guest.ts", "src/lib/ai/retrieval/agentic-rag.ts"] },
      { name: "Hermes (function calling)", mode: "env", how: "Hermes <tool_call> loop over MCP tools for local Hermes models.", code: ["src/lib/ai/agents/hermes.ts"], enable: "LOCAL_LLM_MODEL=hermes3" },
      { name: "AutoGen", mode: "service", how: "AgentChat team (dispatcher + inventory analyst) using both Python MCP servers as tools.", code: ["agents/autogen/team.py"] },
      { name: "OpenAI Agents SDK", mode: "service", how: "Triage agent with handoffs to donation and inventory agents over MCPServerStreamableHttp.", code: ["agents/openai-agents/triage.py"] },
      { name: "Google ADK", mode: "service", how: "root_agent with McpToolset (StreamableHTTPConnectionParams) — `adk web agents/google-adk`.", code: ["agents/google-adk/foodbridge_agent/agent.py"] },
    ],
  },
  {
    id: "local-llms",
    title: "Local LLMs",
    items: [
      { name: "Runtimes: Ollama, llama.cpp, GPT4All", mode: "env", how: "OpenAI-compatible local endpoints; Ollama embeddings.", code: ["src/lib/ai/llm/local.ts"], enable: "LOCAL_LLM_RUNTIME, LOCAL_LLM_MODEL, LOCAL_LLM_URL" },
      { name: "Models: Llama 3, Qwen 2.5, DeepSeek, Gemma 2, GLM, Kimi, Hermes", mode: "env", how: "Model registry with tags per runtime; evaluation script compares them on donation extraction.", code: ["src/lib/ai/llm/local.ts", "scripts/local-llm-eval.ts"] },
    ],
  },
  {
    id: "automation",
    title: "Workflow automation",
    items: [
      { name: "n8n", mode: "env", how: "WhatsApp/Messenger inbound (text or voice), Supabase chat orders, webhooks out.", code: ["src/app/api/integrations/inbound/route.ts", "integrations/n8n/README.md"], enable: "INTEGRATION_SECRET" },
      { name: "Zapier", mode: "core", how: "REST hooks subscribe/unsubscribe, auth test and sample payloads; signed deliveries from the outbox.", code: ["src/app/api/integrations/zapier", "src/lib/webhooks/service.ts"] },
      { name: "Webhook outbox", mode: "core", how: "donation.created, donation.status_changed, inventory.alert, sensor.alert written in the same transaction, delivered with HMAC signatures and retries.", code: ["src/lib/webhooks/service.ts", "src/lib/donations/service.ts", "src/lib/housekeeping.ts"], enable: "WEBHOOK_SIGNING_SECRET" },
      { name: "Apache Airflow", mode: "service", how: "Daily DAG: export → warehouse → lakehouse → graph → train models → publish → forecast.", code: ["data-platform/airflow/dags/foodbridge_data_pipeline.py"] },
      { name: "LangGraph", mode: "core", how: "Agent workflows in the app (see Agentic frameworks).", code: ["src/lib/ai/graph.ts"] },
    ],
  },
  {
    id: "data-sources",
    title: "Data sources & acquisition",
    items: [
      { name: "Internal database", mode: "core", how: "Postgres (PGlite locally) via Drizzle.", code: ["src/db/schema.ts", "src/db/index.ts"] },
      { name: "External API pull", mode: "core", how: "Open-Meteo weather feeds the waste-risk model (cached).", code: ["src/lib/insights/weather.ts"] },
      { name: "Partner data (REST API v1 + Supabase)", mode: "core", how: "Partners post donations/inventory with API tokens; chat orders mirrored from Supabase.", code: ["src/app/api/v1", "src/lib/chat-orders/supabase.ts"] },
      { name: "Bulk upload CSV / XLSX / JSON / XML / Markdown / HTML / PDF", mode: "core", how: "One intake layer normalises every format into validated stock rows.", code: ["src/lib/intake/parsers.ts", "src/lib/intake/index.ts", "src/app/api/v1/inventory/import/route.ts"] },
      { name: "Images (OCR)", mode: "env", how: "Tesseract OCR service, or Gemini vision.", code: ["src/lib/intake/ocr.ts", "data-platform/foodbridge_data/services/ocr_stt_service.py"], enable: "OCR_SERVICE_URL or GEMINI_API_KEY" },
      { name: "Audio (speech-to-text)", mode: "env", how: "faster-whisper service, OpenAI Whisper or Gemini audio; voice notes from chat apps.", code: ["src/lib/intake/speech.ts"], enable: "WHISPER_SERVER_URL / OPENAI_API_KEY / GEMINI_API_KEY" },
      { name: "Video", mode: "service", how: "ffmpeg extracts audio + key frames → Whisper + OCR.", code: ["data-platform/foodbridge_data/ingest/video.py"] },
      { name: "AI extraction", mode: "env", how: "LLM structured extraction from free text (zod-validated) with a rule-based fallback.", code: ["src/lib/intake/index.ts"] },
      { name: "Email inbound", mode: "env", how: "Inbound webhook (SendGrid/Mailgun/Postmark style) + IMAP poller.", code: ["src/app/api/integrations/email/route.ts", "src/lib/integrations/email.ts", "data-platform/foodbridge_data/ingest/email_poller.py"], enable: "EMAIL_INBOUND_SECRET" },
      { name: "IoT / streaming", mode: "core", how: "Device-key ingestion, robust anomaly detection, SSE live stream, MQTT bridge + simulator.", code: ["src/app/api/iot/readings/route.ts", "src/app/api/iot/stream/route.ts", "src/lib/iot/service.ts", "data-platform/foodbridge_data/iot/mqtt_bridge.py"] },
      { name: "MCP acquisition", mode: "core", how: "Agents read and write through the MCP servers (above).", code: ["src/lib/mcp/server.ts"] },
    ],
  },
  {
    id: "storage",
    title: "Storage",
    items: [
      { name: "Relational (Postgres / PGlite)", mode: "core", how: "System of record.", code: ["src/db/index.ts"] },
      { name: "Vector (pgvector)", mode: "core", how: "knowledge_chunks.", code: ["src/lib/ai/retrieval/vector-store.ts"] },
      { name: "Cache / KV (Redis)", mode: "env", how: "Upstash/Vercel KV REST for rate limits, embeddings, weather, Gemini cache names; in-memory fallback.", code: ["src/lib/cache/kv.ts"], enable: "KV_REST_API_URL / UPSTASH_REDIS_REST_URL" },
      { name: "Warehouse (DuckDB)", mode: "service", how: "Star schema loaded from PII-free analytics views.", code: ["data-platform/foodbridge_data/storage/warehouse_duckdb.py"] },
      { name: "Lakehouse (Delta Lake)", mode: "service", how: "Partitioned Delta tables (bronze/silver).", code: ["data-platform/foodbridge_data/storage/lakehouse_delta.py"] },
      { name: "NoSQL (MongoDB)", mode: "service", how: "Raw intake documents and sensor archive.", code: ["data-platform/foodbridge_data/storage/nosql_mongo.py"] },
      { name: "Graph DB (Neo4j)", mode: "service", how: "Donor → donation → NGO → volunteer graph.", code: ["data-platform/foodbridge_data/storage/graph_neo4j.py"] },
    ],
  },
  {
    id: "insights",
    title: "Visualisation & insights",
    items: [
      { name: "Recharts", mode: "core", how: "Donation forecast with 95% band and anomaly points.", code: ["src/components/charts/forecast-chart.tsx"] },
      { name: "Chart.js", mode: "core", how: "Monthly meals and category share on admin/NGO reports.", code: ["src/components/charts/report-charts.tsx"] },
      { name: "Metabase / Superset", mode: "config", how: "Docker Compose + read-only analytics views (analytics_donations_daily, analytics_sensor_hourly).", code: ["deploy/analytics/docker-compose.yml", "src/db/index.ts"] },
      { name: "scikit-learn", mode: "service", how: "Logistic regression waste-risk model + IsolationForest sensor bands, published to the model registry.", code: ["data-platform/foodbridge_data/ml/train_waste_risk.py", "data-platform/foodbridge_data/ml/sensor_anomaly.py"] },
      { name: "PyTorch", mode: "service", how: "MLP waste-risk model exported as JSON weights; served in TypeScript.", code: ["data-platform/foodbridge_data/ml/train_waste_mlp.py", "src/lib/insights/waste-risk.ts"] },
      { name: "Forecasting (Prophet / statsmodels / Holt-Winters)", mode: "core", how: "In-app Holt-Winters; Prophet or statsmodels forecasts published from Python.", code: ["src/lib/insights/forecast.ts", "data-platform/foodbridge_data/ml/forecast_donations.py"] },
      { name: "Anomaly detection", mode: "core", how: "Robust z-score (median/MAD) on sensors and daily volumes.", code: ["src/lib/insights/anomaly.ts"] },
      { name: "Rule engine", mode: "core", how: "Ordered, documented rules R1–R6 turn risk into an action.", code: ["src/lib/insights/rules.ts"] },
      { name: "Model registry", mode: "core", how: "ml_models table; admin publishes via /api/v1/ml/models; inference picks the latest.", code: ["src/lib/insights/models.ts", "src/app/api/v1/ml/models/route.ts"] },
    ],
  },
  {
    id: "aidlc",
    title: "AI-assisted development lifecycle",
    items: [
      { name: "AWS AI-DLC workflow", mode: "config", how: "Inception → construction artefacts, state and audit log for Segment 24.", code: ["aidlc-docs/"] },
      { name: "Cursor Rules + PRD", mode: "config", how: "Project rules and the product requirements document.", code: [".cursor/rules/", "FoodBridge_PRD.md"] },
      { name: "Claude Skills + AGENTS.md + CLAUDE.md", mode: "config", how: "Repo skills for the workflow, data platform and MCP; agent guides.", code: [".claude/skills/", "AGENTS.md", "CLAUDE.md"] },
      { name: "Live /docs module", mode: "core", how: "Admin-edited docs with live metrics, a generated route manifest and this capability map.", code: ["src/app/docs/page.tsx", "src/lib/docs/capabilities.ts"] },
      { name: "Frontend AI builders (Lovable, Cursor, Claude Artifacts, Gemini Canvas, ChatGPT Canvas)", mode: "process", how: "Used during design; their output was rewritten into this codebase, so it can't be told apart in the code.", code: ["food-bridge/ (design prototype)"] },
    ],
  },
  {
    id: "tunnels",
    title: "Tunnelling (local webhooks and demos)",
    items: [
      { name: "ngrok, cloudflared, localtunnel, Pinggy, Serveo, PageKite, Expose, frp", mode: "config", how: "One launcher prints the command for each tool and runs the chosen one; frp client config included.", code: ["scripts/tunnel.mjs", "deploy/tunnels/frpc.toml"], enable: "npm run tunnel -- <tool>" },
      { name: "GitHub Codespaces port forwarding", mode: "config", how: "Dev container forwards the app, MCP gateway and Python MCP ports.", code: [".devcontainer/devcontainer.json"] },
    ],
  },
];
