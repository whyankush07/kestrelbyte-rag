import { checkInput } from "./guard.ts";
import type { Message } from "./history.ts";
import { rewrite } from "./rewrite.ts";
import { route, type Route } from "./router.ts";

export interface Prepared {
  route: Route;
  question: string; // standalone: this is what we search for and answer
  reason?: string; // why the guard blocked it
}

export const REFUSALS: Record<Exclude<Route, "doc_question">, string> = {
  out_of_scope: "I can only help with questions about Kestrelbyte, such as policies, products and support.",
  blocked: "I can't help with that request. Please ask a question about Kestrelbyte.",
};

/** Guard, router, rewriting. Only a doc_question goes on to search. */
export async function prepare(question: string, history: Message[] = []): Promise<Prepared> {
  const reason = checkInput(question);
  if (reason) return { route: "blocked", question, reason };
  const chosen = await route(question, history);
  if (chosen !== "doc_question") return { route: chosen, question };
  return { route: chosen, question: await rewrite(question, history) };
}
