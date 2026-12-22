import path from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { ROOT } from "../rag/config.ts";
import { MCP_ENV } from "../mcp/settings.ts";

export interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  needsApproval: boolean;
}

export interface ToolResult {
  ok: boolean;
  text: string;
}

export interface Tools {
  list: Tool[];
  call(name: string, args: Record<string, unknown>): Promise<ToolResult>;
  close(): Promise<void>;
}

const MAX_RESULT_CHARS = 12_000;

/** Start the MCP server as a child process and connect to it. */
export async function connectTools(): Promise<Tools> {
  // pass on only what it needs: the server never sees the Gemini key
  const env = { ...getDefaultEnvironment() };
  for (const name of MCP_ENV) if (process.env[name]) env[name] = process.env[name];

  const start = async () => {
    const client = new Client({ name: "kestrelbyte-assistant", version: "1.0.0" });
    let open = true;
    client.onclose = () => (open = false);
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: [path.join(ROOT, "mcp", "server.ts")], env, cwd: ROOT, stderr: "inherit",
    }));
    return { client, isOpen: () => open };
  };
  let connection = await start();

  const { tools } = await connection.client.listTools();
  return {
    list: tools.map((t) => ({
      name: t.name,
      title: t.title ?? t.name,
      description: t.description ?? "",
      inputSchema: t.inputSchema as Record<string, unknown>,
      // Anything not clearly read-only waits for the user. This trusts the server's own labels,
      // which is fine for ours; don't rely on them for a server someone else wrote.
      needsApproval: t.annotations?.readOnlyHint !== true,
    })),
    async call(name, args) {
      try {
        if (!connection.isOpen()) connection = await start();
        const result = await connection.client.callTool({ name, arguments: args });
        const text = result.content.map((c) => (c.type === "text" ? c.text : `[${c.type}]`)).join("\n");
        return {
          ok: !result.isError,
          text: text.length > MAX_RESULT_CHARS ? `${text.slice(0, MAX_RESULT_CHARS)}\n(cut off)` : text,
        };
      } catch (e) {
        console.error(`tool ${name} failed:`, e);
        return { ok: false, text: "The connection to the tool failed. If this was a change, check whether it went through before trying again." };
      }
    },
    close: () => connection.client.close(),
  };
}
