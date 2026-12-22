export interface SlackMessage {
  channel: string;
  author: string;
  time: string;
  text: string;
}

export interface Slack {
  channels(): Promise<{ name: string; topic: string }[]>;
  read(channel: string, limit: number): Promise<SlackMessage[]>; // newest first
  search(query: string, limit: number, channels: string[]): Promise<SlackMessage[]>;
  post(channel: string, text: string): Promise<{ channel: string; url?: string }>;
}

export interface Issue {
  key: string;
  type: string;
  summary: string;
  status: string;
  priority: string | null;
  assignee: string | null;
  updated: string;
  url?: string;
}

export interface IssueDetails extends Issue {
  description: string;
  comments: { author: string; time: string; text: string }[];
}

export type IssueState = "open" | "done" | "all";

export interface NewIssue {
  project: string;
  type: string;
  summary: string;
  description: string;
  priority?: string;
}

export interface Jira {
  projects: string[];
  search(filter: { text?: string; projects: string[]; state: IssueState; limit: number }): Promise<Issue[]>;
  get(key: string): Promise<IssueDetails>;
  create(issue: NewIssue): Promise<{ key: string; url?: string }>;
  comment(key: string, text: string): Promise<{ key: string; url?: string }>;
}

/** An error whose message is safe and useful to show to the model and the user. */
export class ToolError extends Error {}

export function checkProject(project: string, allowed: string[]): string {
  const key = project.trim().toUpperCase();
  if (!allowed.includes(key)) throw new ToolError(`Project ${key} isn't available. ${allowed.length ? `Use one of: ${allowed.join(", ")}` : "This user has no project for this"}`);
  return key;
}

export function checkIssueKey(key: string, allowed: string[]): string {
  const match = /^([A-Z][A-Z0-9_]*)-\d+$/.exec(key.trim().toUpperCase());
  if (!match) throw new ToolError(`"${key}" isn't an issue key like OPS-12`);
  checkProject(match[1], allowed);
  return match[0];
}

export function checkChannel(channel: string, allowed: string[]): string {
  const name = channel.trim().replace(/^#/, "").toLowerCase();
  if (!allowed.includes(name)) {
    throw new ToolError(`Channel #${name} isn't available. ${allowed.length ? `Use one of: ${allowed.map((c) => `#${c}`).join(", ")}` : "This user has no channel for this"}`);
  }
  return name;
}

/** Share of the query's words found in the text, for simple searches. */
export function matchScore(query: string, text: string): number {
  const wanted = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const found = text.toLowerCase();
  return wanted.length ? wanted.filter((w) => found.includes(w)).length / wanted.length : 0;
}

export async function request(service: string, url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(15_000) });
  } catch (e) {
    const late = e instanceof Error && e.name === "TimeoutError";
    const changes = init.method === "POST" ? " If this was a change, it may still have gone through: check before trying again." : "";
    throw new ToolError(`${service} ${late ? "took too long to reply" : "couldn't be reached"}.${changes}`);
  }
}
