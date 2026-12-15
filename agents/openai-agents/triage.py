"""OpenAI Agents SDK: a triage agent with handoffs to donation and inventory specialists.

Each specialist gets its tools from a FoodBridge MCP server over Streamable HTTP.

    pip install -r agents/requirements.txt
    python agents/openai-agents/triage.py "Which of my items should I discount today?"
"""

import asyncio
import os
import sys
from pathlib import Path

from agents import Agent, Runner
from agents.mcp import MCPServerStreamableHttp

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from mcp_endpoints import DONATION_MCP_URL, FOODBRIDGE_MCP_URL, INVENTORY_MCP_URL, SYSTEM_RULES, app_headers  # noqa: E402

MODEL = os.environ.get("AGENT_MODEL", "gpt-4.1-mini")


async def main(question: str) -> None:
    async with (
        MCPServerStreamableHttp(name="foodbridge-donation-mcp", params={"url": DONATION_MCP_URL}) as donation_mcp,
        MCPServerStreamableHttp(name="foodbridge-inventory-mcp", params={"url": INVENTORY_MCP_URL}) as inventory_mcp,
        MCPServerStreamableHttp(name="foodbridge", params={"url": FOODBRIDGE_MCP_URL, "headers": app_headers()}) as app_mcp,
    ):
        donation_agent = Agent(
            name="Donation coordinator",
            model=MODEL,
            handoff_description="Posts donations, matches NGOs, assigns volunteers and updates delivery status.",
            instructions=SYSTEM_RULES + " Handle the donation workflow step by step.",
            mcp_servers=[donation_mcp, app_mcp],
        )
        inventory_agent = Agent(
            name="Inventory analyst",
            model=MODEL,
            handoff_description="Finds stock near expiry, forecasts waste risk and recommends discounts or donations.",
            instructions=SYSTEM_RULES + " Explain risk in plain words and give one action per item.",
            mcp_servers=[inventory_mcp],
        )
        triage = Agent(
            name="FoodBridge triage",
            model=MODEL,
            instructions=SYSTEM_RULES + " Decide who should answer: stock and pricing questions go to the inventory analyst; posting, matching, pickup and delivery go to the donation coordinator.",
            handoffs=[inventory_agent, donation_agent],
        )
        result = await Runner.run(triage, question)
        print(result.final_output)


if __name__ == "__main__":
    asyncio.run(main(" ".join(sys.argv[1:]) or "What stock is at risk today and what should I do with it?"))
