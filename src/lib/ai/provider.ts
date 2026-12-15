import "server-only";

/*
 * Entry point for LLM calls (kept for existing imports). The implementation lives in ./llm:
 *   llm/index.ts              provider order, fallback, structured output, usage telemetry
 *   llm/gemini.ts             Gemini + explicit context caching + embeddings
 *   llm/anthropic.ts          Claude + prompt caching (cache_control)
 *   llm/openai-compatible.ts  ChatGPT (OpenAI), Grok (xAI), OpenRouter (Llama, Qwen…)
 *   llm/local.ts              Ollama / llama.cpp / GPT4All with Llama, Qwen, DeepSeek, Gemma, GLM, Kimi, Hermes
 */

export { aiEnabled, askStructured, providerStatus, AiUnavailableError, type ChatTurn } from "./llm";
