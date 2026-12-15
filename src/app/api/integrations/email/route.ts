import * as z from "zod";
import { hasBearerSecret } from "@/lib/auth/bearer";
import { handleInboundEmail } from "@/lib/integrations/email";

/*
 * Inbound email webhook. Authorization: Bearer <EMAIL_INBOUND_SECRET> (falls back to
 * INTEGRATION_SECRET). Body: { from, subject?, text?, attachments?: [{ filename, contentType,
 * content (base64) }] }. Answers { reply } for the workflow to email back.
 */

const schema = z.object({
  from: z.string().trim().min(3).max(320),
  subject: z.string().max(500).optional(),
  text: z.string().max(50_000).optional(),
  attachments: z.array(z.object({ filename: z.string().max(200), contentType: z.string().max(100), content: z.string().max(8_000_000) })).max(5).optional(),
});

export async function POST(request: Request) {
  const secret = process.env.EMAIL_INBOUND_SECRET || process.env.INTEGRATION_SECRET;
  if (!secret) return Response.json({ error: "Email intake is not enabled." }, { status: 503 });
  if (!hasBearerSecret(request, secret)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Invalid email payload" }, { status: 400 });
  return Response.json(await handleInboundEmail(parsed.data), { headers: { "Cache-Control": "no-store" } });
}
