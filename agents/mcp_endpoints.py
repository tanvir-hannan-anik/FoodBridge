"""Where the agents find the FoodBridge MCP servers (override with env vars).

    FOODBRIDGE_MCP_URL     TypeScript server inside the app (Streamable HTTP, Bearer API token)
    DONATION_MCP_URL       mcp-servers/foodbridge-donation-mcp  (python server.py)
    INVENTORY_MCP_URL      mcp-servers/foodbridge-inventory-mcp (python server.py)
    FOODBRIDGE_API_TOKEN   personal API token (Profile -> API tokens), sent to the app's /api/mcp
"""

import os

FOODBRIDGE_MCP_URL = os.environ.get("FOODBRIDGE_MCP_URL", "http://localhost:3000/api/mcp")
DONATION_MCP_URL = os.environ.get("DONATION_MCP_URL", "http://127.0.0.1:8811/mcp")
INVENTORY_MCP_URL = os.environ.get("INVENTORY_MCP_URL", "http://127.0.0.1:8812/mcp")


def app_headers() -> dict[str, str]:
    token = os.environ.get("FOODBRIDGE_API_TOKEN", "")
    return {"Authorization": f"Bearer {token}"} if token else {}


SYSTEM_RULES = (
    "You help run FoodBridge, a surplus-food rescue platform in Bangladesh. Use the MCP tools for every "
    "fact; never invent donation, request or volunteer ids. FoodBridge enforces food safety and the "
    "donation workflow, so if a tool refuses, explain why instead of retrying. Prefer donating food that "
    "is still safe over letting it expire."
)
