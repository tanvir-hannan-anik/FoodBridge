import { getCurrentUser } from "@/lib/auth/dal";
import { readingsSince } from "@/lib/iot/service";

/*
 * Real-time stream of the signed-in donor's sensor readings, as Server-Sent Events
 * (text/event-stream). The inventory page subscribes with EventSource; each new reading is
 * pushed as an `reading` event. The stream polls the database every 3 s and closes after 5 min
 * (EventSource reconnects automatically), so serverless functions are never held open forever.
 */

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== "donor") return new Response("Unauthorized", { status: 401 });
  const encoder = new TextEncoder();
  let since = new Date(Date.now() - 60_000);
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      send("hello", { at: new Date().toISOString() });
      const started = Date.now();
      while (!request.signal.aborted && Date.now() - started < 5 * 60_000) {
        const rows = await readingsSince(user.id, since).catch(() => []);
        for (const r of rows) send("reading", { ...r, recordedAt: r.recordedAt.toISOString() });
        if (rows.length) since = rows[rows.length - 1].recordedAt;
        else controller.enqueue(encoder.encode(": keep-alive\n\n"));
        await new Promise((resolve) => setTimeout(resolve, 3_000));
      }
      controller.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store, no-transform", Connection: "keep-alive" } });
}
