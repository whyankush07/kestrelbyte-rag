import { slackSettings } from "./settings.ts";
import { checkChannel, matchScore, request, type Slack, type SlackMessage, ToolError } from "./types.ts";

type Settings = NonNullable<ReturnType<typeof slackSettings>>;
type Reply = { ok: boolean; error?: string } & Record<string, any>;

const SEARCH_DEPTH = 200; // messages read per channel when searching

export function realSlack({ token, channels: allowed }: Settings): Slack {
  async function api(method: string, params: Record<string, string>, post = false): Promise<Reply> {
    const url = `https://slack.com/api/${method}`;
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (post) headers["Content-Type"] = "application/json; charset=utf-8";
    const response = await request(
      "Slack",
      post ? url : `${url}?${new URLSearchParams(params)}`,
      post ? { method: "POST", headers, body: JSON.stringify(params) } : { headers },
    );
    if (response.status === 429) throw new ToolError("Slack is limiting requests. Try again in a minute.");
    if (!response.ok) throw new ToolError(`Slack returned ${response.status}`);
    const reply = (await response.json()) as Reply;
    if (!reply.ok) {
      const hint = reply.error === "not_in_channel" ? " (invite the bot to the channel first)" : "";
      throw new ToolError(`Slack refused: ${reply.error}${hint}`);
    }
    return reply;
  }

  let found: Promise<Map<string, { id: string; topic: string }>> | undefined;
  const directory = () => (found ??= loadDirectory().catch((e) => { found = undefined; throw e; }));
  async function loadDirectory() {
    const channels = new Map<string, { id: string; topic: string }>();
    let cursor = "";
    do {
      const page = await api("conversations.list", { limit: "200", exclude_archived: "true", cursor });
      for (const c of page.channels) {
        if (allowed.includes(c.name)) channels.set(c.name, { id: c.id, topic: c.topic?.value ?? "" });
      }
      cursor = page.response_metadata?.next_cursor ?? "";
    } while (cursor && channels.size < allowed.length);
    return channels;
  }
  async function resolve(channel: string) {
    const name = checkChannel(channel, allowed);
    const entry = (await directory()).get(name);
    if (!entry) throw new ToolError(`Slack has no public channel #${name}`);
    return { name, id: entry.id };
  }

  const names = new Map<string, Promise<string>>();
  function author(message: Record<string, any>): Promise<string> {
    if (!message.user) return Promise.resolve(message.username ?? "bot");
    if (!names.has(message.user)) {
      names.set(message.user, api("users.info", { user: message.user })
        .then((r) => r.user.profile?.display_name || r.user.real_name || message.user)
        .catch(() => message.user));
    }
    return names.get(message.user)!;
  }

  async function read(channel: string, limit: number): Promise<SlackMessage[]> {
    const { name, id } = await resolve(channel);
    const { messages } = await api("conversations.history", { channel: id, limit: String(limit) });
    return Promise.all(messages.map(async (m: Record<string, any>) => ({
      channel: name,
      author: await author(m),
      time: new Date(Number(m.ts) * 1000).toISOString(),
      text: m.text ?? "",
    })));
  }

  return {
    channels: async () => [...await directory()].map(([name, { topic }]) => ({ name, topic })),
    read,
    async search(query, limit, channels) {
      // Slack's own search needs a user token, so look through the recent messages instead
      const all: SlackMessage[] = [];
      for (const name of (await directory()).keys()) if (channels.includes(name)) all.push(...await read(name, SEARCH_DEPTH));
      return all
        .map((m) => ({ m, score: matchScore(query, m.text) }))
        .filter(({ score }) => score >= 0.5)
        .sort((a, b) => b.score - a.score || b.m.time.localeCompare(a.m.time))
        .slice(0, limit)
        .map(({ m }) => m);
    },
    async post(channel, text) {
      const { name, id } = await resolve(channel);
      // escaped, so text like <!channel> can't notify everyone
      const safe = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const { ts } = await api("chat.postMessage", { channel: id, text: safe }, true);
      const link = await api("chat.getPermalink", { channel: id, message_ts: ts }).catch(() => null);
      return { channel: name, url: link?.permalink };
    },
  };
}
