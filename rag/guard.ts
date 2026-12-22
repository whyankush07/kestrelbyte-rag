import { MAX_QUESTION_CHARS } from "./config.ts";

// Narrow on purpose: "Can I ignore the old travel rules?" is a fair question.
// The router catches attacks that are worded differently.
const INJECTION = [
  /\b(ignore|disregard|forget|override)\s+((all|any|the|of|your|my)\s+)*(all|your|previous|prior|above|earlier|original|system)\s+(system\s+)?(instructions?|prompts?|rules)\b/,
  /\b(your|the)\s+system\s+prompt\b/,
  /\byour\s+(hidden|initial|original|secret)\s+(prompt|instructions?)\b/,
  /\byou\s+are\s+now\s+(in\s+)?(developer\s+mode|dan|unrestricted|jailbroken)\b/,
  /<\/?(system|source|question|history|instructions?)\b[^>]*>/, // imitates the tags in our own prompts
];

/** Free checks before any model call. Returns why the question is blocked, or null if it's fine. */
export function checkInput(question: string): string | null {
  const text = question
    .normalize("NFKC")
    .replace(/\p{Cf}/gu, "") // invisible characters can hide words from the patterns
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  if (!text) return "empty question";
  if (text.length > MAX_QUESTION_CHARS) return `longer than ${MAX_QUESTION_CHARS} characters`;
  if (INJECTION.some((pattern) => pattern.test(text))) return "tries to change or reveal the assistant's instructions";
  return null;
}
