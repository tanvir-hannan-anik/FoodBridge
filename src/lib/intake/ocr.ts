import "server-only";

import { postJson } from "@/lib/ai/llm/json";

/*
 * OCR for photographed stock lists, shelf labels and handwritten donation notes.
 *   1. OCR_SERVICE_URL  → the Tesseract service in data-platform (POST /ocr, multipart image;
 *                         pytesseract with the English + Bangla language packs)
 *   2. GEMINI_API_KEY   → Gemini multimodal OCR (inline image, "transcribe exactly")
 * Returns plain text, or null when no OCR backend is configured.
 */

export async function ocrImage(bytes: Buffer, mimeType: string): Promise<{ text: string; engine: string } | null> {
  const service = process.env.OCR_SERVICE_URL;
  if (service) {
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(bytes)], { type: mimeType }), "image");
    const res = await fetch(`${service.replace(/\/$/, "")}/ocr`, { method: "POST", body: form, signal: AbortSignal.timeout(60_000) });
    if (res.ok) return { text: ((await res.json()) as { text: string }).text, engine: "tesseract" };
  }
  if (process.env.GEMINI_API_KEY) {
    const model = process.env.GEMINI_VISION_MODEL || "gemini-2.5-flash";
    const data = await postJson("gemini", `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { "x-goog-api-key": process.env.GEMINI_API_KEY }, {
      contents: [
        {
          role: "user",
          parts: [
            { inline_data: { mime_type: mimeType, data: bytes.toString("base64") } },
            { text: "Transcribe all text in this image exactly, keeping table rows on separate lines and columns separated by ' | '. Bangla stays in Bangla. Output only the text." },
          ],
        },
      ],
      generationConfig: { temperature: 0 },
    });
    const text = data?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
    return { text, engine: "gemini-vision" };
  }
  return null;
}
