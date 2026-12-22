import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import {
  checkChannel, checkIssueKey, checkProject, type IssueDetails, type Jira, matchScore, type Slack, type SlackMessage,
  ToolError,
} from "./types.ts";

interface Store {
  channels: Record<string, string>;
  messages: SlackMessage[];
  issues: IssueDetails[];
}

const BOT = "Kestrelbyte Assistant";
const PROJECTS = ["OPS", "PULSE"];

const message = (channel: string, author: string, time: string, text: string): SlackMessage => ({ channel, author, time, text });

export function seed(): Store {
  return {
    channels: {
      "announcements": "Company news",
      "ask-finance": "Expenses, cards and purchasing",
      "ask-people": "Leave, payroll and benefits",
      "incidents": "Live incidents and status updates",
      "it-help": "Laptops, accounts and access",
      "product": "Pulse roadmap and releases",
    },
    messages: [
      message("announcements", "Farah Siddiqui", "2026-12-18T09:00:00Z", "Reminder: the Berlin hub is closed from 24 December to 1 January. Bengaluru stays open except on public holidays."),
      message("announcements", "Jonas Weber", "2026-12-19T08:30:00Z", "The deployment freeze starts tomorrow, 20 December, and ends on 2 January. Hotfixes for SEV1 and SEV2 only."),
      message("incidents", "On-call engineer", "2026-12-21T14:05:00Z", "SEV2 declared: alert emails are delayed by up to 20 minutes in the EU region. Tracking in OPS-212."),
      message("incidents", "On-call engineer", "2026-12-21T15:10:00Z", "Cause found: the email queue is backed up after a retry storm. Scaling the workers now."),
      message("incidents", "On-call engineer", "2026-12-21T15:48:00Z", "Alert emails are back to normal. Keeping OPS-212 open for the follow-up fix."),
      message("it-help", "Support Engineer", "2026-12-21T07:20:00Z", "My laptop won't connect to the VPN since this morning's update. Anyone else?"),
      message("it-help", "IT Team", "2026-12-21T07:42:00Z", "Known problem with the VPN client update. Restart the laptop, then sign in again. Tracking in OPS-215."),
      message("ask-finance", "Account Executive", "2026-12-17T10:12:00Z", "When are December expense claims paid out?"),
      message("ask-people", "Backend Engineer", "2026-12-16T11:30:00Z", "When will the 2027 public holiday list be published?"),
      message("product", "Product Manager", "2026-12-18T13:00:00Z", "Early feedback on alert grouping in 4.3 is great. Biggest request: group by service name (PULSE-88)."),
    ],
    issues: [
      {
        key: "OPS-212", type: "Bug", summary: "Alert emails delayed in the EU region", status: "In Progress", priority: "High",
        assignee: "On-call engineer", updated: "2026-12-21T15:50:00Z",
        description: "Alert emails arrived up to 20 minutes late on 21 December. The email queue backed up after a retry storm.",
        comments: [{ author: "On-call engineer", time: "2026-12-21T15:50:00Z", text: "Mitigated by scaling the workers. Still to do: limit retries per customer." }],
      },
      {
        key: "OPS-215", type: "Bug", summary: "VPN client fails after the December update", status: "To Do", priority: "Medium",
        assignee: null, updated: "2026-12-21T07:45:00Z",
        description: "Laptops can't connect to the VPN after the client update. Restarting and signing in again works.", comments: [],
      },
      {
        key: "OPS-198", type: "Task", summary: "Rotate the ingest gateway certificates", status: "Done", priority: "Medium",
        assignee: "Platform Engineer", updated: "2026-12-10T12:00:00Z",
        description: "Yearly certificate rotation for the ingest gateway.", comments: [],
      },
      {
        key: "PULSE-88", type: "Story", summary: "Group alerts by service name", status: "To Do", priority: "Medium",
        assignee: null, updated: "2026-12-18T13:05:00Z",
        description: "Customers want alert grouping by service name, not only by rule.", comments: [],
      },
      {
        key: "PULSE-91", type: "Bug", summary: "Dashboard shows No data after the agent v2 metric rename", status: "In Progress", priority: "High",
        assignee: "Frontend Engineer", updated: "2026-12-20T10:15:00Z",
        description: "Dashboards that use the old metric name show No data. Suggest the new name in the panel editor.", comments: [],
      },
    ],
  };
}

/** Pretend Slack and Jira, saved in one file so that changes survive a restart. */
export function demoWorkspace(file: string): { slack: Slack; jira: Jira } {
  const store: Store = existsSync(file) ? JSON.parse(readFileSync(file, "utf-8")) : seed();
  const save = () => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(store, null, 2), "utf-8");
  };
  const now = () => new Date().toISOString();
  const newest = (a: { time: string }, b: { time: string }) => b.time.localeCompare(a.time);
  const allowed = Object.keys(store.channels);
  const find = (key: string) => {
    const checked = checkIssueKey(key, PROJECTS);
    const issue = store.issues.find((i) => i.key === checked);
    if (!issue) throw new ToolError(`There is no issue ${checked}`);
    return issue;
  };

  return {
    slack: {
      channels: async () => Object.entries(store.channels).map(([name, topic]) => ({ name, topic })),
      async read(channel, limit) {
        const name = checkChannel(channel, allowed);
        return store.messages.filter((m) => m.channel === name).sort(newest).slice(0, limit);
      },
      search: async (query, limit, channels) =>
        store.messages
          .filter((m) => channels.includes(m.channel))
          .map((m) => ({ m, score: matchScore(query, m.text) }))
          .filter(({ score }) => score >= 0.5)
          .sort((a, b) => b.score - a.score || newest(a.m, b.m))
          .slice(0, limit)
          .map(({ m }) => m),
      async post(channel, text) {
        const name = checkChannel(channel, allowed);
        store.messages.push(message(name, BOT, now(), text));
        save();
        return { channel: name };
      },
    },
    jira: {
      projects: PROJECTS,
      async search({ text, projects, state, limit }) {
        return store.issues
          .filter((i) => projects.includes(i.key.split("-")[0]))
          .filter((i) => state === "all" || (i.status === "Done") === (state === "done"))
          .filter((i) => !text || matchScore(text, `${i.key} ${i.summary} ${i.description}`) >= 0.5)
          .sort((a, b) => b.updated.localeCompare(a.updated))
          .slice(0, limit)
          .map(({ description, comments, ...issue }) => issue);
      },
      get: async (key) => find(key),
      async create({ project, type, summary, description, priority }) {
        const prefix = checkProject(project, PROJECTS);
        const numbers = store.issues.filter((i) => i.key.startsWith(`${prefix}-`)).map((i) => Number(i.key.split("-")[1]));
        const key = `${prefix}-${Math.max(0, ...numbers) + 1}`;
        store.issues.push({
          key, type, summary, description, status: "To Do", priority: priority ?? "Medium", assignee: null, updated: now(), comments: [],
        });
        save();
        return { key };
      },
      async comment(key, text) {
        const issue = find(key);
        issue.comments.push({ author: BOT, time: now(), text });
        issue.updated = now();
        save();
        return { key: issue.key };
      },
    },
  };
}
