import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { ANSWER_MODEL, LOG_DIR } from "./config.ts";
import { PROMPT_VERSION } from "./prompts.ts";
import { today } from "./utils.ts";

const KEEP_DAYS = 30;

export interface Span {
  name: string;
  start: number; // ms since the trace began
  ms: number;
  error?: string;
  [detail: string]: unknown;
}

export interface Trace {
  type: "trace";
  id: string;
  time: string;
  kind: string;
  model: string;
  prompts: string;
  ms: number;
  error?: string;
  spans: Span[];
  [detail: string]: unknown;
}

interface Active {
  trace: Trace;
  began: number;
  onWait?: (seconds: number) => void;
}

const active = new AsyncLocalStorage<Active>();

/** Logs hold timings, routes and counts. Set TRACE_CONTENT=true to also keep the (redacted) texts. */
export const tracesContent = () => process.env.TRACE_CONTENT === "true";

export function writeLog(file: string, entry: object): void {
  if (process.env.LOGS === "off") return;
  try {
    mkdirSync(LOG_DIR, { recursive: true });
    appendFileSync(path.join(LOG_DIR, file), `${JSON.stringify(entry)}\n`, "utf-8");
  } catch (e) {
    console.error("couldn't write the log:", e); // never let logging break an answer
  }
}

/** Record everything that happens inside `job` as one trace. */
export async function traced<T>(kind: string, details: object, job: (id: string) => Promise<T>, onWait?: Active["onWait"]): Promise<T> {
  const began = performance.now();
  const trace: Trace = {
    type: "trace", id: randomUUID(), time: new Date().toISOString(), kind, model: ANSWER_MODEL, prompts: PROMPT_VERSION,
    ...details, ms: 0, spans: [],
  };
  try {
    return await active.run({ trace, began, onWait }, () => job(trace.id));
  } catch (e) {
    trace.error = errorName(e);
    throw e;
  } finally {
    trace.ms = Math.round(performance.now() - began);
    writeLog(`traces-${today()}.jsonl`, trace);
  }
}

/** Time one step. The job can add details, such as token counts. */
export async function span<T>(name: string, job: (details: Record<string, unknown>) => Promise<T>): Promise<T> {
  const current = active.getStore();
  if (!current) return job({});
  const start = performance.now();
  const entry: Span = { name, start: Math.round(start - current.began), ms: 0 };
  current.trace.spans.push(entry);
  const details: Record<string, unknown> = {};
  try {
    return await job(details);
  } catch (e) {
    entry.error = errorName(e);
    throw e;
  } finally {
    entry.ms = Math.round(performance.now() - start);
    Object.assign(entry, details);
  }
}

/** Add details to the current trace. */
export function annotate(details: object): void {
  const current = active.getStore();
  if (current) Object.assign(current.trace, details);
}

export function reportWait(seconds: number): void {
  active.getStore()?.onWait?.(seconds);
}

// messages can contain user text, so only the kind of error is kept
function errorName(e: unknown): string {
  const { name, status } = e as { name?: string; status?: number };
  return [name ?? "Error", status].filter(Boolean).join(" ");
}

export function deleteOldTraces(): void {
  const oldest = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
  try {
    for (const file of readdirSync(LOG_DIR)) {
      const day = /^traces-(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(file)?.[1];
      if (day && day < oldest) rmSync(path.join(LOG_DIR, file));
    }
  } catch {
    // no logs yet
  }
}
