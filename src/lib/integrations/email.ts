import "server-only";

import { eq, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { draftDonationFrom } from "@/lib/ai/graph";
import { aiEnabled } from "@/lib/ai/llm";
import { encodeDraft } from "@/lib/ai/schemas";
import { parseInventoryFile, transcribeAudio } from "@/lib/intake";
import { AUDIO_TYPES } from "@/lib/intake/speech";
import { addInventoryItems } from "@/lib/inventory/service";
import { parseDonationText } from "./parse";

/*
 * Email inbox / inbound parsing (Segment 24). An inbound-email webhook (n8n IMAP/Gmail trigger,
 * SendGrid Inbound Parse, Mailgun Routes, Postmark Inbound…) forwards each message as JSON to
 * POST /api/integrations/email. We match the sender to a FoodBridge account, then:
 *   - stock-list attachments (CSV, XLSX, JSON, XML, PDF, images…) → inventory import
 *   - voice-note attachments → speech-to-text → treated as the message text
 *   - the message text → donation draft (LLM extraction, or the rule-based parser) → a link to
 *     the pre-filled donation form. Nothing is posted until the donor checks and submits it.
 * Returns the reply text to email back.
 */

export type InboundEmail = {
  from: string;
  subject?: string;
  text?: string;
  attachments?: { filename: string; contentType: string; content: string }[];
};

const link = (path: string) => `${(process.env.APP_URL ?? "").replace(/\/$/, "")}${path}`;

export async function handleInboundEmail(email: InboundEmail): Promise<{ reply: string; imported: number; draftUrl: string | null }> {
  const address = email.from.match(/<([^>]+)>/)?.[1] ?? email.from;
  const db = await getDb();
  const [user] = await db.select().from(users).where(eq(sql`lower(${users.email})`, address.trim().toLowerCase())).limit(1);
  if (!user || user.status !== "active") return { reply: "This email address isn’t linked to an active FoodBridge account. Sign up at FoodBridge first, then email us from the same address.", imported: 0, draftUrl: null };
  if (user.role !== "donor") return { reply: "Email intake is for donors (stock lists and food offers). Please use the FoodBridge website.", imported: 0, draftUrl: null };

  let imported = 0;
  const notes: string[] = [];
  let text = `${email.subject ?? ""}\n${email.text ?? ""}`.trim();
  for (const a of (email.attachments ?? []).slice(0, 5)) {
    const bytes = Buffer.from(a.content, "base64");
    if (AUDIO_TYPES.includes(a.contentType)) {
      const stt = await transcribeAudio(bytes, a.contentType);
      if (stt) text += `\n${stt.text}`;
      continue;
    }
    try {
      const result = await parseInventoryFile({ name: a.filename, type: a.contentType, bytes });
      const added = await addInventoryItems(user.id, result.rows, "email");
      imported += added;
      notes.push(`${a.filename}: ${added} item(s) added${result.errors.length ? `, ${result.errors.length} row(s) skipped` : ""}.`);
    } catch (error) {
      notes.push(`${a.filename}: ${error instanceof Error ? error.message : "could not be read"}`);
    }
  }

  let draftUrl: string | null = null;
  if (text.length > 15 && !imported) {
    const draft = aiEnabled() ? (await draftDonationFrom([{ role: "user", content: text.slice(0, 4000) }]).catch(() => null))?.draft : null;
    const d = draft ?? parseDonationText(text);
    if (d.foodType || d.quantity) draftUrl = link(`/donor/donate?draft=${encodeDraft(d)}`);
  }
  const reply = [
    `Hello ${user.name.split(" ")[0]},`,
    imported ? `We added ${imported} item(s) to your FoodBridge inventory. You’ll see waste-risk scores and suggestions at ${link("/donor/inventory")}.` : null,
    ...notes,
    draftUrl ? `We prepared a donation form from your email. Please check it and post it: ${draftUrl}` : null,
    !imported && !draftUrl ? "We couldn’t find a stock list or a food offer in your email. Attach a CSV/Excel stock list, or describe the food (what, how much, best before, pickup address)." : null,
    "— FoodBridge",
  ].filter(Boolean);
  return { reply: reply.join("\n\n"), imported, draftUrl };
}
