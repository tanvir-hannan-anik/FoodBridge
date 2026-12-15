"""Shared plumbing for the FoodBridge Python MCP servers.

Both servers are thin MCP front-ends over the FoodBridge REST API v1 (src/app/api/v1). Every
business rule (food-safety windows, ownership, the donation state machine in transitionInTx,
volunteer dispatch) stays in the TypeScript app, so an agent using these tools can never skip a
step that the website enforces.

Environment:
    FOODBRIDGE_URL        base URL of the app, default http://localhost:3000
    FOODBRIDGE_API_TOKEN  personal API token (Profile -> API tokens), "fbk_..."
"""

from __future__ import annotations

import os
from typing import Any

import httpx

FOODBRIDGE_URL = os.environ.get("FOODBRIDGE_URL", "http://localhost:3000").rstrip("/")
TIMEOUT = httpx.Timeout(20.0, connect=5.0)


try:  # mcp >= 2: only ToolError messages reach the model (other exceptions become "Error executing tool")
    from mcp.server.mcpserver.exceptions import ToolError as _ToolError
except ImportError:  # mcp 1.x
    from mcp.server.fastmcp.exceptions import ToolError as _ToolError


class FoodBridgeError(_ToolError):
    """An API error with the message FoodBridge returned (safe to show to the agent, e.g. why a step was refused)."""


def api_token() -> str:
    token = os.environ.get("FOODBRIDGE_API_TOKEN", "")
    if not token.startswith("fbk_"):
        raise FoodBridgeError("Set FOODBRIDGE_API_TOKEN to a personal API token (Profile -> API tokens).")
    return token


async def call_api(method: str, path: str, *, json: Any = None, params: dict[str, Any] | None = None) -> Any:
    """Calls /api/v1/... with the bearer token and returns the parsed JSON body."""
    async with httpx.AsyncClient(base_url=FOODBRIDGE_URL, timeout=TIMEOUT) as client:
        response = await client.request(
            method,
            path,
            json=json,
            params=params,
            headers={"Authorization": f"Bearer {api_token()}", "Accept": "application/json"},
        )
    try:
        body = response.json()
    except ValueError:
        body = {"error": response.text[:300]}
    if response.status_code >= 400:
        raise FoodBridgeError(f"{response.status_code}: {body.get('error', body) if isinstance(body, dict) else body}")
    return body


def create_server(name: str, instructions: str):
    """FastMCP (mcp 1.x) or MCPServer (mcp >= 2): same decorator API, different run() options."""
    try:
        from mcp.server.mcpserver import MCPServer  # mcp >= 2

        return MCPServer(name, instructions=instructions), 2
    except ImportError:
        from mcp.server.fastmcp import FastMCP  # mcp 1.x

        return FastMCP(name, instructions=instructions), 1


def run_streamable_http(server: Any, sdk_major: int, default_port: int) -> None:
    """Serves the MCP server over Streamable HTTP at http://HOST:PORT/mcp (stateless, JSON replies)."""
    host = os.environ.get("MCP_HOST", "127.0.0.1")
    port = int(os.environ.get("MCP_PORT", default_port))
    transport = os.environ.get("MCP_TRANSPORT", "streamable-http")  # or "stdio" / "sse"
    if transport == "stdio":
        server.run(transport="stdio")
    elif sdk_major >= 2:
        server.run(transport=transport, host=host, port=port, **({"stateless_http": True, "json_response": True} if transport == "streamable-http" else {}))
    else:
        server.settings.host = host
        server.settings.port = port
        if transport == "streamable-http":
            server.settings.stateless_http = True
            server.settings.json_response = True
        server.run(transport=transport)
