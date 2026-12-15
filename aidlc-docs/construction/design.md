# Construction design notes

- **Inference in TypeScript, training in Python.** Models are exchanged as JSON payloads (`logistic`, `mlp`, `forecast`, `bands`) through the `ml_models` registry. The app never imports Python, and the newest published version wins.
- **One business layer.** The web UI, REST API v1, the TypeScript MCP server, the Python MCP servers (through REST), chat apps and email all call the same domain services. So food-safety windows, ownership and the state machine apply everywhere.
- **Transactional outbox for integrations.** `integration_events` rows are written in the same transaction as the change and flushed by housekeeping with HMAC signatures and retries. Zapier and n8n can never see a change that was rolled back.
- **Graceful degradation.**
  - Embeddings: Gemini → OpenAI → Ollama → hashing.
  - Vector store: pgvector → memory.
  - KV: Redis REST → memory.
  - OCR: service → Gemini.
  - Speech-to-text: local Whisper → OpenAI → Gemini.
  - Forecast: published Prophet/statsmodels → in-app Holt-Winters.
  - Waste risk: MLP → logistic → documented baseline.
