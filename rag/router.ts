import { z } from "zod";
import { conversation, type Message } from "./history.ts";
import { askJson } from "./llm.ts";
import { ROUTER_PROMPT } from "./prompts.ts";

export const ROUTES = ["doc_question", "tool_task", "out_of_scope", "blocked"] as const;
export type Route = (typeof ROUTES)[number];

const Reply = z.object({ route: z.enum(ROUTES) });

/** Decide where the question goes. */
export async function route(question: string, history: Message[] = []): Promise<Route> {
  return (await askJson("route", Reply, ROUTER_PROMPT, conversation(question, history))).route;
}
