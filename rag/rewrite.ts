import { z } from "zod";
import { conversation, type Message } from "./history.ts";
import { askJson } from "./llm.ts";
import { REWRITE_PROMPT } from "./prompts.ts";

const Reply = z.object({ question: z.string().describe("the standalone question") });

/** Turn a follow-up into a standalone question. Without history there is nothing to do. */
export async function rewrite(question: string, history: Message[] = []): Promise<string> {
  if (!history.length) return question;
  const reply = await askJson("rewrite", Reply, REWRITE_PROMPT, conversation(question, history));
  return reply.question.trim() || question;
}
