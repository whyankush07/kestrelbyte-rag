import path from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { getDefaultEnvironment, StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { ROOT } from "../rag/config.ts";
import type { Policy, Scope } from "../rag/access.ts";
import { redact } from "../rag/redact.ts";
import { span } from "../rag/trace.ts";
import { jiraSettings, MCP_ENV, SCOPE_KEY, slackSettings } from "../mcp/settings.ts";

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
  live: { slack: boolean; jira: boolean }; // false means demo data
  call(name: string, args: Record<string, unknown>, scope: Scope): Promise<ToolResult>;
  close(): Promise<void>;
}

const MAX_RESULT_CHARS = 12_000;
const TOOL_TIMEOUT_MS = 45_000;

/** Start the MCP server as a child process and connect to it. */
export async function connectTools(policy: Policy): Promise<Tools> {
  // pass on only what it needs: the server never sees the Gemini key
  const env = { ...getDefaultEnvironment() };
  for (const name of MCP_ENV) if (process.env[name]) env[name] = process.env[name];
  env.SLACK_CHANNELS = Object.keys(policy.slack).join(",");
  env.JIRA_PROJECTS = Object.keys(policy.jira).join(",");
  const live = { slack: slackSettings(env) !== null, jira: jiraSettings(env) !== null }; // explains missing settings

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
    live,
    list: tools.map((t) => ({
      name: t.name,
      title: t.title ?? t.name,
      description: t.description ?? "",
      inputSchema: t.inputSchema as Record<string, unknown>,
      // Anything not clearly read-only waits for the user. This trusts the server's own labels,
      // which is fine for ours; don't rely on them for a server someone else wrote.
      needsApproval: t.annotations?.readOnlyHint !== true,
    })),
    call: (name, args, scope) => span(`tool ${name}`, async (details) => {
      try {
        if (!connection.isOpen()) connection = await start();
        const result = await connection.client.callTool(
          { name, arguments: args, _meta: { [SCOPE_KEY]: scope } }, { timeout: TOOL_TIMEOUT_MS },
        );
        const raw = result.content.map((c) => (c.type === "text" ? c.text : `[${c.type}]`)).join("\n");
        // before the model, or anyone else, sees it
        const { text, hidden } = redact(raw);
        details.ok = !result.isError;
        if (Object.keys(hidden).length) details.hidden = hidden;
        return {
          ok: !result.isError,
          text: text.length > MAX_RESULT_CHARS ? `${text.slice(0, MAX_RESULT_CHARS)}\n(cut off)` : text,
        };
      } catch (e) {
        console.error(`tool ${name} failed:`, e);
        details.ok = false;
        return { ok: false, text: "The connection to the tool failed. If this was a change, check whether it went through before trying again." };
      }
    }),
    close: () => connection.client.close(),
  };
}
