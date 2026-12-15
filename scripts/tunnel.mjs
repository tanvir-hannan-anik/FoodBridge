#!/usr/bin/env node
/*
 * Expose the local FoodBridge app (or the MCP gateway) on a public HTTPS URL, for n8n/Zapier
 * webhooks, WhatsApp/Messenger callbacks, phone testing and demos.
 *
 *   npm run tunnel                       list the tools and the command each one runs
 *   npm run tunnel -- ngrok              run one (port 3000)
 *   npm run tunnel -- cloudflared 8765   tunnel another port (e.g. the MCP gateway)
 *
 * Remember: whatever you expose is public. Keep DEMO_MODE data only, and set APP_URL to the
 * printed URL while the tunnel is up so links in notifications point at it.
 */
import { spawn } from "node:child_process";

const [tool, portArg] = process.argv.slice(2);
const port = Number(portArg ?? process.env.PORT ?? 3000);
const sub = process.env.TUNNEL_SUBDOMAIN ?? "foodbridge";

/** Each tool: the command it runs and what it needs. */
const TOOLS = {
  ngrok: { cmd: ["ngrok", "http", String(port)], needs: "ngrok CLI + `ngrok config add-authtoken …`" },
  cloudflared: { cmd: ["cloudflared", "tunnel", "--url", `http://localhost:${port}`], needs: "cloudflared CLI (quick tunnel, no account)" },
  localtunnel: { cmd: ["npx", "--yes", "localtunnel", "--port", String(port), "--subdomain", sub], needs: "nothing (npx)" },
  pinggy: { cmd: ["ssh", "-p", "443", `-R0:localhost:${port}`, "a.pinggy.io"], needs: "ssh" },
  serveo: { cmd: ["ssh", "-R", `${sub}:80:localhost:${port}`, "serveo.net"], needs: "ssh" },
  pagekite: { cmd: ["pagekite.py", String(port), `${sub}.pagekite.me`], needs: "pagekite.py + account" },
  expose: { cmd: ["expose", "share", `http://localhost:${port}`, "--subdomain", sub], needs: "Expose CLI (beyondco.de)" },
  frp: { cmd: ["frpc", "-c", "deploy/tunnels/frpc.toml"], needs: "frpc + your own frps (FRP_SERVER_ADDR, FRP_TOKEN)" },
  codespaces: { cmd: ["gh", "codespace", "ports", "visibility", `${port}:public`], needs: "GitHub Codespaces (ports in .devcontainer/devcontainer.json)" },
};

if (!tool || !TOOLS[tool]) {
  console.log(`Usage: npm run tunnel -- <tool> [port]\n`);
  for (const [name, t] of Object.entries(TOOLS)) console.log(`  ${name.padEnd(12)} ${t.cmd.join(" ").padEnd(58)} needs: ${t.needs}`);
  process.exit(tool ? 1 : 0);
}

const [cmd, ...args] = TOOLS[tool].cmd;
console.log(`→ ${cmd} ${args.join(" ")}`);
const child = spawn(cmd, args, { stdio: "inherit", shell: process.platform === "win32" });
child.on("exit", (code) => process.exit(code ?? 0));
child.on("error", (error) => {
  console.error(`Could not start ${cmd}: ${error.message}. Needs: ${TOOLS[tool].needs}`);
  process.exit(1);
});
