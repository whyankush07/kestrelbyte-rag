/**
 * The web app: chat with the documents, Slack and Jira.
 *
 *     node app/server.ts        then open http://localhost:3000
 *
 * It only listens on this computer. Without OAuth settings in .env it offers test users
 * to pick from, and refuses to run under any address other than localhost.
 */

import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { ApiError } from "@google/genai";
import { z } from "zod";
import { MAX_QUESTION_CHARS, ROOT } from "../rag/config.ts";
import { loadPolicy } from "../rag/access.ts";
import { isDailyLimit, ReplyError } from "../rag/llm.ts";
import { deleteOldTraces, writeLog } from "../rag/trace.ts";
import { loadUsers, type User } from "../rag/users.ts";
import { type Emit, handleDecision, handleMessage, newSession, type Session } from "./agent.ts";
import { createAuth, oauthSettings, SignInError } from "./auth.ts";
import { connectTools } from "./tools.ts";

const PORT = Number(process.env.PORT || 3000);
const MAX_SESSIONS = 100;
const APP_URL = new URL(process.env.APP_URL || `http://localhost:${PORT}`);

const PUBLIC = path.join(ROOT, "app", "public");
const FONT = path.join(ROOT, "node_modules", "@fontsource-variable", "schibsted-grotesk", "files");
const FILES: Record<string, [file: string, type: string]> = {
  "/": [path.join(PUBLIC, "index.html"), "text/html; charset=utf-8"],
  "/style.css": [path.join(PUBLIC, "style.css"), "text/css; charset=utf-8"],
  "/app.js": [path.join(PUBLIC, "app.js"), "text/javascript; charset=utf-8"],
  "/font.woff2": [path.join(FONT, "schibsted-grotesk-latin-wght-normal.woff2"), "font/woff2"],
};

const policy = loadPolicy();
const auth = createAuth(APP_URL, policy, oauthSettings(APP_URL));
const testUsers = auth.enabled ? {} : loadUsers();
// sign-in cookies belong to one address, so with OAuth only that address works
const ORIGINS = new Set([APP_URL.origin, ...(auth.enabled ? [] : [`http://127.0.0.1:${PORT}`])]);
const HOSTS = new Set([...ORIGINS].map((origin) => new URL(origin).host));

const tools = await connectTools(policy);
const workspace = { tools, policy };
deleteOldTraces();
const sessions = new Map<string, Session & { busy: boolean }>();

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function readBody<T extends z.ZodType>(req: IncomingMessage, schema: T): Promise<z.infer<T>> {
  if (!req.headers["content-type"]?.startsWith("application/json")) throw new HttpError(415, "Send JSON");
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > 20_000) throw new HttpError(413, "That message is too long");
    parts.push(part);
  }
  try {
    return schema.parse(JSON.parse(Buffer.concat(parts).toString("utf-8")));
  } catch {
    throw new HttpError(400, "The request isn't valid");
  }
}

function json(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(value));
}

function explain(e: unknown): string {
  if (e instanceof HttpError) return e.message;
  if (e instanceof ReplyError) return "Gemini didn't give a usable reply. Try asking in another way.";
  if (isDailyLimit(e)) return "Gemini's free limit for today is used up. It resets at midnight Pacific time.";
  if (e instanceof ApiError && e.status === 429) return "Gemini's free limit is used up for now. Wait a few minutes and try again.";
  if (e instanceof ApiError && [500, 503].includes(e.status)) return "Gemini is overloaded. Try again in a minute.";
  if (e instanceof ApiError) return "Gemini refused the request. Check GEMINI_API_KEY in .env.";
  if (String((e as Error)?.cause ?? e).includes("ECONNREFUSED")) return "The document search isn't running. Start Docker Desktop and Qdrant, then try again.";
  return "Something went wrong. The terminal running the app has the details.";
}

/** The signed-in person, or undefined. Always undefined with test users: there the chat itself holds the user. */
const signedIn = (req: IncomingMessage): User | undefined => auth.user(req.headers.cookie);

/** A chat can only be used by the person who started it. */
function findChat(req: IncomingMessage, id: string): Session & { busy: boolean } {
  const user = signedIn(req);
  if (auth.enabled && !user) throw new HttpError(401, "Your sign-in has expired. Reload the page to sign in again.");
  const session = sessions.get(id);
  if (!session || (auth.enabled && session.user.name !== user!.name)) throw new HttpError(404, "This chat has ended. Start a new one.");
  return session;
}

