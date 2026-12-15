---
name: foodbridge-workflow
description: Use when changing FoodBridge donation, request, matching, dispatch or safety behaviour. Explains the state machine, where rules live and how to verify a change end to end.
---

# FoodBridge workflow changes

1. Read `CLAUDE.md` → "Invariants". The state machine is `ALLOWED_FROM` in `src/lib/donations/service.ts`. Every status change goes through `transitionInTx()`. It also writes `donation_events`, sends notices and emits `donation.status_changed` webhooks.
2. Put business rules in the service (`src/lib/<domain>/service.ts`) and labels in `meta.ts`. Keep actions and `/api/v1` routes thin.
3. New notification type: `NOTIFICATION_TYPES` + `STYLE` + `NOTIFICATION_CATEGORY` + the Bangla template in `src/lib/bn/notifications.ts`.
4. Verify:
   - `npx tsc --noEmit`, `npx eslint src scripts`, `npm run i18n:check`
   - `npm run platform:test` (REST lifecycle, imports, IoT, models, webhooks, MCP transports)
   - `npm run mcp:test`, `npm run rag:test`
   - `npm run build`, then click through the flow on a second server (`DATABASE_DIR=<scratch> DEMO_MODE=true npx next start -p 3100`).
