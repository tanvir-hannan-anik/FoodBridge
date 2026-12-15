# AI-DLC state — Segment 24: AI & data platform

- **Phase:** Construction → Operations hand-off
- **Workflow depth:** Standard (brownfield: the existing app was analysed first)

## Inception
- [x] Workspace detection (brownfield: Next.js 16 app, Segments 01–23)
- [x] Reverse engineering: `CLAUDE.md`, `graphify-out/` knowledge graph
- [x] Requirements analysis: `inception/requirements.md`
- [x] Units of work: `inception/units-of-work.md`

## Construction
- [x] U1 LLM gateway + token optimisation
- [x] U2 Retrieval (pgvector, semantic and contextual chunking, graph RAG, agentic RAG)
- [x] U3 API tokens + REST API v1 + MCP transports
- [x] U4 Python MCP servers + agents
- [x] U5 Inventory intelligence + intake formats + IoT
- [x] U6 Insights (forecast, anomalies, rule engine, model registry) + charts
- [x] U7 Data platform (Python ML, storage, Airflow) + deployment configs
- [x] Build and test: `construction/build-and-test.md`

## Operations
- [ ] Hosted Postgres with the pgvector extension enabled
- [ ] Analytics stack (`deploy/analytics`) on a staging host
- [ ] Real labelled inventory outcomes before trusting trained metrics
