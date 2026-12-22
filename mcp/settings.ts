import path from "node:path";

type Env = Record<string, string | undefined>;

/** The only variables the MCP server gets. The Gemini key is not one of them. */
export const MCP_ENV = [
  "SLACK_BOT_TOKEN", "SLACK_CHANNELS",
  "JIRA_BASE_URL", "JIRA_EMAIL", "JIRA_API_TOKEN", "JIRA_PROJECTS",
  "DEMO_FILE",
];

const list = (value: string | undefined) => (value ?? "").split(",").map((v) => v.trim()).filter(Boolean);

function required(env: Env, name: string, why: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is missing: ${why}`);
  return value;
}

/** Null means demo mode. The channel list is required, so the bot can't reach more than you intended. */
export function slackSettings(env: Env = process.env) {
  if (!env.SLACK_BOT_TOKEN?.trim()) return null;
  required(env, "SLACK_CHANNELS", "add the channels to config/access.yaml");
  return {
    token: env.SLACK_BOT_TOKEN.trim(),
    channels: list(env.SLACK_CHANNELS).map((c) => c.replace(/^#/, "").toLowerCase()),
  };
}

export function jiraSettings(env: Env = process.env) {
  if (!env.JIRA_API_TOKEN?.trim()) return null;
  const url = new URL(required(env, "JIRA_BASE_URL", "e.g. https://your-site.atlassian.net"));
  if (url.protocol !== "https:") throw new Error("JIRA_BASE_URL must start with https://");
  required(env, "JIRA_PROJECTS", "add the projects to config/access.yaml");
  return {
    baseUrl: url.origin,
    email: required(env, "JIRA_EMAIL", "the account that owns the API token"),
    token: env.JIRA_API_TOKEN.trim(),
    projects: list(env.JIRA_PROJECTS).map((p) => p.toUpperCase()),
  };
}

export const demoFile = (env: Env = process.env) =>
  env.DEMO_FILE || path.resolve(import.meta.dirname, "..", "data", "demo-workspace.json");

/** Where the app puts a user's permissions in a tool call. */
export const SCOPE_KEY = "kestrelbyte/scope";
