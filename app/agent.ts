import { randomUUID } from "node:crypto";
import type { Content, Part } from "@google/genai";
import { type Policy, scopeFor, whyNotAllowed } from "../rag/access.ts";
import { answer, citations, formatSources } from "../rag/answer.ts";
import { Cache } from "../rag/cache.ts";
import { ANSWER_MODEL, DEFAULT_MODE } from "../rag/config.ts";
import type { Message } from "../rag/history.ts";
import { indexVersion } from "../rag/index.ts";
import { generate } from "../rag/llm.ts";
import { prepare, REFUSALS } from "../rag/prepare.ts";
import { AGENT_PROMPT, PROMPT_VERSION } from "../rag/prompts.ts";
import { checkOutput, type Hidden, redactAll } from "../rag/redact.ts";
import { type Hit, search } from "../rag/retrieval.ts";
import type { Route } from "../rag/router.ts";
import { annotate, traced, tracesContent, writeLog } from "../rag/trace.ts";
import type { User } from "../rag/users.ts";
import { today } from "../rag/utils.ts";
import type { Tools } from "./tools.ts";

const MAX_STEPS = 8; // model calls per message
const DOC_SEARCH = "search_company_docs";

export interface Action {
  name: string;
  title: string;
  args: Record<string, unknown>;
}

export interface Source {
  number: number;
  title: string;
  section: string;
  path: string;
  text: string;
}

/** What the app shows while a message is handled. */
export type Event =
  | { type: "route"; route: Route }
  | { type: "hidden"; hidden: Hidden } // personal data removed from the message
  | { type: "waiting"; seconds: number }
  | { type: "rewritten"; question: string }
  | { type: "tool"; id: string; name: string; title: string; args: Record<string, unknown>; state: "running" | "done" | "failed"; detail?: string }
  | { type: "approval"; id: string; actions: Action[]; restricted: string[] } // restricted documents this chat has read
  | { type: "answer"; id: string; text: string; sources: Source[]; cached?: boolean };

export type Emit = (event: Event) => void;

/** The connected tools, and the rules for who may use them. */
export interface Workspace {
  tools: Tools;
  policy: Policy;
}

/** A change waiting for the user: everything needed to continue once they decide. */
interface Pending {
  id: string;
  contents: Content[];
  responses: (Part | null)[]; // null where an action still has to run
  actions: Action[];
  hits: Hit[];
  performed: string[];
  stepsLeft: number;
}

export interface Session {
  user: User;
  history: Message[];
  restricted: Set<string>; // titles of restricted documents found in this chat
  answers: Set<string>; // ids of the answers in this chat, for feedback
  pending?: Pending;
}

export const newSession = (user: User): Session => ({ user, history: [], restricted: new Set(), answers: new Set() });

/** Finished document answers. The key holds everything an answer depends on, including who may see what. */
const answers = new Cache<{ text: string; hits: Hit[] }>(500, 60);
const answerKey = (question: string, user: User) => [
  question, [...user.access].sort(), user.region, today(), indexVersion(), ANSWER_MODEL, PROMPT_VERSION, DEFAULT_MODE,
];

type Run = Pick<Pending, "contents" | "hits" | "performed" | "stepsLeft">;

const toSource = (hit: Hit, number: number): Source => ({
  number, title: hit.title, section: hit.headings.join(" > "), path: hit.path, text: hit.text,
});

function finish(session: Session, id: string, emit: Emit, written: string, hits: Hit[] = [], cached = false): void {
  const { text, hidden, leaked } = checkOutput(written);
  if (Object.keys(hidden).length) annotate({ hiddenInAnswer: hidden });
  if (leaked) annotate({ leaked });
  if (tracesContent()) annotate({ answer: text });
  session.history.push({ role: "assistant", content: text });
  session.answers.add(id);
  const sources = citations(text).filter((n) => n >= 1 && n <= hits.length).map((n) => toSource(hits[n - 1], n));
  emit({ type: "answer", id, text, sources, ...(cached && { cached }) });
}

const waiting = (emit: Emit) => (seconds: number) => emit({ type: "waiting", seconds });
const groups = ({ user }: Session) => ({ access: user.access, region: user.region }); // no names in traces

