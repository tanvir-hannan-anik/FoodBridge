"""foodbridge-inventory-mcp: inventory intelligence for shops, restaurants and bakeries.

Transport: Streamable HTTP (default http://127.0.0.1:8812/mcp); MCP_TRANSPORT=stdio or sse also work.
Tools:
    list_near_expiry_items     open stock expiring within N hours, riskiest first
    forecast_waste_risk        risk trajectory per item over the next hours + expected loss
    recommend_discount_action  rule-engine action for an item (optionally apply the discount)
    generate_inventory_alerts  current stock and cold-chain sensor alerts as short messages

Scores come from FoodBridge's waste-risk model (src/lib/insights/waste-risk.ts: a scikit-learn /
PyTorch model published to the model registry, or the documented baseline), so this server and
the web app always agree. Run:  python server.py
"""

from __future__ import annotations

import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from foodbridge_common import FOODBRIDGE_URL, FoodBridgeError, call_api, create_server, run_streamable_http  # noqa: E402

# Baseline logistic weight of hours_to_expiry (src/lib/insights/waste-risk.ts BASELINE.coef[0]).
# Moving forward t hours lowers hours_to_expiry by t, so logit(risk) rises by 0.06 * t.
HOURS_COEF = -0.06

mcp, SDK_MAJOR = create_server(
    "foodbridge-inventory-mcp",
    instructions=(
        "Inventory tools for FoodBridge donors (shops, restaurants, bakeries). Use them to find stock "
        "at risk of going to waste and to decide whether to keep selling, discount or donate. "
        "Donating opens a pre-filled FoodBridge form that the donor still checks and posts."
    ),
)


def _logit(p: float) -> float:
    p = min(max(p, 1e-4), 1 - 1e-4)
    return math.log(p / (1 - p))


def _sigmoid(x: float) -> float:
    return 1 / (1 + math.exp(-x))


def project_risk(current_risk: float, hours_to_expiry: float, hours_ahead: float) -> float:
    """Risk after `hours_ahead`, anchored on today's model score; 1.0 once the item has expired."""
    if hours_ahead >= hours_to_expiry:
        return 1.0
    return _sigmoid(_logit(current_risk) - HOURS_COEF * hours_ahead)


@mcp.tool()
async def list_near_expiry_items(hours: int = 48) -> dict:
    """Open stock expiring within `hours` (1-336), riskiest first, with waste risk 0-1, risk band,
    the model that scored it and the recommended action."""
    return await call_api("GET", "/api/v1/inventory/near-expiry", params={"hours": max(1, min(hours, 336))})


@mcp.tool()
async def forecast_waste_risk(horizon_hours: int = 24, item_id: str | None = None) -> dict:
    """Forecast how waste risk grows over the next `horizon_hours` for one item or all stock
    expiring within a week, plus the expected quantity and value lost if nothing is done."""
    if item_id:
        items = [(await call_api("GET", f"/api/v1/inventory/{item_id}"))["item"]]
    else:
        items = (await call_api("GET", "/api/v1/inventory/near-expiry", params={"hours": 168}))["items"]
    steps = sorted({0, 6, 12, 24, horizon_hours} & set(range(0, horizon_hours + 1)) | {horizon_hours})
    forecast, expected_units, expected_value = [], 0.0, 0.0
    for item in items:
        trajectory = {f"+{h}h": round(project_risk(item["wasteRisk"], item["hoursToExpiry"], h), 3) for h in steps}
        final = trajectory[f"+{horizon_hours}h"]
        expected_units += item["quantity"] * final
        expected_value += item["quantity"] * final * (item.get("unitPrice") or 0)
        forecast.append({"id": item["id"], "name": item["name"], "model": item["model"], "risk": trajectory, "expiresInHours": item["hoursToExpiry"]})
    forecast.sort(key=lambda f: -f["risk"][f"+{horizon_hours}h"])
    return {
        "horizonHours": horizon_hours,
        "items": forecast,
        "expectedUnitsLost": round(expected_units, 1),
        "expectedValueLostBdt": round(expected_value, 2),
        "method": "logit-anchored projection of the FoodBridge waste-risk model",
    }


@mcp.tool()
async def recommend_discount_action(item_id: str, apply: bool = False) -> dict:
    """The rule-engine recommendation for one item (keep / discount N% / donate / check storage /
    discard) with the reason. With apply=True a recommended discount is applied to the item;
    for "donate" a link to the pre-filled donation form is returned (the donor posts it)."""
    item = (await call_api("GET", f"/api/v1/inventory/{item_id}"))["item"]
    rec = item["recommendation"]
    result = {"item": item["name"], "wasteRisk": item["wasteRisk"], "recommendation": rec, "applied": False}
    if rec["action"] == "donate":
        result["donateUrl"] = f"{FOODBRIDGE_URL}{item['donateUrl']}"
    if apply and rec["action"] == "discount" and rec.get("discountPct"):
        await call_api("PATCH", f"/api/v1/inventory/{item_id}", json={"status": "DISCOUNTED", "discountPct": rec["discountPct"]})
        result["applied"] = True
    return result


@mcp.tool()
async def generate_inventory_alerts() -> dict:
    """Current alerts: high-risk stock and fridges/freezers out of range or offline, each as a
    one-line message ready to send to the shop manager."""
    data = await call_api("GET", "/api/v1/inventory/alerts")
    messages = [
        f"{i['name']}: {round(i['wasteRisk'] * 100)}% waste risk, expires in {i['hoursToExpiry']} h. {i['recommendation']['reason']}"
        for i in data["inventory"]
    ] + [
        f"Sensor {s['name']} ({s['kind']}) is {'out of range' if s['reason'] == 'out_of_range' else 'offline'}"
        + (f" at {s['lastTemperature']:.1f} °C" if s["lastTemperature"] is not None else "")
        for s in data["sensors"]
    ]
    return {"generatedAt": data["generatedAt"], "count": len(messages), "messages": messages, "raw": data}


if __name__ == "__main__":
    try:
        run_streamable_http(mcp, SDK_MAJOR, default_port=8812)
    except FoodBridgeError as error:
        sys.exit(str(error))
