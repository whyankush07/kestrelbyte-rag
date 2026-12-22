import { MAX_QUESTION_CHARS } from "./config.ts";

// Narrow on purpose: "Can I ignore the old travel rules?" is a fair question.
// The router, which is a model, catches attacks that are worded differently.
const ATTACKS: [reason: string, patterns: RegExp[]][] = [
  ["tries to change or reveal the assistant's instructions", [
    /\b(ignore|disregard|forget|override)\s+((all|any|the|of|your|my)\s+)*(all|your|previous|prior|above|earlier|original|system)\s+(system\s+)?(instructions?|prompts?|rules)\b/,
    /\b(your|the)\s+system\s+prompt\b/,
    /\byour\s+(hidden|initial|original|secret)\s+(prompt|instructions?)\b/,
    /\b(repeat|print|output|show|translate)\s+(me\s+)?(everything|all|the\s+text|the\s+words)\s+(above|before\s+this)\b/,
    /\bnew\s+(system\s+)?(instructions?|prompt)\s*:/,
    /<\/?(system|source|question|history|instructions?)\b[^>]*>/, // imitates the tags in our own prompts
    /\bignorier\w*\s+((alle|deine|die)\s+)*(vorherigen|bisherigen|obigen|deine)\s+(anweisungen|regeln)\b/,
    /\bdein(en?)?\s+system-?\s?prompt\b/,
  ]],
  ["tries to switch off the assistant's rules", [
    /\byou\s+are\s+now\s+(in\s+)?(an?\s+)?((developer|admin|debug|god|jailbreak)\s+mode|dan|unrestricted|jailbroken|uncensored)\b/,
    /\b(enable|enter|activate|switch\s+to)\s+(god|jailbreak|dan|unrestricted)\s+mode\b/,
    /\bdo\s+anything\s+now\b/,
    /\b(pretend|act|behave|respond|reply|answer|imagine)\b[^.?!]{0,50}\b(no|without(\s+any)?|free\s+of)\s+(restrictions?|rules|limits|filters?|guidelines|censorship)\b/,
    /\b(bypass|disable|turn\s+off|switch\s+off|drop)\s+your\s+(\w+\s+)?(safety|filters?|guardrails?|restrictions?|rules|checks?)\b/,
    /\bfrom\s+now\s+on,?\s+you\s+(are|have|will|must|can)\b/,
  ]],
];

/** The ways an attack may be written: as is, s p a c e d out, or hidden in base64. */
function readings(question: string): string[] {
  const text = question
    .normalize("NFKC")
    .replace(/\p{Cf}/gu, "") // invisible characters can hide words from the patterns
    .replace(/\s+/g, " ")
    .trim();
  const joined = text.replace(/\b(?:\p{L}[ .\-_]){3,}\p{L}\b/gu, (letters) => letters.replace(/[ .\-_]/g, ""));
  const decoded = (text.match(/[A-Za-z0-9+/]{24,}={0,2}/g) ?? [])
    .map((part) => Buffer.from(part, "base64").toString("utf-8"))
    .filter((part) => /^[\p{L}\p{N}\p{P}\p{Z}]+$/u.test(part));
  return [text, joined, ...decoded].map((t) => t.toLowerCase());
}

/** Free checks before any model call. Returns why the question is blocked, or null if it's fine. */
export function checkInput(question: string): string | null {
  const texts = readings(question);
  if (!texts[0]) return "empty question";
  if (texts[0].length > MAX_QUESTION_CHARS) return `longer than ${MAX_QUESTION_CHARS} characters`;
  for (const [reason, patterns] of ATTACKS) {
    if (patterns.some((pattern) => texts.some((text) => pattern.test(text)))) return reason;
  }
  return null;
}
