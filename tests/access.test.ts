import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { connectTools, type Tools } from "../app/tools.ts";
import { MCP_ENV } from "../mcp/settings.ts";
import { loadPolicy, type Policy, scopeFor, userForEmail, whyNotAllowed } from "../rag/access.ts";
import { Cache } from "../rag/cache.ts";

const policy: Policy = {
  ...loadPolicy(),
  users: { "Lead@kestrelbyte.example": { access: ["all", "leadership"], region: "india" } },
  domains: { "kestrelbyte.example": { access: ["all"], region: null } },
  slack: { "it-help": { read: ["all"], write: ["all"] }, incidents: { read: ["engineering"], write: ["engineering"] } },
  jira: { OPS: { read: ["all"], write: ["engineering"] } },
};
const employee = scopeFor({ name: "e", access: ["all"], region: null }, policy);
const engineer = scopeFor({ name: "d", access: ["all", "engineering"], region: null }, policy);

const folder = mkdtempSync(path.join(tmpdir(), "assistant-test-"));
let tools: Tools;
before(async () => {
  for (const name of MCP_ENV) delete process.env[name];
  process.env.DEMO_FILE = path.join(folder, "demo.json");
  tools = await connectTools(policy);
});
after(async () => {
  await tools.close();
  rmSync(folder, { recursive: true, force: true });
});

const refused = async (name: string, args: Record<string, unknown>) => assert.equal((await tools.call(name, args, employee)).ok, false);

test("people see only their channels", async () => {
  const forEmployee = (await tools.call("slack_list_channels", {}, employee)).text;
  assert.match(forEmployee, /it-help/);
  assert.doesNotMatch(forEmployee, /incidents/);
  assert.match((await tools.call("slack_list_channels", {}, engineer)).text, /incidents/);
});
test("reading and searching a closed channel", async () => {
  await refused("slack_read_channel", { channel: "incidents" });
  const { text } = await tools.call("slack_search_messages", { query: "the" }, employee);
  assert.doesNotMatch(text, /"channel":\s*"incidents"/);
});
test("posting in a closed channel", () => refused("slack_post_message", { channel: "incidents", text: "hi" }));
test("changing a read-only project", async () => {
  assert.equal((await tools.call("jira_get_issue", { key: "OPS-212" }, employee)).ok, true);
  await refused("jira_add_comment", { key: "OPS-212", text: "hi" });
  await refused("jira_create_issue", { project: "OPS", type: "Bug", summary: "x", description: "x" });
  assert.equal((await tools.call("jira_add_comment", { key: "OPS-212", text: "hi" }, engineer)).ok, true);
});
test("a project outside the policy", () => refused("jira_get_issue", { key: "PULSE-88" }));
test("a broken scope gives no access", async () => {
  assert.equal((await tools.call("slack_list_channels", {}, { channels: "all" } as never)).ok, false);
});

test("changes are checked before asking for approval", () => {
  assert.ok(whyNotAllowed({ channel: "#incidents" }, employee));
  assert.ok(whyNotAllowed({ key: "ops-212" }, employee));
  assert.ok(whyNotAllowed({ project: "PULSE" }, engineer));
  assert.equal(whyNotAllowed({ channel: "it-help" }, employee), null);
  assert.equal(whyNotAllowed({ key: "OPS-212" }, engineer), null);
});

test("email addresses map to people", () => {
  assert.deepEqual(userForEmail("LEAD@kestrelbyte.example", policy)?.access, ["all", "leadership"]);
  assert.deepEqual(userForEmail("new@kestrelbyte.example", policy)?.access, ["all"]);
  assert.equal(userForEmail("lead@kestrelbyte.example.evil.com", policy), null);
  assert.equal(userForEmail("someone@gmail.com", policy), null);
});

test("cache forgets the oldest and the expired", () => {
  const cache = new Cache<number>(2, 1);
  cache.set(["a"], 1); cache.set(["b"], 2); cache.get(["a"]); cache.set(["c"], 3);
  assert.deepEqual([cache.get(["a"]), cache.get(["b"]), cache.get(["c"])], [1, undefined, 3]);
  const expired = new Cache<number>(2, -1);
  expired.set(["a"], 1);
  assert.equal(expired.get(["a"]), undefined);
});
