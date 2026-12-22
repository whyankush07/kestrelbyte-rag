/**
 * Summarise what the app recorded in logs/.
 *
 *     node app/report.ts            the last 7 days
 *     node app/report.ts --days 1
 */

import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { LOG_DIR } from "../rag/config.ts";
import type { Trace } from "../rag/trace.ts";
import { readText } from "../rag/utils.ts";

const { values } = parseArgs({ options: { days: { type: "string", default: "7" } } });
const since = new Date(Date.now() - Number(values.days) * 86_400_000).toISOString();

function read<T extends { time: string }>(file: string): T[] {
  const full = path.join(LOG_DIR, file);
  if (!existsSync(full)) return [];
  return readText(full).split("\n").flatMap((line) => {
    try {
      return [JSON.parse(line) as T];
    } catch {
      return []; // blank, or cut off when the app was stopped
    }
  }).filter((entry) => entry.time >= since);
}

const files = existsSync(LOG_DIR) ? readdirSync(LOG_DIR).filter((f) => f.startsWith("traces-")) : [];
const traces = files.flatMap((f) => read<Trace>(f));
if (!traces.length) {
  console.log(`Nothing recorded in the last ${values.days} days.`);
  process.exit();
}

const percentile = (numbers: number[], p: number) => numbers.toSorted((a, b) => a - b)[Math.ceil(numbers.length * p) - 1] ?? 0;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)}s`;
const count = (names: string[]) => Object.entries(Object.groupBy(names, (n) => n)).map(([n, all]) => `${n} ${all!.length}`).join(", ") || "none";
const times = (all: { ms: number }[]) => `half within ${seconds(percentile(all.map((t) => t.ms), 0.5))}, 95% within ${seconds(percentile(all.map((t) => t.ms), 0.95))}`;

const messages = traces.filter((t) => t.kind === "message");
const spans = traces.flatMap((t) => t.spans);
const docs = messages.filter((t) => t.route === "doc_question" && !t.error);
const sum = (name: string) => spans.reduce((total, s) => total + Number(s[name] ?? 0), 0);
const hidden = traces.flatMap((t) => [t.hiddenInMessage, t.hiddenInAnswer, ...t.spans.map((s) => s.hidden)])
  .flatMap((h) => Object.entries((h ?? {}) as Record<string, number>)).flatMap(([kind, n]) => Array<string>(n).fill(kind));
const feedback = read<{ time: string; helpful: boolean }>("feedback.jsonl");

console.log(`Last ${values.days} days: ${messages.length} messages, ${traces.length - messages.length} approval decisions\n`);
console.log(`Routes       ${count(messages.map((t) => String(t.route ?? "failed before routing")))}`);
console.log(`Time         ${times(traces)}`);
console.log(`Answered     ${docs.filter((t) => t.answered || t.answerCached).length} of ${docs.length} document questions, ${docs.filter((t) => t.answerCached).length} from the cache`);
console.log(`Tokens       ${sum("tokensIn")} in, ${sum("tokensOut")} out`);
console.log(`Waiting      ${sum("retries")} retries, ${sum("waited")}s because Gemini was busy`);
console.log(`Errors       ${count(traces.flatMap((t) => (t.error ? [t.error] : [])))}`);
console.log(`Hidden data  ${count(hidden)}`);
console.log(`Leaks caught ${traces.filter((t) => t.leaked).length}`);
console.log(`Feedback     ${feedback.filter((f) => f.helpful).length} helpful, ${feedback.filter((f) => !f.helpful).length} not helpful`);

console.log("\nSteps");
for (const [name, all] of Object.entries(Object.groupBy(spans, (s) => s.name)).sort(([, a], [, b]) => b!.length - a!.length)) {
  console.log(`  ${name.padEnd(28)} ${String(all!.length).padStart(4)}  ${times(all!)}`);
}