/** Handle one message: decide what it needs, then answer it, or stop for approval. */
export function handleMessage(session: Session, input: string, workspace: Workspace, emit: Emit): Promise<void> {
  return traced("message", groups(session), async (id) => {
    if (session.pending) {
      session.history.push({ role: "assistant", content: "(The proposed change was not made: the user moved on.)" });
      session.pending = undefined;
    }
    const earlier = [...session.history];
    const { route, message, question, hidden, reason } = await prepare(input, earlier);
    annotate({ route, ...(reason && { blocked: reason }) });
    if (tracesContent()) annotate({ question });
    if (Object.keys(hidden).length) {
      annotate({ hiddenInMessage: hidden });
      emit({ type: "hidden", hidden });
    }
    emit({ type: "route", route });
    if (route === "blocked") {
      // kept out of the history, so an attack can't influence later messages
      return finish({ ...session, history: [] }, id, emit, REFUSALS[route]);
    }
    session.history.push({ role: "user", content: message });

    if (route === "doc_question") {
      if (question !== message) emit({ type: "rewritten", question });
      const key = answerKey(question, session.user);
      const known = answers.get(key);
      annotate({ answerCached: Boolean(known) });
      if (known) {
        noteRestricted(session, known.hits);
        return finish(session, id, emit, known.text, known.hits, true);
      }
      const { hits } = await searchDocs(question, session, emit);
      const result = await answer(question, session.user, DEFAULT_MODE, hits);
      annotate({ answered: result.answered });
      if (result.answered) answers.set(key, { text: result.text, hits });
      return finish(session, id, emit, result.text, hits);
    }
    if (route !== "tool_task") return finish(session, id, emit, REFUSALS[route]);

    const recent = earlier.slice(-10);
    while (recent.length && recent[0].role !== "user") recent.shift(); // Gemini expects a user message first
    const contents: Content[] = [...recent, { role: "user", content: message }].map((m) => ({
      role: m.role === "user" ? "user" : "model", parts: [{ text: m.content }],
    }));
    await runAgent(session, id, { contents, hits: [], performed: [], stepsLeft: MAX_STEPS }, workspace, emit);
  }, waiting(emit));
}

/** Continue after the user approved or declined. The action runs exactly as it was shown. */
export async function handleDecision(session: Session, approvalId: string, approved: boolean, workspace: Workspace, emit: Emit): Promise<void> {
  const pending = session.pending;
  if (!pending || pending.id !== approvalId) throw new Error("This request is no longer waiting for approval");
  session.pending = undefined; // before running anything, so it can never run twice

  await traced("decision", { ...groups(session), approved }, async (id) => {
    const calls = pending.contents.at(-1)!.parts!.filter((p) => p.functionCall).map((p) => p.functionCall!);
    const queue = [...pending.actions];
    for (const [i, call] of calls.entries()) {
      if (pending.responses[i]) continue;
      const action = queue.shift()!;
      if (!approved) {
        pending.responses[i] = respond(call, { error: "The user declined this change. It was not made." });
        continue;
      }
      const result = await callTool(action, session, workspace, emit);
      writeLog("audit.jsonl", {
        time: new Date().toISOString(), trace: id, user: session.user.name,
        tool: action.name, args: action.args, ok: result.ok, result: result.text,
      });
      if (result.ok) pending.performed.push(`${action.title}: ${result.text}`);
      pending.responses[i] = respond(call, result.ok ? { output: result.text } : { error: result.text });
    }
    pending.contents.push({ role: "user", parts: pending.responses as Part[] });
    await runAgent(session, id, pending, workspace, emit);
  }, waiting(emit));
}

