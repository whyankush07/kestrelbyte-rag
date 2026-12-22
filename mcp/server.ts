/**
 * MCP server with Slack and Jira tools, over stdio. The app starts it by itself.
 *
 *     node mcp/server.ts
 *
 * The app sends each user's channels and projects with every call, in a field the model
 * can't see or change. Without it, everything the server was started with is available.
 *
 * stdout belongs to the protocol: write logs with console.error only.
 */

import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import { demoWorkspace } from "./demo.ts";
import { realJira } from "./jira.ts";
import { demoFile, jiraSettings, SCOPE_KEY, slackSettings } from "./settings.ts";
import { realSlack } from "./slack.ts";
import { checkChannel, checkIssueKey, checkProject, ToolError } from "./types.ts";

const slackConfig = slackSettings();
const jiraConfig = jiraSettings();
const demo = demoWorkspace(demoFile());
const slack = slackConfig ? realSlack(slackConfig) : demo.slack;
const jira = jiraConfig ? realJira(jiraConfig) : demo.jira;

const READ = { readOnlyHint: true, openWorldHint: true };
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };

const names = z.array(z.string());
const Access = z.object({ read: names, write: names });
const Scope = z.object({ channels: Access, projects: Access });

/** What this call may touch. A scope that is sent but not valid gives no access at all. */
async function scopeOf(ctx: { mcpReq: { _meta?: Record<string, unknown> } }): Promise<z.infer<typeof Scope>> {
  const sent = ctx.mcpReq._meta?.[SCOPE_KEY];
  if (sent === undefined) {
    const channels = (await slack.channels()).map((c) => c.name);
    return { channels: { read: channels, write: channels }, projects: { read: jira.projects, write: jira.projects } };
  }
  const scope = Scope.safeParse(sent);
  if (!scope.success) throw new ToolError("This user's permissions couldn't be read");
  return scope.data;
}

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
  }, (_args, ctx) => run(async () => {
    const { channels } = await scopeOf(ctx);
    return (await slack.channels())
      .filter((c) => channels.read.includes(c.name))
      .map((c) => ({ ...c, canPost: channels.write.includes(c.name) }));
  }));

  server.registerTool("slack_read_channel", {
    title: "Read Slack channel",
    description: "Read the latest messages in one Slack channel, newest first.",
    inputSchema: z.object({ channel, limit }),
    annotations: READ,
  }, (args, ctx) => run(async () =>
    slack.read(checkChannel(args.channel, (await scopeOf(ctx)).channels.read), args.limit)));

  server.registerTool("slack_search_messages", {
    title: "Search Slack",
    description: "Find recent Slack messages by keywords, across all available channels.",
    inputSchema: z.object({ query: z.string().min(1).max(200).describe("a few keywords"), limit }),
    annotations: READ,
  }, (args, ctx) => run(async () =>
    slack.search(args.query, args.limit, (await scopeOf(ctx)).channels.read)));

  server.registerTool("slack_post_message", {
    title: "Post to Slack",
    description: "Post a message in a Slack channel. Everyone in the channel can read it.",
    inputSchema: z.object({ channel, text: z.string().min(1).max(3000).describe("the full message, plain text") }),
    annotations: WRITE,
  }, (args, ctx) => run(async () =>
    slack.post(checkChannel(args.channel, (await scopeOf(ctx)).channels.write), args.text)));

  const project = z.string().max(20).describe("project key, such as OPS");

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
  }, ({ project, ...filter }, ctx) => run(async () => {
    const { read } = (await scopeOf(ctx)).projects;
    return jira.search({ ...filter, projects: project ? [checkProject(project, read)] : read });
  }));

  server.registerTool("jira_get_issue", {
    title: "Read Jira issue",
    description: "Read one Jira issue with its description and latest comments.",
    inputSchema: z.object({ key: issueKey }),
    annotations: READ,
  }, (args, ctx) => run(async () => {
    const { read } = (await scopeOf(ctx)).projects;
    const issue = await jira.get(checkIssueKey(args.key, read));
    checkIssueKey(issue.key, read); // an old key can lead to an issue that moved elsewhere
    return issue;
  }));

  server.registerTool("jira_create_issue", {
    title: "Create Jira issue",
    description: "Create a Jira issue.",
    inputSchema: z.object({
      project,
      type: z.enum(["Task", "Bug", "Story"]).default("Task"),
      summary: z.string().min(1).max(200).describe("short title"),
      description: z.string().max(5000).describe("what happened or what is needed, plain text"),
      priority: z.enum(["Highest", "High", "Medium", "Low", "Lowest"]).optional().describe("only if the user gave one"),
    }),
    annotations: WRITE,
  }, (args, ctx) => run(async () =>
    jira.create({ ...args, project: checkProject(args.project, (await scopeOf(ctx)).projects.write) })));

  server.registerTool("jira_add_comment", {
    title: "Comment on Jira issue",
    description: "Add a comment to a Jira issue.",
    inputSchema: z.object({ key: issueKey, text: z.string().min(1).max(5000).describe("the full comment, plain text") }),
    annotations: WRITE,
  }, (args, ctx) => run(async () =>
    jira.comment(checkIssueKey(args.key, (await scopeOf(ctx)).projects.write), args.text)));

  return server;
}

serveStdio(createServer);
console.error(`workspace MCP server ready (Slack: ${slackConfig ? "live" : "demo"}, Jira: ${jiraConfig ? "live" : "demo"})`);
