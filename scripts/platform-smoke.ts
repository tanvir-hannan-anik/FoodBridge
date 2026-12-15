/*
 * Segment 24 end-to-end smoke test (AI & data platform), in an isolated temporary PGlite database:
 *   - personal API tokens + REST API v1: create → match → assign → pickup → transit → deliver → complete
 *   - inventory bulk import (CSV, JSON, XML, Markdown, HTML), waste risk, rule-engine actions
 *   - IoT sensor ingestion + anomaly alert, ML model registry publish + inference
 *   - Zapier / n8n webhook outbox delivery
 *   - MCP server over Streamable HTTP (/api/mcp + API token), legacy SSE and WebSocket (gateway)
 *
 *   npm run platform:test   (runs without the react-server condition, so route handlers can load next/navigation;
 *                            `server-only` is stubbed below instead)
 */
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.DATABASE_URL = "";
process.env.POSTGRES_URL = "";
process.env.VERCEL = "";
process.env.DATABASE_DIR = join(mkdtempSync(join(tmpdir(), "foodbridge-platform-")), "pg");
process.env.DEMO_MODE = "false";
process.env.AI_DISABLED = "true";
process.env.EMBEDDINGS_PROVIDER = "hashing";
process.env.WEBHOOK_SIGNING_SECRET = "test-signing-secret-123";

// Route handlers import next/navigation (via the DAL), which needs the normal React build; stub `server-only`.
const nodeRequire = createRequire(__filename);
const serverOnly = nodeRequire.resolve("server-only");
nodeRequire.cache[serverOnly] = { id: serverOnly, filename: serverOnly, loaded: true, exports: {} } as NodeJS.Module;

const BASE = "http://localhost:3000";
const step = (name: string) => console.log(`✓ ${name}`);

