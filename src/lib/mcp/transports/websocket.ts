import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { JSONRPCMessageSchema, type JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import type { WebSocket } from "ws";

/*
 * MCP over WebSocket, server side. The SDK ships a WebSocket *client* transport
 * (@modelcontextprotocol/sdk/client/websocket.js, subprotocol "mcp") but no server transport, so
 * this implements the Transport interface on top of a `ws` connection: one JSON-RPC message per
 * text frame, in both directions. Used by scripts/mcp-gateway.ts.
 */

export class WebSocketServerTransport implements Transport {
  onclose?: () => void;
  onerror?: (error: Error) => void;
  onmessage?: (message: JSONRPCMessage) => void;
  readonly sessionId = crypto.randomUUID();

  constructor(private readonly socket: WebSocket) {}

  async start() {
    this.socket.on("message", (data, isBinary) => {
      if (isBinary) return this.onerror?.(new Error("binary frames are not MCP messages"));
      try {
        const parsed = JSONRPCMessageSchema.parse(JSON.parse(data.toString()));
        this.onmessage?.(parsed);
      } catch (error) {
        this.onerror?.(error instanceof Error ? error : new Error(String(error)));
      }
    });
    this.socket.on("close", () => this.onclose?.());
    this.socket.on("error", (error) => this.onerror?.(error));
  }

  async send(message: JSONRPCMessage) {
    if (this.socket.readyState !== this.socket.OPEN) throw new Error("WebSocket is not open");
    await new Promise<void>((resolve, reject) => this.socket.send(JSON.stringify(message), (err) => (err ? reject(err) : resolve())));
  }

  async close() {
    this.socket.close();
  }
}
