# FoodBridge REST API v1

The base path is `/api/v1`. The discovery document is at `GET /api/v1`.

**Authentication:** `Authorization: Bearer fbk_…`. This is a personal API token from **Profile → API tokens**. Same-origin browser sessions work too.

**Token handling:**
- Tokens are stored as SHA-256 hashes and shown once.
- They are scoped and revocable, and creating or revoking one is logged in the admin activity log.
- Each token is rate-limited to 120 requests per minute.
- The token acts as its owner: the same role checks, ownership filters, food-safety rules and donation state machine apply as on the website.

| Scope | Allows | Roles |
|---|---|---|
| `read` | GET endpoints, MCP tools | all |
| `donations:write` | post donations, match, assign, status | all |
| `inventory:write` | inventory items, imports, sensors | donor |
| `webhooks` | Zapier/n8n REST hooks | all |
| `ml:publish` | model registry | admin |

## Donations

| Method & path | Body | Notes |
|---|---|---|
| `GET /donations` | – | Available food (NGO), open tasks (volunteer), own donations (donor), all active (admin). No contact details. |
| `POST /donations` | Web-form fields: `foodType, category, quantity, unit, condition, preparedAt, expiresAt, pickupAt` (datetime-local), `tzOffset, pickupAddress, contactName, contactPhone, instructions?` | Donors only. Same zod schema and safety window as the form. Returns `201 {id, status}`. |
| `GET /donations/{id}` | – | Status, times and timeline (visibility as on the website) |
| `GET /donations/{id}/match` | – | NGO requests and system matches waiting on the donation |
| `POST /donations/{id}/match` | `{requestId}` | Donor accepts a direct request, or NGO/admin accepts a system match. Moves the donation to **MATCHED**. |
| `POST /donations/{id}/assign` | `{volunteerId?}` | A volunteer accepts the task (**ASSIGNED**). An admin offers it to `volunteerId`. |
| `POST /donations/{id}/status` | `{status, note?, mealsServed?}` | `PICKED_UP`, `IN_TRANSIT`, `DELIVERED`, `COMPLETED`. An out-of-order step returns **409**. |

## Inventory intelligence (donors)

| Method & path | Notes |
|---|---|
| `GET /inventory[?all=1]` | Stock with `wasteRisk`, `riskBand`, `model`, `recommendation`, `donateUrl` |
| `POST /inventory` | `{items: [{name, quantity, unit?, category?, expiresAt, sku?, unitPrice?}]}` (≤500) |
| `POST /inventory/import[?dryRun=1]` | multipart `file`: CSV/TSV, XLSX, JSON, XML, Markdown, HTML, PDF, image (OCR), audio (speech-to-text); ≤5 MB |
| `GET /inventory/near-expiry?hours=48` | Riskiest first |
| `GET /inventory/alerts` | High-risk stock plus sensors that are out of range or offline |
| `GET /inventory/{id}` / `PATCH /inventory/{id}` | `PATCH {status: DISCOUNTED\|SOLD\|DONATED\|WASTED\|IN_STOCK, discountPct?}` |

## IoT, models and insights

| Method & path | Notes |
|---|---|
| `GET/POST /iot/devices` | Register a sensor `{name, kind: fridge\|freezer\|room\|vehicle, minTemp?, maxTemp?}`. The device key (`fbd_…`) is returned once. |
| `POST /api/iot/readings` | Header `X-Device-Key`. Body `{temperature, humidity?}` or `{readings: [...]}`. Limited to 120/min per device. |
| `GET /api/iot/stream` | Server-Sent Events stream of the signed-in donor's readings |
| `GET/POST /ml/models` | Model registry. `POST {name: waste_risk\|waste_risk_mlp\|donation_forecast\|sensor_anomaly, version, framework, trainedAt, metrics?, payload}` (admin, `ml:publish`) |
| `GET /insights` | Admin: forecast, anomalies, sensors, inventory, models, AI stack status |

## Integrations

| Method & path | Notes |
|---|---|
| `POST /api/mcp` | FoodBridge MCP server (Streamable HTTP). See `MCP_DOCUMENTATION.md`. |
| `GET /api/integrations/zapier/me` | Zapier auth test |
| `POST/DELETE /api/integrations/zapier/subscribe` | REST hooks `{event, targetUrl}`. Events: `donation.created`, `donation.status_changed`, `inventory.alert`, `sensor.alert`. |
| `GET /api/integrations/zapier/samples?event=` | Sample payloads for Zap setup |
| `POST /api/integrations/email` | Inbound email (Bearer `EMAIL_INBOUND_SECRET`). Body `{from, subject?, text?, attachments?[{filename, contentType, content(base64)}]}`. |
| `POST /api/integrations/inbound` | n8n chat bridge (Bearer `INTEGRATION_SECRET`). `text` or `audio {base64, mimeType}`. |

**Webhook deliveries:**
- Each delivery is a `POST` with body `{id, event, occurredAt, data}`.
- Headers: `X-FoodBridge-Event` and `X-FoodBridge-Signature: sha256=<hex HMAC of the body with WEBHOOK_SIGNING_SECRET>`.
- Failed deliveries are retried up to 5 times.
- A `410 Gone` response removes the subscription.
- Payloads never contain contact details or addresses.
