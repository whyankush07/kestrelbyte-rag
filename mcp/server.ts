/**
 * MCP server with Slack and Jira tools, over stdio. The app starts it by itself.
 *
 *     node mcp/server.ts
 *
 * stdout belongs to the protocol: write logs with console.error only.
 */

import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import { demoWorkspace } from "./demo.ts";
import { realJira } from "./jira.ts";
import { demoFile, jiraSettings, slackSettings } from "./settings.ts";
import { realSlack } from "./slack.ts";
import { ToolError } from "./types.ts";

const slackConfig = slackSettings();
const jiraConfig = jiraSettings();
const demo = demoWorkspace(demoFile());
const slack = slackConfig ? realSlack(slackConfig) : demo.slack;
const jira = jiraConfig ? realJira(jiraConfig) : demo.jira;

const READ = { readOnlyHint: true, openWorldHint: true };
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };

const limit = z.number().int().min(1).max(50).default(10);
const channel = z.string().min(1).max(80).describe("channel name, such as it-help");
const issueKey = z.string().max(40).describe("issue key, such as OPS-212");

async function run(job: () => Promise<unknown>) {
  try {
    return { content: [{ type: "text" as const, text: JSON.stringify(await job()) }] };
  } catch (e) {
    if (!(e instanceof ToolError)) console.error(e);
    const text = e instanceof ToolError ? e.message : "The tool failed unexpectedly";
    return { content: [{ type: "text" as const, text }], isError: true };
  }
}

function createServer(): McpServer {
  const server = new McpServer({ name: "kestrelbyte-workspace", version: "1.0.0" });

  server.registerTool("slack_list_channels", {
    title: "List Slack channels",
    description: "List the Slack channels you can use, with their topics.",
    inputSchema: z.object({}),
    annotations: READ,
  }, () => run(() => slack.channels()));

  server.registerTool("slack_read_channel", {
    title: "Read Slack channel",
    description: "Read the latest messages in one Slack channel, newest first.",
    inputSchema: z.object({ channel, limit }),
    annotations: READ,
  }, (args) => run(() => slack.read(args.channel, args.limit)));

  server.registerTool("slack_search_messages", {
    title: "Search Slack",
    description: "Find recent Slack messages by keywords, across all available channels.",
    inputSchema: z.object({ query: z.string().min(1).max(200).describe("a few keywords"), limit }),
    annotations: READ,
  }, (args) => run(() => slack.search(args.query, args.limit)));

  server.registerTool("slack_post_message", {
    title: "Post to Slack",
    description: "Post a message in a Slack channel. Everyone in the channel can read it.",
    inputSchema: z.object({ channel, text: z.string().min(1).max(3000).describe("the full message, plain text") }),
    annotations: WRITE,
  }, (args) => run(() => slack.post(args.channel, args.text)));

  const project = z.string().max(20).describe(`project key: ${jira.projects.join(" or ")}`);

  server.registerTool("jira_search_issues", {
    title: "Search Jira",
    description: "List Jira issues, most recently updated first. Leave out text to list everything.",
    inputSchema: z.object({
      text: z.string().max(200).optional().describe("keywords"),
      project: project.optional(),
      state: z.enum(["open", "done", "all"]).default("open"),
      limit,
    }),
    annotations: READ,
  }, (args) => run(() => jira.search(args)));

  server.registerTool("jira_get_issue", {
    title: "Read Jira issue",
    description: "Read one Jira issue with its description and latest comments.",
    inputSchema: z.object({ key: issueKey }),
    annotations: READ,
  }, (args) => run(() => jira.get(args.key)));

  server.registerTool("jira_create_issue", {
    title: "Create Jira issue",
    description: `Create a Jira issue. Projects: ${jira.projects.join(", ")}.`,
    inputSchema: z.object({
      project,
      type: z.enum(["Task", "Bug", "Story"]).default("Task"),
      summary: z.string().min(1).max(200).describe("short title"),
      description: z.string().max(5000).describe("what happened or what is needed, plain text"),
      priority: z.enum(["Highest", "High", "Medium", "Low", "Lowest"]).optional().describe("only if the user gave one"),
    }),
    annotations: WRITE,
  }, (args) => run(() => jira.create(args)));

  server.registerTool("jira_add_comment", {
    title: "Comment on Jira issue",
    description: "Add a comment to a Jira issue.",
    inputSchema: z.object({ key: issueKey, text: z.string().min(1).max(5000).describe("the full comment, plain text") }),
    annotations: WRITE,
  }, (args) => run(() => jira.comment(args.key, args.text)));

  return server;
}

serveStdio(createServer);
console.error(`workspace MCP server ready (Slack: ${slackConfig ? "live" : "demo"}, Jira: ${jiraConfig ? "live" : "demo"})`);
