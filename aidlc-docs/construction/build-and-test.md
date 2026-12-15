# Build and test — Segment 24

```bash
npx tsc --noEmit
npx eslint src scripts
npm run i18n:check
npm run rag:test        # pgvector index, semantic/contextual chunks, graph RAG, agentic RAG, graphify savings
npm run mcp:test        # MCP server tools + LangGraph assistant as MCP client
npm run platform:test   # API tokens, REST lifecycle, 5 import formats, IoT anomaly, model registry, webhooks, MCP over HTTP/SSE/WebSocket
npm run build
python -m py_compile $(git ls-files '*.py')
```

Python services were checked with `py_compile`. The MCP servers were checked for tool registration under `mcp` 2.x, and the data-platform training scripts were run on `--synthetic` data with `--no-publish`. Services that need external infrastructure (Neo4j, MongoDB, Airflow, Superset, Metabase, Ollama, tunnels) are shipped as code and config. They were not run in CI.
