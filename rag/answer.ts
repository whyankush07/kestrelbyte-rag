/**
 * Step 19: answer from the retrieved chunks, with citations.
 *
 *     node rag/answer.ts "How many days can I carry over?" --as employee_in
 *     node rag/answer.ts "What does KB-4021 mean?" --mode hybrid --show-prompt
 *     node rag/answer.ts "What about India?" --history "How many vacation days do I get in Germany?" --history "28 days."
 */

import { parseArgs } from "node:util";
import { z } from "zod";
import { DEFAULT_MODE } from "./config.ts";
import type { Message } from "./history.ts";
import { askJson } from "./llm.ts";
import { prepare, REFUSALS } from "./prepare.ts";
import { ANSWER_PROMPT } from "./prompts.ts";
import { checkOutput, type Hidden } from "./redact.ts";
import { type Hit, isMode, type Mode, MODES, search } from "./retrieval.ts";
import { loadUsers, type User } from "./users.ts";
import { fail, today } from "./utils.ts";

/** The shape Gemini must reply in, so we never have to guess whether it refused. */
const ModelReply = z.object({
  answered: z.boolean().describe("true only if the sources contain the answer"),
  answer: z.string().describe("the reply shown to the user, with [n] citations"),
});

export interface Answer {
  text: string;
  answered: boolean;
  hidden: Hidden; // personal data removed from the text
  chunks: Hit[];
  cited: number[]; // valid source numbers used in the text
  invalidCitations: number[]; // numbers that match no source
}

/** The numbered sources, as the model reads them. */
export function formatSources(chunks: Hit[], first = 1): string {
  const sources = chunks.map((c, i) => {
    const section = c.headings.join(" > ") || "introduction";
    return (
      `<source number="${first + i}" title="${c.title}" section="${section}" ` +
      `type="${c.doc_type}" updated="${c.last_updated}">\n${c.text}\n</source>`
    );
  });
  return sources.join("\n\n") || "(no sources found)";
}

/** Source numbers used in a text. Accepts [1], [1][2] and [1, 2]. */
export function citations(text: string): number[] {
  const groups = [...text.matchAll(/\[([\d,\s]+)\]/g)].flatMap((m) => m[1].match(/\d+/g) ?? []);
  return [...new Set(groups.map(Number))].sort((a, b) => a - b);
}

export function buildPrompt(question: string, user: User, chunks: Hit[]): string {
  return (
    `Today: ${today()}\n` +
    `User region: ${user.region ?? "unknown"}\n\n` +
    formatSources(chunks) +
    `\n\nQuestion: ${question}`
  );
}

export async function answer(question: string, user: User, mode: Mode = DEFAULT_MODE, chunks?: Hit[]): Promise<Answer> {
  chunks ??= await search(question, user, mode);
  const reply = await askJson("answer", ModelReply, ANSWER_PROMPT, buildPrompt(question, user, chunks));
  const { text, hidden, leaked } = checkOutput(reply.answer.trim());
  const numbers = citations(text);
  const valid = (n: number) => n >= 1 && n <= chunks.length;
  return {
    text,
    answered: reply.answered && !leaked,
    hidden,
    chunks,
    cited: numbers.filter(valid),
    invalidCitations: numbers.filter((n) => !valid(n)),
  };
}

async function main(): Promise<void> {
  const users = loadUsers();
  const usage =
    `usage: node rag/answer.ts "<question>" [--as ${Object.keys(users).join("|")}] ` +
    `[--mode ${MODES.join("|")}] [--show-prompt] [--history "<earlier message>"]...`;
  
  
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      as: { type: "string", default: "employee_any" },
      mode: { type: "string", default: DEFAULT_MODE },
      "show-prompt": { type: "boolean", default: false },
      history: { type: "string", multiple: true, default: [] }, // oldest first: user, assistant, user, ...
      help: { type: "boolean", short: "h", default: false },
    },
  });


  if (values.help) return console.log(usage);
  if (positionals.length !== 1) fail(`expected one question\n${usage}`);

  const { mode } = values;
  if (!isMode(mode)) fail(`--mode must be one of ${MODES.join(", ")}`);
  if (!Object.hasOwn(users, values.as)) fail(`--as must be one of ${Object.keys(users).join(", ")}`);

  const user = users[values.as];

  const history = values.history.map((content, i): Message => ({ role: i % 2 ? "assistant" : "user", content }));
  const { route, question, reason } = await prepare(positionals[0], history);
  
  console.log(`Route: ${route}${reason ? ` (${reason})` : ""}`);
  if (route === "tool_task") return console.log("\nThis needs Slack or Jira. Ask it in the app: node app/server.ts");
  if (route !== "doc_question") return console.log(`\n${REFUSALS[route]}`);
  if (question !== positionals[0]) console.log(`Searching for: ${question}`);

  const chunks = await search(question, user, mode);
  console.log(`Asking as ${user.name} (access: ${user.access.join(", ")}; region: ${user.region ?? "unknown"})\n`);
  chunks.forEach((c, i) => console.log(`  [${i + 1}] ${c.score.toFixed(3)}  ${c.chunk_id}`));
  if (values["show-prompt"]) console.log("\n" + buildPrompt(question, user, chunks));

  const result = await answer(question, user, mode, chunks);
  console.log(`\n${result.text}\n`);
  for (const n of result.cited) console.log(`  [${n}] ${chunks[n - 1].title} (${chunks[n - 1].path})`);
  if (result.invalidCitations.length) {
    console.log(`  Warning: cites sources that don't exist: ${result.invalidCitations.join(", ")}`);
  }
}

if (import.meta.main) await main();