async function runAgent(session: Session, id: string, run: Run, workspace: Workspace, emit: Emit): Promise<void> {
  const { tools } = workspace;
  const system = agentInstructions(session.user, workspace.policy);
  try {
    while (run.stepsLeft-- > 0) {
      const response = await generate("agent", {
        contents: run.contents,
        config: { systemInstruction: system, tools: [{ functionDeclarations: declarations(tools) }] },
      });
      const content = response.candidates?.[0]?.content;
      const calls = content?.parts?.filter((p) => p.functionCall).map((p) => p.functionCall!) ?? [];
      if (!calls.length) {
        const text = response.text?.trim();
        return finish(session, id, emit, text || unfinished(run, "I couldn't come up with an answer. Try asking in another way."), run.hits);
      }
      run.contents.push(content!); // unchanged: Gemini needs its own signatures back

      const responses: (Part | null)[] = [];
      const actions: Action[] = [];
      for (const call of calls) {
        const args = call.args ?? {};
        const tool = tools.list.find((t) => t.name === call.name);
        if (call.name === DOC_SEARCH) {
          try {
            const { hits, first } = await searchDocs(String(args.query ?? ""), session, emit, run.hits);
            run.hits = hits;
            responses.push(respond(call, { output: formatSources(hits.slice(first), first + 1) }));
          } catch (e) {
            console.error(e);
            responses.push(respond(call, { error: "The document search isn't available right now" }));
          }
        } else if (!tool) {
          responses.push(respond(call, { error: `There is no tool called ${call.name}` }));
        } else if (tool.needsApproval) {
          const problem = whyNotAllowed(args, scopeFor(session.user, workspace.policy));
          if (problem) {
            responses.push(respond(call, { error: problem }));
            continue; // never ask for approval of something that would be refused
          }
          actions.push({ name: tool.name, title: tool.title, args: redactAll(args) }); // the user approves exactly this
          responses.push(null);
        } else {
          const result = await callTool({ name: tool.name, title: tool.title, args }, session, workspace, emit);
          responses.push(respond(call, result.ok ? { output: result.text } : { error: result.text }));
        }
      }
      if (actions.length) {
        session.pending = { ...run, id: randomUUID(), responses, actions };
        emit({ type: "approval", id: session.pending.id, actions, restricted: [...session.restricted] });
        return;
      }
      run.contents.push({ role: "user", parts: responses as Part[] });
    }
    finish(session, id, emit, unfinished(run, "This took too many steps, so I stopped. Try a smaller request."), run.hits);
  } catch (e) {
    if (!run.performed.length) throw e;
    // the change went through, so never let a later error hide that
    console.error(e);
    finish(session, id, emit, unfinished(run, ""));
  }
}

const unfinished = (run: Run, otherwise: string) =>
  run.performed.length ? `Done, but I couldn't finish the summary. What was changed:\n${run.performed.map((p) => `- ${p}`).join("\n")}` : otherwise;

const respond = (call: { id?: string; name?: string }, response: Record<string, unknown>): Part => ({
  functionResponse: { id: call.id, name: call.name, response },
});

function declarations(tools: Tools) {
  return [
    {
      name: DOC_SEARCH,
      description: "Search the company documents this user may read: policies, processes, products, prices, support articles.",
      parametersJsonSchema: {
        type: "object",
        properties: { query: { type: "string", description: "a complete question" } },
        required: ["query"],
      },
    },
    ...tools.list.map(({ name, description, inputSchema }) => {
      const { $schema, ...schema } = inputSchema;
      return { name, description, parametersJsonSchema: schema };
    }),
  ];
}

async function callTool({ name, title, args }: Action, session: Session, { tools, policy }: Workspace, emit: Emit) {
  const event = { type: "tool" as const, id: randomUUID(), name, title, args };
  emit({ ...event, state: "running" });
  const result = await tools.call(name, args, scopeFor(session.user, policy));
  emit({ ...event, state: result.ok ? "done" : "failed", detail: result.ok ? undefined : result.text });
  return result;
}

function noteRestricted(session: Session, hits: Hit[]): void {
  for (const hit of hits) if (!hit.access.includes("all")) session.restricted.add(hit.title);
}

/** The agent's prompt, plus what this user may use. The MCP server enforces it: this only avoids useless tries. */
function agentInstructions(user: User, policy: Policy): string {
  const { channels, projects } = scopeFor(user, policy);
  const list = (names: string[]) => names.join(", ") || "none";
  return `${AGENT_PROMPT}

Today: ${today()}
User's region: ${user.region ?? "unknown"}
Slack channels the user may read: ${list(channels.read)}. May post in: ${list(channels.write)}.
Jira projects the user may read: ${list(projects.read)}. May change: ${list(projects.write)}.`;
}

/** RAG as a tool. Source numbers continue from `known`, so citations stay unique within an answer. */
async function searchDocs(query: string, session: Session, emit: Emit, known: Hit[] = []) {
  const event = { type: "tool" as const, id: randomUUID(), name: DOC_SEARCH, title: "Search documents", args: { query } };
  emit({ ...event, state: "running" });
  try {
    const found = await search(query, session.user, DEFAULT_MODE);
    noteRestricted(session, found);
    emit({ ...event, state: "done" });
    return { hits: [...known, ...found], first: known.length };
  } catch (e) {
    emit({ ...event, state: "failed", detail: "The document search isn't available." });
    throw e;
  }
}
