import * as z from "zod";
import { CHAT_CHANNELS } from "@/db/schema";
import { hasBearerSecret } from "@/lib/auth/bearer";
import { transcribeAudio } from "@/lib/intake";
import { AUDIO_TYPES, MAX_AUDIO_BYTES } from "@/lib/intake/speech";
import { handleInbound } from "@/lib/integrations/service";

/*
 * Incoming WhatsApp / Messenger messages, forwarded by n8n (Segment 17).
 *   POST { channel: "whatsapp" | "messenger", from: "<sender id>", text: "<message>" }
 *   Voice notes (Segment 24): send { …, audio: { base64, mimeType } } instead of text; it is
 *   transcribed (Whisper / Gemini, lib/intake/speech.ts) and handled like a typed message.
 *   Authorization: Bearer <INTEGRATION_SECRET>
 * Answers { reply } for n8n to send back to the sender. Disabled when INTEGRATION_SECRET is unset.
 */

const bodySchema = z.object({
  channel: z.enum(CHAT_CHANNELS),
  from: z
    .string()
    .trim()
    .min(3)
    .max(64)
    .regex(/^[\w+.:@-]+$/),
  text: z.string().trim().max(2000).optional(),
  audio: z.object({ base64: z.string().max(Math.ceil((MAX_AUDIO_BYTES * 4) / 3) + 8), mimeType: z.string().max(60) }).optional(),
  messageId: z.string().max(200).optional(),
});

function authorised(request: Request) {
  return hasBearerSecret(request, process.env.INTEGRATION_SECRET);
}

export async function POST(request: Request) {
  if (!process.env.INTEGRATION_SECRET) return Response.json({ error: "Chat integration is not enabled." }, { status: 503 });
  if (!authorised(request)) return Response.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid message", issues: z.flattenError(parsed.error).fieldErrors }, { status: 400 });

  let text = parsed.data.text ?? "";
  if (!text && parsed.data.audio) {
    const mime = parsed.data.audio.mimeType.split(";")[0].trim();
    if (!AUDIO_TYPES.includes(mime)) return Response.json({ reply: "Sorry, we can’t play that audio format. Please type your message." });
    const stt = await transcribeAudio(Buffer.from(parsed.data.audio.base64, "base64"), mime).catch(() => null);
    if (!stt?.text) return Response.json({ reply: "Sorry, we couldn’t understand the voice note. Please type your message." });
    text = stt.text.slice(0, 2000);
  }
  if (!text.trim()) return Response.json({ error: "Send text or audio." }, { status: 400 });

  try {
    const reply = await handleInbound({ channel: parsed.data.channel, from: parsed.data.from, text });
    return Response.json({ reply }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("chat inbound failed", error);
    return Response.json({ reply: "Sorry, something went wrong on our side. Please try again in a moment." }, { status: 500 });
  }
}
