import "server-only";

import { postJson } from "./json";
import { openAiCompatible } from "./openai-compatible";

/*
 * Local / on-device LLMs, for privacy, offline use and zero API cost.
 * All three runtimes expose an OpenAI-compatible server, so one adapter covers them:
 *
 *   LOCAL_LLM_RUNTIME = ollama | llamacpp | gpt4all     (default ollama)
 *   LOCAL_LLM_URL     = override the base URL            (defaults below)
 *   LOCAL_LLM_MODEL   = a key of LOCAL_MODELS or any model tag the runtime serves
 *
 *   ollama   →  `ollama serve`                                   http://localhost:11434/v1
 *   llamacpp →  `llama-server -m model.gguf --port 8080`          http://localhost:8080/v1
 *   gpt4all  →  GPT4All desktop → Settings → Enable Local API     http://localhost:4891/v1
 *
 * `scripts/local-llm-eval.ts` runs the same donation-extraction prompts against each model in
 * LOCAL_MODELS so the team can compare accuracy and latency before choosing one.
 */

export const LOCAL_RUNTIMES = {
  ollama: { label: "Ollama", baseUrl: "http://localhost:11434/v1" },
  llamacpp: { label: "llama.cpp server", baseUrl: "http://localhost:8080/v1" },
  gpt4all: { label: "GPT4All", baseUrl: "http://localhost:4891/v1" },
} as const;
export type LocalRuntime = keyof typeof LOCAL_RUNTIMES;

/**
 * Open-weight models we evaluate locally. `ollama` is the `ollama pull` tag; `gguf` is the
 * Hugging Face GGUF repo for llama.cpp / GPT4All. `hermes` marks Hermes-style function calling.
 */
export const LOCAL_MODELS = {
  "llama3.2": { family: "Llama 3.2 (Meta)", ollama: "llama3.2:3b", gguf: "bartowski/Llama-3.2-3B-Instruct-GGUF" },
  "llama3.1": { family: "Llama 3.1 (Meta)", ollama: "llama3.1:8b", gguf: "bartowski/Meta-Llama-3.1-8B-Instruct-GGUF" },
  "qwen2.5": { family: "Qwen 2.5 (Alibaba)", ollama: "qwen2.5:7b", gguf: "Qwen/Qwen2.5-7B-Instruct-GGUF" },
  "deepseek-r1": { family: "DeepSeek-R1 distill", ollama: "deepseek-r1:7b", gguf: "bartowski/DeepSeek-R1-Distill-Qwen-7B-GGUF" },
  "deepseek-coder": { family: "DeepSeek Coder V2", ollama: "deepseek-coder-v2:16b", gguf: "bartowski/DeepSeek-Coder-V2-Lite-Instruct-GGUF" },
  gemma2: { family: "Gemma 2 (Google)", ollama: "gemma2:9b", gguf: "bartowski/gemma-2-9b-it-GGUF" },
  glm4: { family: "GLM-4 (Zhipu / ChatGLM)", ollama: "glm4:9b", gguf: "THUDM/glm-4-9b-chat-GGUF" },
  kimi: { family: "Kimi (Moonshot)", ollama: "kimi-k2", gguf: "unsloth/Kimi-K2-Instruct-GGUF" },
  hermes3: { family: "Hermes 3 (Nous Research)", ollama: "hermes3:8b", gguf: "NousResearch/Hermes-3-Llama-3.1-8B-GGUF", hermes: true },
} as const;
export type LocalModelKey = keyof typeof LOCAL_MODELS;

export function localRuntime(): LocalRuntime {
  const r = process.env.LOCAL_LLM_RUNTIME as LocalRuntime | undefined;
  return r && r in LOCAL_RUNTIMES ? r : "ollama";
}

export function localBaseUrl() {
  return process.env.LOCAL_LLM_URL || LOCAL_RUNTIMES[localRuntime()].baseUrl;
}

/** Resolves a registry key (e.g. "qwen2.5") to the runtime's model name; other values pass through. */
export function resolveLocalModel(name = process.env.LOCAL_LLM_MODEL || "llama3.2") {
  const entry = (LOCAL_MODELS as Record<string, { ollama: string; gguf: string }>)[name];
  if (!entry) return name;
  return localRuntime() === "ollama" ? entry.ollama : entry.gguf;
}

/** True when the configured local model speaks the Hermes function-calling format. */
export function isHermesModel() {
  return /hermes/i.test(process.env.LOCAL_LLM_MODEL || "");
}

export const local = openAiCompatible({
  id: "local",
  label: "Local LLM",
  baseUrl: localBaseUrl,
  apiKey: () => process.env.LOCAL_LLM_API_KEY,
  model: () => resolveLocalModel(),
  // Ollama and llama.cpp honour JSON mode; GPT4All follows the schema in the prompt.
  jsonMode: localRuntime() !== "gpt4all",
  ready: () => !!(process.env.LOCAL_LLM_MODEL || process.env.LOCAL_LLM_URL),
  timeoutMs: 120_000,
});

/** Plain chat call to the local runtime, used by the Hermes tool-calling agent (raw text, no JSON schema). */
export async function localChat(messages: { role: "system" | "user" | "assistant"; content: string }[], model = resolveLocalModel()) {
  const data = await postJson("local", `${localBaseUrl().replace(/\/$/, "")}/chat/completions`, {}, { model, temperature: 0.1, messages }, 120_000);
  return (data?.choices?.[0]?.message?.content as string | undefined) ?? "";
}

/** Local embeddings through Ollama (`ollama pull nomic-embed-text`, 768 dimensions). */
export async function ollamaEmbed(texts: string[]) {
  const base = (process.env.OLLAMA_URL || "http://localhost:11434").replace(/\/$/, "");
  const data = await postJson("ollama", `${base}/api/embed`, {}, { model: process.env.OLLAMA_EMBED_MODEL || "nomic-embed-text", input: texts }, 60_000);
  return data.embeddings as number[][];
}
