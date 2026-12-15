"""AutoGen AgentChat team over the FoodBridge MCP servers.

Two agents take turns: an inventory analyst (foodbridge-inventory-mcp) finds stock at risk and
decides discount vs donate; a dispatcher (foodbridge-donation-mcp + the app's MCP server) posts
the donation and follows it. The team stops when the dispatcher says DONE.

    pip install -r agents/requirements.txt
    python agents/autogen/team.py "Check today's stock and donate anything at high risk"
"""

import asyncio
import os
import sys
from pathlib import Path

from autogen_agentchat.agents import AssistantAgent
from autogen_agentchat.conditions import MaxMessageTermination, TextMentionTermination
from autogen_agentchat.teams import RoundRobinGroupChat
from autogen_agentchat.ui import Console
from autogen_ext.models.openai import OpenAIChatCompletionClient
from autogen_ext.tools.mcp import McpWorkbench, StreamableHttpServerParams

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from mcp_endpoints import DONATION_MCP_URL, FOODBRIDGE_MCP_URL, INVENTORY_MCP_URL, SYSTEM_RULES, app_headers  # noqa: E402


def model_client() -> OpenAIChatCompletionClient:
    # Any OpenAI-compatible endpoint: OpenAI, or a local Ollama (OPENAI_BASE_URL=http://localhost:11434/v1).
    return OpenAIChatCompletionClient(model=os.environ.get("AGENT_MODEL", "gpt-4.1-mini"))


async def main(task: str) -> None:
    inventory = McpWorkbench(StreamableHttpServerParams(url=INVENTORY_MCP_URL))
    donation = McpWorkbench(StreamableHttpServerParams(url=DONATION_MCP_URL))
    tracking = McpWorkbench(StreamableHttpServerParams(url=FOODBRIDGE_MCP_URL, headers=app_headers()))
    async with inventory, donation, tracking:
        client = model_client()
        analyst = AssistantAgent(
            "inventory_analyst",
            model_client=client,
            workbench=inventory,
            reflect_on_tool_use=True,
            system_message=SYSTEM_RULES + " You analyse stock: list near-expiry items, forecast waste risk and pick an action per item. Hand donations to the dispatcher with exact quantities and best-before hours.",
        )
        dispatcher = AssistantAgent(
            "dispatcher",
            model_client=client,
            workbench=[donation, tracking],
            reflect_on_tool_use=True,
            system_message=SYSTEM_RULES + " You post donations the analyst chose and report their status. Say DONE when every chosen item is posted or explained.",
        )
        team = RoundRobinGroupChat([analyst, dispatcher], termination_condition=TextMentionTermination("DONE") | MaxMessageTermination(12))
        await Console(team.run_stream(task=task))
        await client.close()


if __name__ == "__main__":
    asyncio.run(main(" ".join(sys.argv[1:]) or "Check my stock and donate anything at high risk of going to waste."))
