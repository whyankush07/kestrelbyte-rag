import { jiraSettings } from "./settings.ts";
import { checkIssueKey, checkProject, type Issue, type Jira, request, ToolError } from "./types.ts";

type Settings = NonNullable<ReturnType<typeof jiraSettings>>;
type Json = Record<string, any>;

const FIELDS = ["summary", "status", "priority", "assignee", "issuetype", "updated"];

/** Jira stores rich text as a tree (Atlassian Document Format). */
export function toDocument(text: string): Json {
  const paragraphs = text.split(/\n{2,}/).map((p) => ({
    type: "paragraph",
    content: p.split("\n").flatMap((line, i) => [
      ...(i ? [{ type: "hardBreak" }] : []),
      ...(line ? [{ type: "text", text: line }] : []),
    ]),
  }));
  return { type: "doc", version: 1, content: paragraphs };
}

export function fromDocument(node: Json | null | undefined): string {
  if (!node) return "";
  if (node.type === "text") return node.text;
  if (node.type === "hardBreak") return "\n";
  if (node.type === "mention") return node.attrs?.text ?? "";
  const inner = (node.content ?? []).map(fromDocument).join("");
  return ["paragraph", "heading", "listItem", "codeBlock"].includes(node.type) ? `${inner.trimEnd()}\n` : inner;
}

const quote = (value: string) => `"${value.replace(/["\\]/g, "\\$&")}"`;

export function buildJql(projects: string[], text: string | undefined, state: string): string {
  const parts = [`project in (${projects.map(quote).join(", ")})`];
  // words only: JQL's text search has its own operators
  const words = (text?.match(/[\p{L}\p{N}]+/gu) ?? []).join(" ");
  if (words) parts.push(`text ~ ${quote(words)}`);
  if (state === "open") parts.push("statusCategory != Done");
  if (state === "done") parts.push("statusCategory = Done");
  return `${parts.join(" AND ")} ORDER BY updated DESC`;
}

export function realJira({ baseUrl, email, token, projects }: Settings): Jira {
  const auth = `Basic ${Buffer.from(`${email}:${token}`).toString("base64")}`;

  async function api(path: string, body?: Json): Promise<Json> {
    const response = await request("Jira", `${baseUrl}/rest/api/3/${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: auth, Accept: "application/json", "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
    });
    if (response.ok) return response.json() as Promise<Json>;
    if (response.status === 401) throw new ToolError("Jira rejected the login: check JIRA_EMAIL and JIRA_API_TOKEN");
    if (response.status === 404) throw new ToolError("Jira can't find that, or the account may not see it");
    const details = (await response.json().catch(() => ({}))) as Json;
    const reasons = [...(details.errorMessages ?? []), ...Object.values(details.errors ?? {})].join("; ");
    throw new ToolError(`Jira returned ${response.status}${reasons ? `: ${reasons}` : ""}`);
  }

  const link = (key: string) => `${baseUrl}/browse/${key}`;
  const toIssue = ({ key, fields: f }: Json): Issue => ({
    key,
    type: f.issuetype?.name ?? "",
    summary: f.summary,
    status: f.status?.name ?? "",
    priority: f.priority?.name ?? null,
    assignee: f.assignee?.displayName ?? null,
    updated: f.updated,
    url: link(key),
  });

  return {
    projects,
    async search({ text, projects: within, state, limit }) {
      const jql = buildJql(within.map((p) => checkProject(p, projects)), text, state);
      if (!within.length) return [];
      const { issues } = await api("search/jql", { jql, maxResults: limit, fields: FIELDS });
      return issues.map(toIssue);
    },
    async get(key) {
      const query = new URLSearchParams({ fields: [...FIELDS, "description", "comment"].join(",") });
      const issue = await api(`issue/${checkIssueKey(key, projects)}?${query}`);
      checkIssueKey(issue.key, projects); // an old key can lead to an issue that moved elsewhere
      return {
        ...toIssue(issue),
        description: fromDocument(issue.fields.description).trim(),
        comments: (issue.fields.comment?.comments ?? []).slice(-10).map((c: Json) => ({
          author: c.author?.displayName ?? "", time: c.created, text: fromDocument(c.body).trim(),
        })),
      };
    },
    async create({ project, type, summary, description, priority }) {
      const { key } = await api("issue", {
        fields: {
          project: { key: checkProject(project, projects) },
          issuetype: { name: type },
          summary,
          description: toDocument(description),
          ...(priority && { priority: { name: priority } }),
        },
      });
      return { key, url: link(key) };
    },
    async comment(key, text) {
      const checked = checkIssueKey(key, projects);
      await api(`issue/${checked}/comment`, { body: toDocument(text) });
      return { key: checked, url: link(checked) };
    },
  };
}
