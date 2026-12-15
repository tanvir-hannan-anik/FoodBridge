import { apiOk } from "@/lib/api/auth";

/*
 * FoodBridge REST API v1: discovery document. Machine clients authenticate with a personal API
 * token (Profile → API tokens): `Authorization: Bearer fbk_…`. See docs/API.md.
 */

export const dynamic = "force-static";

export function GET() {
  return apiOk({
    name: "FoodBridge API",
    version: "v1",
    auth: "Authorization: Bearer <personal API token from Profile → API tokens>",
    endpoints: {
      "GET  /api/v1/donations": "Donations relevant to you (available food, open tasks, own or all active) [read]",
      "POST /api/v1/donations": "Post a donation (donors; same fields as the web form) [donations:write]",
      "GET  /api/v1/donations/{id}": "Donation status, pickup/delivery times and timeline [read]",
      "GET  /api/v1/donations/{id}/match": "NGO requests and system matches waiting on a donation [read]",
      "POST /api/v1/donations/{id}/match": "Accept one NGO for the donation {requestId} [donations:write]",
      "POST /api/v1/donations/{id}/assign": "Volunteer accepts / admin offers to {volunteerId} [donations:write]",
      "POST /api/v1/donations/{id}/status": "PICKED_UP | IN_TRANSIT | DELIVERED | COMPLETED {note, mealsServed} [donations:write]",
      "GET  /api/v1/inventory": "Stock with waste risk and recommended action [read]",
      "POST /api/v1/inventory": "Add stock lines {items: [...]} [inventory:write]",
      "POST /api/v1/inventory/import": "Bulk import a CSV/XLSX/JSON/XML/PDF/Markdown/HTML/image/audio file (multipart 'file') [inventory:write]",
      "GET  /api/v1/inventory/near-expiry?hours=48": "Open items expiring soon, riskiest first [read]",
      "GET  /api/v1/inventory/alerts": "Inventory + cold-chain alerts [read]",
      "GET  /api/v1/inventory/{id}": "One item with risk features and recommendation [read]",
      "PATCH /api/v1/inventory/{id}": "Mark DISCOUNTED {discountPct} / SOLD / DONATED / WASTED [inventory:write]",
      "GET|POST /api/v1/iot/devices": "Cold-chain sensors (register returns a device key once) [read / inventory:write]",
      "POST /api/iot/readings": "Sensor readings (X-Device-Key: fbd_…)",
      "GET  /api/v1/ml/models": "Model registry [read]",
      "POST /api/v1/ml/models": "Publish a trained model (admins) [ml:publish]",
      "GET  /api/v1/insights": "Forecast, anomalies, AI stack status (admins) [read]",
      "POST /api/mcp": "FoodBridge MCP server (Streamable HTTP; read-only tools)",
      "POST /api/integrations/zapier/subscribe": "Zapier REST hook subscribe {event, targetUrl} [webhooks]",
    },
  });
}
