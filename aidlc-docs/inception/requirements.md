# Requirements — Segment 24: AI & data platform

Source: “Food Bridge feature.pdf” (competition feature form). Each requirement maps to code in `docs/FEATURE_MAP.md`, which is generated from `src/lib/docs/capabilities.ts`.

## Functional
1. **LLMs:** Gemini, Claude, ChatGPT, Grok and Llama behind one gateway with fallback, plus local runtimes (Ollama, llama.cpp, GPT4All) and models (Llama 3, Qwen 2.5, DeepSeek, Gemma 2, GLM, Kimi, Hermes).
2. **Token optimisation:** Graphify context, Caveman compression, Anthropic prompt caching, Gemini context caching, measured savings.
3. **RAG:** naive (BM25), pgvector vector DB, semantic chunking, contextual RAG, knowledge graph, graph RAG and agentic RAG.
4. **MCP:**
   - the existing TypeScript server;
   - two new Python servers: donation (5 tools) and inventory (4 tools);
   - transports: Streamable HTTP, stdio, SSE and WebSocket;
   - clients: LangGraph, VS Code, Cursor and Claude Code;
   - Supabase and Filesystem MCP configs.
5. **Agents:** LangGraph, Hermes, AutoGen, OpenAI Agents SDK, Google ADK.
6. **Automation:** n8n, Zapier REST hooks, signed webhook outbox, Apache Airflow DAG.
7. **Data lifecycle:**
   - sources: internal DB, external API (weather), uploads, IoT, partner API, Supabase;
   - formats: CSV, XLSX, JSON, XML, Markdown, HTML, PDF, images (OCR), audio (STT), video;
   - storage: relational, vector, KV, warehouse, lakehouse, graph, NoSQL;
   - charts: Recharts and Chart.js, plus Metabase/Superset;
   - insights: scikit-learn, PyTorch, forecasting, anomaly detection, rule engine.
8. **Tunnelling:** a launcher for ngrok, cloudflared, localtunnel, Pinggy, Serveo, PageKite, Expose, frp and Codespaces.

## Non-functional
- No new path can change a donation's status outside `transitionInTx` (the REST API and MCP use the same services).
- Tokens are hashed at rest, scoped, revocable, rate-limited (120/min) and logged in `activity_log`.
- Exports and analytics are PII-free.
- Every optional integration degrades gracefully without its key.
- English and Bangla UI.