async function main() {
  const { getDb } = await import("../src/db");
  const { users, notifications } = await import("../src/db/schema");
  const { createApiToken } = await import("../src/lib/api-tokens/service");
  const { createRequest } = await import("../src/lib/ngo/service");
  const { eq } = await import("drizzle-orm");
  const db = await getDb();

  const fixture = (role: "donor" | "ngo" | "volunteer" | "admin", name: string) => ({
    role, name, email: `${role}@platform.test`, phone: "+8801700000001", passwordHash: "fixture", status: "active" as const, area: "Dhanmondi, Dhaka", lat: 23.746, lng: 90.374, organizationName: role === "ngo" ? "Test Kitchen" : null,
  });
  const [donor, ngo, volunteer, admin] = await db.insert(users).values([fixture("donor", "Shop"), fixture("ngo", "Kitchen"), fixture("volunteer", "Rider"), fixture("admin", "Admin")]).returning();
  const token = async (u: typeof donor, scopes: ("read" | "donations:write" | "inventory:write" | "webhooks" | "ml:publish")[]) => {
    const out = await createApiToken(u, "smoke", scopes);
    assert.ok(typeof out !== "string", String(out));
    return out.token;
  };
  const tDonor = await token(donor, ["read", "donations:write", "inventory:write", "webhooks"]);
  const tNgo = await token(ngo, ["read", "donations:write"]);
  const tVol = await token(volunteer, ["read", "donations:write"]);
  const tAdmin = await token(admin, ["read", "ml:publish"]);
  step("API tokens issued (hashed at rest, scoped by role)");

  const call = async (handler: (req: Request, ctx: never) => Promise<Response> | Response, method: string, path: string, tok: string, body?: unknown, params?: Record<string, string>) => {
    const req = new Request(`${BASE}${path}`, {
      method,
      headers: { Authorization: `Bearer ${tok}`, ...(body instanceof FormData ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
    });
    const res = await handler(req, (params ? { params: Promise.resolve(params) } : undefined) as never);
    return { status: res.status, json: (await res.json().catch(() => null)) as Record<string, unknown> & { [k: string]: never } };
  };

  /* ---------------------------------------------------- webhook receiver (Zapier stand-in) */
  const received: { event: string; signature: string | undefined }[] = [];
  const hook = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      received.push({ event: JSON.parse(body).event, signature: req.headers["x-foodbridge-signature"] as string | undefined });
      res.writeHead(200).end("ok");
    });
  });
  await new Promise<void>((r) => hook.listen(4789, r));
  const zapier = await import("../src/app/api/integrations/zapier/subscribe/route");
  for (const event of ["donation.created", "donation.status_changed", "sensor.alert"]) {
    const sub = await call(zapier.POST, "POST", "/api/integrations/zapier/subscribe", tDonor, { event, targetUrl: "http://localhost:4789/hook" });
    assert.equal(sub.status, 201);
  }
  assert.equal((await call(zapier.POST, "POST", "/api/integrations/zapier/subscribe", tDonor, { event: "donation.created", targetUrl: "https://10.0.0.5/x" })).status, 400);
  step("Zapier REST hooks subscribed (private network targets refused)");

  /* ---------------------------------------------------- donation lifecycle over REST */
  const donationsRoute = await import("../src/app/api/v1/donations/route");
  const local = (ms: number) => new Date(Date.now() + ms - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  const created = await call(donationsRoute.POST, "POST", "/api/v1/donations", tDonor, {
    foodType: "Vegetable khichuri", category: "cooked", quantity: 30, unit: "plates", condition: "fresh",
    preparedAt: local(-30 * 60_000), expiresAt: local(4 * 3_600_000), pickupAt: local(20 * 60_000),
    pickupAddress: "House 5, Road 2, Dhanmondi", contactName: "Shop Manager", contactPhone: "01712345678", tzOffset: new Date().getTimezoneOffset(),
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const donationId = created.json.id as unknown as string;
  assert.equal((await call(donationsRoute.POST, "POST", "/api/v1/donations", tNgo, { foodType: "x" })).status, 403);
  const listed = await call(donationsRoute.GET, "GET", "/api/v1/donations", tNgo);
  assert.ok(JSON.stringify(listed.json).includes(donationId));
  assert.ok(!JSON.stringify(listed.json).includes("01712345678"), "contact phone must not leak");
  step("POST/GET /api/v1/donations (donor posts, NGO lists, no contact details)");

  const requestError = await createRequest(ngo.id, donationId, { quantity: 30, people: 30, preferredAt: new Date(Date.now() + 3_600_000), notes: null });
  assert.equal(requestError, null, String(requestError));
  const { foodRequests } = await import("../src/db/schema");
  const [{ id: requestId }] = await db.select({ id: foodRequests.id }).from(foodRequests).where(eq(foodRequests.donationId, donationId));
  const matchRoute = await import("../src/app/api/v1/donations/[id]/match/route");
  const candidates = await call(matchRoute.GET, "GET", `/api/v1/donations/${donationId}/match`, tDonor, undefined, { id: donationId });
  assert.equal((candidates.json.candidates as unknown as unknown[]).length, 1);
  const matched = await call(matchRoute.POST, "POST", `/api/v1/donations/${donationId}/match`, tDonor, { requestId }, { id: donationId });
  assert.equal(matched.status, 200, JSON.stringify(matched.json));
  step("match_donation_with_ngo: donor accepts the NGO request → MATCHED (allocateInTx)");

  const assignRoute = await import("../src/app/api/v1/donations/[id]/assign/route");
  const assigned = await call(assignRoute.POST, "POST", `/api/v1/donations/${donationId}/assign`, tVol, {}, { id: donationId });
  assert.equal(assigned.status, 200, JSON.stringify(assigned.json));
  const statusRoute = await import("../src/app/api/v1/donations/[id]/status/route");
  for (const [tok, status] of [[tVol, "PICKED_UP"], [tVol, "IN_TRANSIT"], [tVol, "DELIVERED"]] as const) {
    const r = await call(statusRoute.POST, "POST", `/api/v1/donations/${donationId}/status`, tok, { status, note: "smoke" }, { id: donationId });
    assert.equal(r.status, 200, `${status}: ${JSON.stringify(r.json)}`);
  }
  assert.equal((await call(statusRoute.POST, "POST", `/api/v1/donations/${donationId}/status`, tVol, { status: "PICKED_UP" }, { id: donationId })).status, 409);
  const done = await call(statusRoute.POST, "POST", `/api/v1/donations/${donationId}/status`, tNgo, { status: "COMPLETED", mealsServed: 30 }, { id: donationId });
  assert.equal(done.status, 200);
  const detailRoute = await import("../src/app/api/v1/donations/[id]/route");
  const detail = await call(detailRoute.GET, "GET", `/api/v1/donations/${donationId}`, tDonor, undefined, { id: donationId });
  assert.equal((detail.json.donation as unknown as { status: string }).status, "COMPLETED");
  step("assign_volunteer + update_delivery_status through transitionInTx (illegal step refused with 409)");

  /* ---------------------------------------------------- inventory: multi-format import + intelligence */
  const importRoute = await import("../src/app/api/v1/inventory/import/route");
  const soon = new Date(Date.now() + 10 * 3_600_000).toISOString();
  const later = new Date(Date.now() + 20 * 86_400_000).toISOString().slice(0, 10);
  const files: [string, string, string][] = [
    ["stock.csv", "text/csv", `Item,Qty,Unit,Category,Expiry\nSliced bread,20,pcs,bakery,${soon}\n"Rice, 5kg bag",10,bags,packaged,${later}\n`],
    ["stock.json", "application/json", JSON.stringify({ items: [{ product: "Yogurt (doi)", quantity: 15, unit: "pcs", category: "dairy", expiry: soon }] })],
    ["stock.xml", "application/xml", `<inventory><item><name>Bananas</name><qty>12</qty><unit>kg</unit><category>fruit</category><expiry>${soon}</expiry></item><item><name>Lentils</name><qty>8</qty><unit>kg</unit><category>packaged</category><expiry>${later}</expiry></item></inventory>`],
    ["stock.md", "text/markdown", `| Name | Qty | Unit | Expiry |\n|---|---|---|---|\n| Chicken curry | 25 | plates | ${soon} |\n`],
    ["stock.html", "text/html", `<table><tr><th>Product</th><th>Stock</th><th>UOM</th><th>Best before</th></tr><tr><td>Milk &amp; cream</td><td>6</td><td>litres</td><td>${soon}</td></tr></table>`],
  ];
  let total = 0;
  for (const [name, type, content] of files) {
    const form = new FormData();
    form.append("file", new File([content], name, { type }));
    const r = await call(importRoute.POST, "POST", "/api/v1/inventory/import", tDonor, form);
    assert.equal(r.status, 200, `${name}: ${JSON.stringify(r.json)}`);
    assert.ok((r.json.added as unknown as number) > 0, `${name} added nothing: ${JSON.stringify(r.json)}`);
    total += r.json.added as unknown as number;
  }
  assert.equal(total, 7);
  const nearRoute = await import("../src/app/api/v1/inventory/near-expiry/route");
  const near = await call(nearRoute.GET, "GET", "/api/v1/inventory/near-expiry?hours=24", tDonor);
  const items = near.json.items as unknown as { name: string; wasteRisk: number; riskBand: string; recommendation: { action: string; ruleId: string } }[];
  assert.equal(items.length, 5);
  assert.ok(items.every((i) => i.wasteRisk >= 0 && i.wasteRisk <= 1 && i.recommendation.ruleId));
  const curry = items.find((i) => i.name === "Chicken curry")!;
  const bread = items.find((i) => i.name === "Sliced bread")!;
  assert.ok(curry.wasteRisk > bread.wasteRisk, "cooked food must score riskier than bread");
  console.log("   ", items.map((i) => `${i.name}: ${Math.round(i.wasteRisk * 100)}% ${i.riskBand} → ${i.recommendation.action}`).join(" · "));
  step("Bulk import CSV/JSON/XML/Markdown/HTML → waste-risk model → rule-engine recommendations");

  /* ---------------------------------------------------- IoT */
  const devicesRoute = await import("../src/app/api/v1/iot/devices/route");
  const device = await call(devicesRoute.POST, "POST", "/api/v1/iot/devices", tDonor, { name: "Dairy fridge", kind: "fridge" });
  assert.equal(device.status, 201);
  const readingsRoute = await import("../src/app/api/iot/readings/route");
  const post = (body: unknown) => readingsRoute.POST(new Request(`${BASE}/api/iot/readings`, { method: "POST", headers: { "X-Device-Key": device.json.key as unknown as string, "Content-Type": "application/json" }, body: JSON.stringify(body) }));
  const normal = await (await post({ readings: Array.from({ length: 12 }, (_, i) => ({ temperature: 3 + (i % 3) * 0.2 })) })).json();
  assert.equal(normal.anomalies, 0);
  const hot = await (await post({ temperature: 11.5, humidity: 70 })).json();
  assert.equal(hot.anomalies, 1);
  const alerts = await db.select().from(notifications).where(eq(notifications.userId, donor.id));
  assert.ok(alerts.some((n) => n.type === "sensor_alert"));
  step("IoT readings ingested; out-of-range reading flagged and the owner alerted");

  /* ---------------------------------------------------- ML registry */
  const modelsRoute = await import("../src/app/api/v1/ml/models/route");
  const published = await call(modelsRoute.POST, "POST", "/api/v1/ml/models", tAdmin, {
    name: "waste_risk", version: "smoke-1", framework: "scikit-learn 1.6 LogisticRegression", trainedAt: new Date().toISOString(), metrics: { roc_auc: 0.81 },
    payload: { type: "logistic", features: ["hours_to_expiry", "perishability", "condition", "ambient_temp_c", "storage_excursion", "log_quantity"], coef: [-0.05, 2, 1, 0.04, 2, 0.1], intercept: -1.2 },
  });
  assert.equal(published.status, 201, JSON.stringify(published.json));
  assert.equal((await call(modelsRoute.POST, "POST", "/api/v1/ml/models", tDonor, {})).status, 403);
  const after = await call(nearRoute.GET, "GET", "/api/v1/inventory/near-expiry?hours=24", tDonor);
  assert.ok(JSON.stringify(after.json).includes("waste_risk@smoke-1"));
  step("Model registry: admin publishes a trained model; inference switches to it");

  /* ---------------------------------------------------- webhooks delivered */
  const { flushIntegrationEvents } = await import("../src/lib/webhooks/service");
  await flushIntegrationEvents();
  const events = new Set(received.map((r) => r.event));
  assert.ok(events.has("donation.created") && events.has("donation.status_changed") && events.has("sensor.alert"), [...events].join(","));
  assert.ok(received.every((r) => r.signature?.startsWith("sha256=")));
  hook.close();
  step(`Webhook outbox delivered ${received.length} signed events (${[...events].join(", ")})`);

  /* ---------------------------------------------------- MCP: Streamable HTTP, SSE, WebSocket */
  const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
  const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
  const { SSEClientTransport } = await import("@modelcontextprotocol/sdk/client/sse.js");
  const { WebSocketClientTransport } = await import("@modelcontextprotocol/sdk/client/websocket.js");
  const mcpRoute = await import("../src/app/api/mcp/route");
  const viaRoute = (input: string | URL, init?: RequestInit) => mcpRoute.POST(new Request(input, init));

  const http = new Client({ name: "smoke-http", version: "1" });
  await http.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/api/mcp`), { fetch: viaRoute, requestInit: { headers: { Authorization: `Bearer ${tNgo}` } } }));
  assert.equal((await http.listTools()).tools.length, 3);
  await http.close();
  step("MCP Streamable HTTP (/api/mcp) with a personal API token");

  const { startMcpGateway } = await import("../src/lib/mcp/gateway");
  const gateway = await startMcpGateway(8799);
  const sse = new Client({ name: "smoke-sse", version: "1" });
  await sse.connect(new SSEClientTransport(new URL("http://localhost:8799/sse"), { requestInit: { headers: { Authorization: `Bearer ${tVol}` } }, eventSourceInit: { fetch: (u, i) => fetch(u, { ...i, headers: { ...(i?.headers as Record<string, string>), Authorization: `Bearer ${tVol}` } }) } }));
  const viaSse = await sse.callTool({ name: "get_volunteer_assignments", arguments: { view: "completed" } });
  assert.ok(JSON.stringify(viaSse).includes(donationId));
  await sse.close();
  step("MCP legacy SSE transport (gateway)");

  const ws = new Client({ name: "smoke-ws", version: "1" });
  await ws.connect(new WebSocketClientTransport(new URL(`ws://localhost:8799/ws?token=${tDonor}`)));
  const viaWs = await ws.callTool({ name: "get_donation_status", arguments: { donationId } });
  assert.ok(JSON.stringify(viaWs).includes("COMPLETED"));
  await ws.close();
  await gateway.close();
  step("MCP WebSocket transport (gateway)");

  console.log("\nPlatform smoke: OK");
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
