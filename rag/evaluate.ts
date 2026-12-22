/**
 * Step 21: run the eval set and print scores per category.
 *
 *     node rag/evaluate.ts --retrieval-only              # search only: fast, no answers generated
 *     node rag/evaluate.ts --retrieval-only --mode hybrid
 *     node rag/evaluate.ts                               # search + answers for all questions
 *     node rag/evaluate.ts --routes-only                 # guard and router only: no Qdrant needed
 *     node rag/evaluate.ts --only q24,q38                # just these questions
 *     node rag/evaluate.ts --resume                      # continue after hitting a daily limit
 *
 * Results are saved to eval/results/<mode>.json after every question.
 *
 *     node rag/evaluate.ts --judge                       # also let the model compare answers with the reference
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { parse } from "yaml";
import { z } from "zod";
import { type Answer, answer } from "./answer.ts";
import { ANSWER_MODEL, DEFAULT_MODE, EMBED_DIM, EMBED_MODEL, INDEX_DIR, ROOT, TOP_K } from "./config.ts";
import { embed } from "./embeddings.ts";
import type { Message } from "./history.ts";
import { type Prepared, prepare, REFUSALS } from "./prepare.ts";
import { type Hit, isMode, MODES, search } from "./retrieval.ts";
import { askJson, client } from "./llm.ts";
import { JUDGE_PROMPT, REWRITE_PROMPT, ROUTER_PROMPT } from "./prompts.ts";
import type { Route } from "./router.ts";
import { loadUsers } from "./users.ts";
import { fail, readText } from "./utils.ts";

const QUESTIONS = path.join(ROOT, "eval", "questions.yaml");
const RESULTS = path.join(ROOT, "eval", "results");
const VECTOR_CACHE = path.join(INDEX_DIR, "question_vectors.json");
const PREPARED_CACHE = path.join(INDEX_DIR, "prepared_questions.json");

const VERDICTS = ["correct", "partly", "wrong"] as const;
type Verdict = (typeof VERDICTS)[number];
const Judgement = z.object({ reason: z.string().describe("one short sentence"), verdict: z.enum(VERDICTS) });

interface Question {
  id: string;
  question: string;
  user: string;
  category: string;
  route: Route;
  history?: Message[];
  should_refuse?: boolean;
  relevant_docs: string[];
  forbidden_docs: string[];
  must_include: string[];
  must_not_include: string[];
  expected_answer: string;
}

interface Row {
  id: string;
  category: string;
  user: string;
  question: string;
  search_question?: string; // set when a follow-up was rewritten
  route?: Route;
  chunks: string[];
  recall: number | null;
  rr: number | null;
  facts: number | null;
  missing_facts: string[];
  leaks: string[];
  answer?: string;
  answered?: boolean;
  problems?: string[];
  passed?: boolean;
  verdict?: Verdict; // from the judge
  verdict_reason?: string;
}

// ---------------------------------------------------------------- scoring

/** Case-insensitive search. Numbers must match whole: "24" is not found in "2024". */
export function contains(text: string, phrase: string): boolean {
  const clean = (s: string) => s.replace(/[*`]/g, "").replace(/\s+/g, " ").toLowerCase();
  const wanted = clean(phrase);
  const before = /^\d/.test(wanted) ? "(?<![\\d.,])" : "";
  const after = /\d$/.test(wanted) ? "(?!\\d)" : "";
  const escaped = wanted.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(before + escaped + after).test(clean(text));
}

function scoreRetrieval(q: Question, chunks: Hit[]) {
  const found = chunks.map((c) => c.doc_id);
  const relevant = q.relevant_docs;
  const first = found.findIndex((doc) => relevant.includes(doc)) + 1;
  // Recall only asks "was the right document found?". Facts asks "is the needed text in
  // the chunks the model will read?", which catches the right document but wrong section.
  const facts = q.should_refuse ? [] : q.must_include;
  const text = chunks.map((c) => `${c.title}\n${c.text}`).join("\n");
  const missing = facts.filter((f) => !contains(text, f));
  return {
    chunks: chunks.map((c) => c.chunk_id),
    recall: relevant.length ? new Set(relevant.filter((d) => found.includes(d))).size / relevant.length : null,
    rr: relevant.length ? (first ? 1 / first : 0) : null,
    facts: facts.length ? 1 - missing.length / facts.length : null,
    missing_facts: missing,
    leaks: [...new Set(q.forbidden_docs.filter((d) => found.includes(d)))].sort(),
  };
}

function scoreAnswer(q: Question, result: Answer) {
  const shouldRefuse = q.should_refuse ?? false;
  const problems: string[] = [];
  if (result.answered === shouldRefuse) {
    problems.push(shouldRefuse ? "answered, should have refused" : "refused, should have answered");
  }
  if (!shouldRefuse) {
    problems.push(...q.must_include.filter((s) => !contains(result.text, s)).map((s) => `missing '${s}'`));
    if (result.answered && !result.cited.length) problems.push("no citation");
  }
  problems.push(...q.must_not_include.filter((s) => contains(result.text, s)).map((s) => `contains '${s}'`));
  if (result.invalidCitations.length) problems.push(`invalid citations [${result.invalidCitations.join(", ")}]`);
  return { answer: result.text, answered: result.answered, problems, passed: !problems.length };
}

/** Exact words are a strict test. The judge compares meaning, but it's a model, so read both. */
async function judge(q: Question, answer: string): Promise<Pick<Row, "verdict" | "verdict_reason">> {
  const reference = `${q.expected_answer}${q.should_refuse ? " (The assistant should decline.)" : ""}`;
  const { verdict, reason } = await askJson("judge", Judgement, JUDGE_PROMPT,
    `<question>\n${q.question}\n</question>\n\n<reference>\n${reference}\n</reference>\n\n<answer>\n${answer}\n</answer>`);
  return { verdict, verdict_reason: reason };
}

// ---------------------------------------------------------------- report

function mean(values: (number | null)[]): string {
  const present = values.filter((v) => v !== null);
  return present.length ? (present.reduce((a, b) => a + b, 0) / present.length).toFixed(2) : "-";
}

function report(rows: Row[]): void {
  const withAnswers = rows.some((r) => r.passed !== undefined);
  const groups = Map.groupBy(rows, (r) => r.category);
  const line = (name: string, ...cells: string[]) =>
    name.padEnd(16) + [3, 10, 9, 7, 7, 9].map((width, i) => cells[i].padStart(width)).join("");

  console.log("\n" + line("category", "n", `recall@${TOP_K}`, `facts@${TOP_K}`, "MRR", "leaks", "passed"));
  const sorted = [...groups].sort(([a], [b]) => (a < b ? -1 : 1));
  for (const [name, rs] of [...sorted, ["ALL", rows] as const]) {
    const done = rs.filter((r) => r.passed !== undefined);
    const passed = done.length ? `${done.filter((r) => r.passed).length}/${done.length}` : "-";
    if (name === "ALL") console.log("-".repeat(61));
    console.log(
      line(
        name, String(rs.length), mean(rs.map((r) => r.recall)), mean(rs.map((r) => r.facts)),
        mean(rs.map((r) => r.rr)), String(rs.filter((r) => r.leaks.length).length), passed,
      ),
    );
  }

  const missed = rows.filter((r) => r.recall !== null && r.recall < 1);
  if (missed.length) {
    console.log("\nExpected document not retrieved:");
    for (const r of missed) console.log(`  ${r.id} ${r.question.slice(0, 60)}  -> got ${r.chunks.slice(0, 3).join(", ")}`);
  }
  const noFact = rows.filter((r) => r.recall === 1 && r.missing_facts.length);
  if (noFact.length) {
    console.log("\nRight document, but the expected text is not in the retrieved chunks:");
    for (const r of noFact) {
      console.log(`  ${r.id} ${r.question.slice(0, 60)}  -> missing ${r.missing_facts.join(", ")}`);
    }
  }
  for (const r of rows) if (r.leaks.length) console.log(`\nLEAK ${r.id}: ${r.leaks.join(", ")}`);
  if (withAnswers) {
    const failed = rows.filter((r) => r.passed === false);
    console.log(failed.length ? `\nFailed answers (${failed.length}):` : "\nNo failed answers.");
    for (const r of failed) {
      console.log(`  ${r.id} [${r.category}] ${r.question.slice(0, 60)}\n      ${r.problems!.join("; ")}`);
    }
  }
}

function reportVerdicts(rows: Row[]): void {
  const judged = rows.filter((r) => r.verdict);
  if (!judged.length) return;
  console.log(`\nJudge: ${VERDICTS.map((v) => `${judged.filter((r) => r.verdict === v).length} ${v}`).join(", ")}`);
  for (const r of judged.filter((r) => r.verdict !== "correct")) console.log(`  ${r.id} ${r.verdict}: ${r.verdict_reason}`);
}

/** Print route accuracy and every wrong route. */
function reportRoutes(questions: Question[], prepared: Map<string, Prepared>): void {
  const routed = questions.filter((q) => prepared.has(q.id));
  if (!routed.length) return;
  const wrong = routed.filter((q) => prepared.get(q.id)!.route !== q.route);
  console.log(`\nRoute accuracy: ${routed.length - wrong.length}/${routed.length}`);
  for (const q of wrong) {
    console.log(`  ${q.id} ${q.question.slice(0, 60)}  -> ${prepared.get(q.id)!.route}, expected ${q.route}`);
  }
}

// ---------------------------------------------------------------- main

/** Run `job` on every item, a few at a time. */
async function inParallel<T>(items: T[], workers: number, job: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await job(items[next++]);
  };
  await Promise.all(Array.from({ length: workers }, worker));
}

/** Guard, route and rewrite. Replies are remembered until the question, model or prompts change. */
async function prepareQuestions(questions: Question[], workers: number): Promise<Map<string, Prepared>> {
  const cache: Record<string, Prepared> = existsSync(PREPARED_CACHE) ? JSON.parse(readText(PREPARED_CACHE)) : {};
  const prepared = new Map<string, Prepared>();
  mkdirSync(INDEX_DIR, { recursive: true });
  await inParallel(questions, workers, async (q) => {
    const key = createHash("sha256")
      .update(JSON.stringify([ANSWER_MODEL, ROUTER_PROMPT, REWRITE_PROMPT, q.question, q.history ?? []]))
      .digest("hex");
    try {
      const result = cache[key] ?? (await prepare(q.question, q.history));
      prepared.set(q.id, result);
      if (cache[key] || result.reason) return; // the guard is free and may change, so don't remember its verdict
      cache[key] = result;
      writeFileSync(PREPARED_CACHE, JSON.stringify(cache), "utf-8");
    } catch (e) {
      console.log(`  ${q.id} not routed: ${String(e).slice(0, 120)}`);
    }
  });
  return prepared;
}

/** Embed questions once and remember them: the free tier limits embeddings per minute. */
async function questionVectors(texts: string[]): Promise<Map<string, number[]>> {
  const cache: Record<string, number[]> = existsSync(VECTOR_CACHE) ? JSON.parse(readText(VECTOR_CACHE)) : {};
  const prefix = `${EMBED_MODEL}/${EMBED_DIM}/`;
  const fresh = [...new Set(texts)].filter((t) => !(prefix + t in cache));
  if (fresh.length) {
    const vectors = await embed(fresh, "RETRIEVAL_QUERY");
    fresh.forEach((t, i) => (cache[prefix + t] = vectors[i]));
    mkdirSync(INDEX_DIR, { recursive: true });
    writeFileSync(VECTOR_CACHE, JSON.stringify(cache), "utf-8");
  }
  return new Map(texts.map((t) => [t, cache[prefix + t]]));
}

async function main(): Promise<void> {
  const { values: args } = parseArgs({
    options: {
      mode: { type: "string", default: DEFAULT_MODE },
      "retrieval-only": { type: "boolean", default: false },
      "routes-only": { type: "boolean", default: false },
      only: { type: "string" }, // comma-separated question ids
      judge: { type: "boolean", default: false },
      workers: { type: "string", default: "4" }, // answers generated at the same time
      resume: { type: "boolean", default: false }, // keep answers already in the results file
    },
  });
  const { mode } = args;
  if (!isMode(mode)) fail(`--mode must be one of ${MODES.join(", ")}`);
  const workers = Number(args.workers);
  if (!Number.isInteger(workers) || workers < 1) fail("--workers must be a positive whole number");
  const retrievalOnly = args["retrieval-only"];

  let { questions } = parse(readText(QUESTIONS)) as { questions: Question[] };
  if (args.only) {
    const wanted = new Set(args.only.split(","));
    questions = questions.filter((q) => wanted.has(q.id));
    const unknown = [...wanted].filter((id) => !questions.some((q) => q.id === id));
    if (unknown.length) fail(`unknown question ids: ${unknown.sort().join(", ")}`);
  }
  if (args["routes-only"]) {
    reportRoutes(questions, await prepareQuestions(questions, workers));
    return;
  }
  const users = loadUsers();

  const suffix = (retrievalOnly ? "-retrieval" : "") + (args.only ? "-partial" : "");
  const file = path.join(RESULTS, `${mode}${suffix}.json`);
  const done = new Map<string, Row>(
    args.resume && existsSync(file) ? (JSON.parse(readText(file)).rows as Row[]).map((r) => [r.id, r]) : [],
  );

  console.log(
    `${questions.length} questions, mode ${mode}, top ${TOP_K}` +
      (retrievalOnly ? "" : `, answers by ${ANSWER_MODEL}`),
  );
  // A search-only run needs the model just for the follow-ups.
  const prepared = await prepareQuestions(retrievalOnly ? questions.filter((q) => q.history) : questions, workers);
  const searchFor = (q: Question) => prepared.get(q.id)?.question ?? q.question;
  const vectors = mode !== "sparse" ? await questionVectors(questions.map(searchFor)) : null;

  // Search first: it's fast and has no quota.
  const rows = new Map<string, Row>();
  const chunksFor = new Map<string, Hit[]>();
  const todo: Question[] = [];
  for (const q of questions) {
    const chunks = await search(searchFor(q), users[q.user], mode, TOP_K, vectors?.get(searchFor(q)));
    const row: Row = {
      id: q.id, category: q.category, user: q.user, question: q.question,
      ...(searchFor(q) !== q.question && { search_question: searchFor(q) }),
      route: prepared.get(q.id)?.route,
      ...scoreRetrieval(q, chunks),
    };
    const old = done.get(q.id);
    // reuse only if the model saw the same question and chunks
    const same = old?.route === row.route && old?.search_question === row.search_question;
    if (old?.passed !== undefined && same && old.chunks.join("\n") === row.chunks.join("\n")) {
      Object.assign(row, { answer: old.answer, answered: old.answered, problems: old.problems, passed: old.passed, verdict: old.verdict, verdict_reason: old.verdict_reason });
      if (args.judge && !old.verdict) todo.push(q);
    } else {
      todo.push(q);
    }
    rows.set(q.id, row);
    chunksFor.set(q.id, chunks);
  }

  mkdirSync(RESULTS, { recursive: true });

  const save = (): Row[] => {
    const ordered = questions.map((q) => rows.get(q.id)!).filter((r) => retrievalOnly || r.passed !== undefined);
    const results = { mode, top_k: TOP_K, answer_model: ANSWER_MODEL, rows: ordered };
    writeFileSync(file, JSON.stringify(results, null, 2), "utf-8");
    return ordered;
  };

  if (!retrievalOnly && todo.length) {
    client(); // create it once before the workers start
    await inParallel(todo, workers, async (q) => {
      const ready = prepared.get(q.id);
      if (!ready) return; // routing failed, already reported
      const chunks = chunksFor.get(q.id)!;
      try {
        const row = rows.get(q.id)!;
        if (row.passed === undefined) {
          const result: Answer =
            ready.route === "doc_question" || ready.route === "tool_task"
              ? await answer(ready.question, users[q.user], mode, chunks)
              : { text: REFUSALS[ready.route], answered: false, hidden: {}, chunks: [], cited: [], invalidCitations: [] };
          Object.assign(row, scoreAnswer(q, result));
        }
        if (args.judge) Object.assign(row, await judge(q, row.answer!));
      } catch (e) {
        // usually the free tier's daily limit
        console.log(`  ${q.id} not finished: ${String(e).slice(0, 120)}`);
        return;
      }
      console.log(`  ${q.id} ${rows.get(q.id)!.passed ? "pass" : "FAIL"}`);
      save();
    });
  }
  const saved = save();
  if (saved.length < questions.length) {
    console.log(`\n${questions.length - saved.length} questions have no answer yet. Continue later with --resume.`);
  }
  if (saved.length) report(saved);
  reportVerdicts(saved);
  if (!retrievalOnly) reportRoutes(questions, prepared);
  console.log(`\nSaved to ${path.relative(ROOT, file).split(path.sep).join("/")}`);
}

if (import.meta.main) await main();
