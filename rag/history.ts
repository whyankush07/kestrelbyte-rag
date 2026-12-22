import { HISTORY_MESSAGES } from "./config.ts";

export interface Message {
  role: "user" | "assistant";
  content: string;
}

/** The recent chat and the new question, as the router and the rewriter see them. */
export function conversation(question: string, history: Message[]): string {
  const recent = history.slice(-HISTORY_MESSAGES).map((m) => `${m.role}: ${m.content.slice(0, 1000)}`);
  return (
    (recent.length ? `<history>\n${recent.join("\n")}\n</history>\n\n` : "") + `<question>\n${question}\n</question>`
  );
}
