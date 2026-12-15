"""Google ADK agent for FoodBridge.

`root_agent` uses all three FoodBridge MCP servers through McpToolset over Streamable HTTP.
Run the dev UI with:  adk web agents/google-adk   (needs GOOGLE_API_KEY or Vertex AI settings)
"""

import os
import sys
from pathlib import Path

from google.adk.agents import Agent
from google.adk.tools.mcp_tool import McpToolset, StreamableHTTPConnectionParams

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
from mcp_endpoints import DONATION_MCP_URL, FOODBRIDGE_MCP_URL, INVENTORY_MCP_URL, SYSTEM_RULES, app_headers  # noqa: E402

root_agent = Agent(
    name="foodbridge_agent",
    model=os.environ.get("ADK_MODEL", "gemini-2.5-flash"),
    description="Helps FoodBridge donors and coordinators rescue surplus food.",
    instruction=SYSTEM_RULES
    + " Use the inventory tools to find food at risk, the donation tools to post and follow donations, "
    "and the foodbridge tools to check available food and volunteer assignments.",
    tools=[
        McpToolset(connection_params=StreamableHTTPConnectionParams(url=DONATION_MCP_URL, timeout=20), tool_name_prefix="donation"),
        McpToolset(connection_params=StreamableHTTPConnectionParams(url=INVENTORY_MCP_URL, timeout=20), tool_name_prefix="inventory"),
        McpToolset(connection_params=StreamableHTTPConnectionParams(url=FOODBRIDGE_MCP_URL, headers=app_headers(), timeout=20), tool_name_prefix="app"),
    ],
)
