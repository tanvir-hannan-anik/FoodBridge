import "server-only";

import { postJson } from "@/lib/ai/llm/json";

/*
 * Speech-to-text for WhatsApp / Messenger voice notes and audio attachments (Segment 24).
 *   1. WHISPER_SERVER_URL → a local whisper.cpp server (`whisper-server`, POST /inference) or the
 *                          faster-whisper service in data-platform (POST /transcribe); free, private
 *   2. OPENAI_API_KEY     → OpenAI Whisper API (`whisper-1`, or OPENAI_TRANSCRIBE_MODEL)
 *   3. GEMINI_API_KEY     → Gemini audio understanding ("transcribe")
 * Bangla and English voice notes are both supported by all three.
 */

export const AUDIO_TYPES = ["audio/ogg", "audio/mpeg", "audio/mp4", "audio/wav", "audio/webm", "audio/x-m4a", "audio/aac"];
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024;

export async function transcribeAudio(bytes: Buffer, mimeType: string): Promise<{ text: string; engine: string } | null> {
  const blob = () => new Blob([new Uint8Array(bytes)], { type: mimeType });
  const local = process.env.WHISPER_SERVER_URL;
  if (local) {
    const form = new FormData();
    form.append("file", blob(), "voice-note");
    form.append("response_format", "json");
    const path = /\/(inference|transcribe)$/.test(local) ? "" : "/inference";
    const res = await fetch(`${local.replace(/\/$/, "")}${path}`, { method: "POST", body: form, signal: AbortSignal.timeout(120_000) });
    if (res.ok) return { text: ((await res.json()) as { text: string }).text.trim(), engine: "whisper-local" };
  }
  if (process.env.OPENAI_API_KEY) {
    const form = new FormData();
    form.append("file", blob(), "voice-note.ogg");
    form.append("model", process.env.OPENAI_TRANSCRIBE_MODEL || "whisper-1");
    const res = await fetch(`${process.env.OPENAI_BASE_URL || "https://api.openai.com/v1"}/audio/transcriptions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: form,
      signal: AbortSignal.timeout(120_000),
    });
    if (res.ok) return { text: ((await res.json()) as { text: string }).text.trim(), engine: "openai-whisper" };
  }
  if (process.env.GEMINI_API_KEY) {
    const model = process.env.GEMINI_VISION_MODEL || "gemini-2.5-flash";
    const data = await postJson("gemini", `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { "x-goog-api-key": process.env.GEMINI_API_KEY }, {
      contents: [{ role: "user", parts: [{ inline_data: { mime_type: mimeType, data: bytes.toString("base64") } }, { text: "Transcribe this voice note exactly, in its original language (Bangla or English). Output only the transcript." }] }],
      generationConfig: { temperature: 0 },
    });
    const text = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("").trim() ?? "";
    return { text, engine: "gemini-audio" };
  }
  return null;
}
