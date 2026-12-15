"""foodbridge-donation-mcp: an MCP server for the FoodBridge donation workflow.

Transport: Streamable HTTP (default http://127.0.0.1:8811/mcp); MCP_TRANSPORT=stdio or sse also work.
Tools:
    create_donation          donor posts surplus food (same validation as the web form)
    get_donation_details     status, times and timeline of one donation
    match_donation_with_ngo  list waiting NGO requests/matches, or accept one (MATCHED)
    assign_volunteer         volunteer accepts a pickup / admin offers it to a volunteer (ASSIGNED)
    update_delivery_status   PICKED_UP -> IN_TRANSIT -> DELIVERED -> COMPLETED

Each tool calls the FoodBridge REST API v1 as the owner of FOODBRIDGE_API_TOKEN, so the token's
role and scopes decide what an agent may do, and every status change still runs through the app's
state machine (transitionInTx). Run:  python server.py
"""

from __future__ import annotations

import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Literal

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from foodbridge_common import FoodBridgeError, call_api, create_server, run_streamable_http  # noqa: E402

Category = Literal["cooked", "bakery", "packaged", "raw", "fruits_veg", "dairy", "other"]
Unit = Literal["plates", "kg", "packets", "boxes", "litres", "pieces"]
Condition = Literal["fresh", "good", "consume_soon"]
DeliveryStatus = Literal["PICKED_UP", "IN_TRANSIT", "DELIVERED", "COMPLETED"]

mcp, SDK_MAJOR = create_server(
    "foodbridge-donation-mcp",
    instructions=(
        "Tools for the FoodBridge surplus-food workflow in Bangladesh. Donations move "
        "PENDING -> MATCHED -> ASSIGNED -> PICKED_UP -> IN_TRANSIT -> DELIVERED -> COMPLETED. "
        "Never invent ids: list or read first. Food-safety limits are enforced by FoodBridge; "
        "if a tool returns an error, explain it to the user instead of retrying blindly."
    ),
)


def _local(dt: datetime) -> str:
    """datetime-local string in UTC; sent with tzOffset=0 like a browser in UTC would."""
    return dt.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M")


@mcp.tool()
async def create_donation(
    food_type: str,
    category: Category,
    quantity: float,
    unit: Unit,
    condition: Condition,
    best_before_in_hours: float,
    pickup_address: str,
    contact_name: str,
    contact_phone: str,
    prepared_minutes_ago: int = 30,
    pickup_in_minutes: int = 30,
    instructions: str | None = None,
) -> dict:
    """Post surplus food as the token's donor. Returns the new donation id and status (PENDING).

    best_before_in_hours is from now; FoodBridge rejects windows longer than the food-safety
    rules allow for the category (e.g. cooked food) and pickups after the best-before time.
    """
    now = datetime.now(timezone.utc)
    body = {
        "foodType": food_type,
        "category": category,
        "quantity": quantity,
        "unit": unit,
        "condition": condition,
        "preparedAt": _local(now - timedelta(minutes=prepared_minutes_ago)),
        "expiresAt": _local(now + timedelta(hours=best_before_in_hours)),
        "pickupAt": _local(now + timedelta(minutes=pickup_in_minutes)),
        "pickupAddress": pickup_address,
        "contactName": contact_name,
        "contactPhone": contact_phone,
        "instructions": instructions or "",
        "tzOffset": 0,
    }
    return await call_api("POST", "/api/v1/donations", json=body)


@mcp.tool()
async def get_donation_details(donation_id: str) -> dict:
    """Status, quantity, pickup/delivery details visible to you, and the full status timeline."""
    return await call_api("GET", f"/api/v1/donations/{donation_id}")


@mcp.tool()
async def match_donation_with_ngo(donation_id: str, request_id: str | None = None) -> dict:
    """Without request_id: list NGO requests and system matches waiting on the donation (with
    meals needed and distance). With request_id: accept that NGO (donor for direct requests,
    NGO/admin for system matches) -> MATCHED; surplus is split into a new donation automatically."""
    if request_id is None:
        return await call_api("GET", f"/api/v1/donations/{donation_id}/match")
    return await call_api("POST", f"/api/v1/donations/{donation_id}/match", json={"requestId": request_id})


@mcp.tool()
async def assign_volunteer(donation_id: str, volunteer_id: str | None = None) -> dict:
    """Volunteer token: accept the pickup yourself (ASSIGNED). Admin token: with volunteer_id, offer
    the task to that volunteer (they still accept or decline); without it, list candidates."""
    return await call_api("POST", f"/api/v1/donations/{donation_id}/assign", json={"volunteerId": volunteer_id})


@mcp.tool()
async def update_delivery_status(donation_id: str, status: DeliveryStatus, note: str | None = None, meals_served: int | None = None) -> dict:
    """Advance a delivery. Volunteer: PICKED_UP, IN_TRANSIT, DELIVERED. NGO: DELIVERED (received)
    or COMPLETED with meals_served. Admin: DELIVERED / COMPLETED as a recorded resolution.
    Out-of-order steps are refused by FoodBridge (HTTP 409)."""
    body: dict = {"status": status, "note": note}
    if meals_served is not None:
        body["mealsServed"] = meals_served
    return await call_api("POST", f"/api/v1/donations/{donation_id}/status", json=body)


@mcp.tool()
async def list_my_donations() -> dict:
    """Donations relevant to the token's owner: available food (NGO), open tasks (volunteer), own
    donations (donor) or all active ones (admin). Use it to find ids."""
    return await call_api("GET", "/api/v1/donations")


if __name__ == "__main__":
    try:
        run_streamable_http(mcp, SDK_MAJOR, default_port=8811)
    except FoodBridgeError as error:
        sys.exit(str(error))