/** Run a job and send its events as they happen, one JSON object per line. */
async function stream(req: IncomingMessage, res: ServerResponse, id: string, job: (session: Session, emit: Emit) => Promise<void>): Promise<void> {
  const session = findChat(req, id);
  if (session.busy) throw new HttpError(409, "Still working on your last message");
  session.busy = true;
  res.writeHead(200, { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" });
  const send = (event: unknown) => { if (!res.destroyed) res.write(`${JSON.stringify(event)}\n`); };
  try {
    await job(session, send);
  } catch (e) {
    console.error(e);
    send({ type: "error", text: explain(e) });
  } finally {
    session.busy = false;
    res.end();
  }
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
  // Other websites must not be able to use this app through the user's browser
  if (!HOSTS.has(req.headers.host ?? "")) throw new HttpError(403, "Open the app at its own address");
  const origin = req.headers.origin;
  if (origin && !ORIGINS.has(origin)) throw new HttpError(403, "Requests from other sites aren't allowed");

  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  res.setHeader("Referrer-Policy", "no-referrer");
  const route = `${req.method} ${new URL(req.url ?? "/", "http://localhost").pathname}`;

  if (req.method === "GET" && route.slice(4) in FILES) {
    const [file, type] = FILES[route.slice(4)];
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" }).end(readFileSync(file));
  } else if (route === "GET /api/info") {
    json(res, 200, {
      signIn: auth.enabled, user: signedIn(req) ?? null, testUsers: Object.values(testUsers),
      live: tools.live, maxLength: MAX_QUESTION_CHARS,
    });
  } else if (route === "POST /api/session") {
    const body = await readBody(req, z.object({ user: z.string().optional() }));
    const user = auth.enabled ? signedIn(req) : Object.hasOwn(testUsers, body.user ?? "") ? testUsers[body.user!] : undefined;
    if (!user) throw auth.enabled ? new HttpError(401, "Sign in first") : new HttpError(400, "Unknown user");
    if (sessions.size >= MAX_SESSIONS) sessions.delete(sessions.keys().next().value!);
    const id = randomUUID();
    sessions.set(id, { ...newSession(user), busy: false });
    json(res, 200, { session: id });
  } else if (route === "POST /api/chat") {
    const body = await readBody(req, z.object({ session: z.string(), message: z.string().trim().min(1) }));
    await stream(req, res, body.session, (session, emit) => handleMessage(session, body.message, workspace, emit));
  } else if (route === "POST /api/decision") {
    const body = await readBody(req, z.object({ session: z.string(), id: z.string(), approved: z.boolean() }));
    await stream(req, res, body.session, (session, emit) => {
      if (session.pending?.id !== body.id) {
        throw new HttpError(409, "This request is no longer waiting for approval");
      }
      return handleDecision(session, body.id, body.approved, workspace, emit);
    });
  } else if (route === "POST /api/feedback") {
    const body = await readBody(req, z.object({ session: z.string(), id: z.string(), helpful: z.boolean() }));
    if (!findChat(req, body.session).answers.has(body.id)) throw new HttpError(404, "That answer isn't in this chat");
    writeLog("feedback.jsonl", { time: new Date().toISOString(), trace: body.id, helpful: body.helpful });
    json(res, 200, {});
  } else if (route === "GET /login" && auth.enabled) {
    try {
      const { url, cookie } = await auth.start();
      res.writeHead(302, { Location: url, "Set-Cookie": cookie, "Cache-Control": "no-store" }).end();
    } catch (e) {
      console.error("can't reach the sign-in provider:", (e as Error).message);
      res.writeHead(302, { Location: "/?problem=failed", "Cache-Control": "no-store" }).end();
    }
  } else if (route === "GET /callback" && auth.enabled) {
    let target = "/";
    try {
      res.setHeader("Set-Cookie", await auth.finish(req.url!, req.headers.cookie));
    } catch (e) {
      if (!(e instanceof SignInError)) console.error("sign-in failed:", (e as Error).name, (e as Error).message);
      target = `/?problem=${encodeURIComponent(e instanceof SignInError ? e.code : "failed")}`;
    }
    res.writeHead(302, { Location: target, "Cache-Control": "no-store" }).end();
  } else if (route === "POST /api/logout") {
    const user = signedIn(req);
    for (const [id, s] of sessions) if (user && s.user.name === user.name) sessions.delete(id);
    res.setHeader("Set-Cookie", auth.signOut(req.headers.cookie));
    json(res, 200, {});
  } else {
    throw new HttpError(404, "Not found");
  }
}

const server = createServer((req, res) => {
  handle(req, res).catch((e) => {
    if (!(e instanceof HttpError)) console.error(e);
    if (res.headersSent) return res.end();
    json(res, e instanceof HttpError ? e.status : 500, { error: e instanceof HttpError ? e.message : "Something went wrong" });
  });
});
server.on("error", (e: NodeJS.ErrnoException) => {
  console.error(e.code === "EADDRINUSE" ? `Port ${PORT} is in use. Set another one with PORT in .env.` : e);
  void tools.close().finally(() => process.exit(1));
});
server.listen(PORT, "127.0.0.1", () => console.log(`Open ${APP_URL.origin}${auth.enabled ? "" : " (test users, no sign-in)"}`));

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => void tools.close().finally(() => process.exit(0)));
}
