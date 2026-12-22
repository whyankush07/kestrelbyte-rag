import { Cache } from "./cache.ts";
import { checkInput } from "./guard.ts";
import type { Message } from "./history.ts";
import { type Hidden, redact } from "./redact.ts";
import { rewrite } from "./rewrite.ts";
import { route, type Route } from "./router.ts";
import { span } from "./trace.ts";

export interface Prepared {
  route: Route;
  message: string; // what the user wrote, without personal data. Use this from here on
  question: string; // standalone: this is what we search for and answer
  hidden: Hidden; // personal data removed from the message
  reason?: string; // why the guard blocked it
}

export const REFUSALS: Record<Exclude<Route, "doc_question" | "tool_task">, string> = {
  out_of_scope: "I can only help with questions about Kestrelbyte, such as policies, products and support.",
  blocked: "I can't help with that request. Please ask a question about Kestrelbyte.",
};

const recent = new Cache<Pick<Prepared, "route" | "question">>(500, 60);

/** Guard, redaction, router, rewriting. A doc_question goes on to search, a tool_task to the agent in app/agent.ts. */
export async function prepare(input: string, history: Message[] = []): Promise<Prepared> {
  const reason = checkInput(input);
  const { text: message, hidden } = redact(input.trim());
  if (reason) return { route: "blocked", message, question: message, hidden, reason };

  return span("prepare", async (details) => {
    const key = [message, history];
    const known = recent.get(key);
    details.cached = Boolean(known);
    if (known) return { ...known, message, hidden };
    const chosen = await route(message, history);
    const question = chosen === "doc_question" ? await rewrite(message, history) : message;
    recent.set(key, { route: chosen, question });
    return { route: chosen, message, question, hidden };
  });
}
