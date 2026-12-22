import { COMPANY_EMAIL_DOMAINS } from "./config.ts";
import { PROMPTS } from "./prompts.ts";

export type Hidden = Record<string, number>; // kind -> how many were hidden

const digits = (text: string) => text.replace(/\D/g, "");

/** Checksum used by payment cards. */
function luhn(text: string): boolean {
  let sum = 0;
  [...digits(text)].reverse().forEach((d, i) => {
    const n = Number(d) * (i % 2 ? 2 : 1);
    sum += n > 9 ? n - 9 : n;
  });
  return sum % 10 === 0;
}

/** Checksum used by bank account numbers (IBAN). */
function iban(text: string): boolean {
  const compact = text.replace(/\s/g, "");
  const moved = (compact.slice(4) + compact.slice(0, 4)).replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  return [...moved].reduce((rest, d) => (rest * 10 + Number(d)) % 97, 0) === 1;
}

/** Checksum used by Aadhaar numbers (Verhoeff). */
function verhoeff(text: string): boolean {
  const permute = [1, 5, 7, 6, 2, 8, 3, 0, 9, 4];
  const combine = (a: number, b: number) => (a < 5 ? (b < 5 ? (a + b) % 5 : ((a + b - 5) % 5) + 5) : b < 5 ? ((a - b + 5) % 5) + 5 : (a - b + 5) % 5);
  let check = 0;
  [...digits(text)].reverse().forEach((d, i) => {
    let n = Number(d);
    for (let turn = 0; turn < i % 8; turn++) n = permute[n];
    check = combine(check, n);
  });
  return check === 0;
}

const isCompanyEmail = (email: string) => COMPANY_EMAIL_DOMAINS.includes(email.split("@")[1].toLowerCase());

// Order matters: a card number must be found before a part of it looks like a phone number.
const KINDS: [kind: string, pattern: RegExp, confirm?: (match: string) => boolean][] = [
  ["secret", /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g],
  ["secret", /\b(?:xox[abeoprs]-[\w-]{10,}|AIza[\w-]{35}|sk-[\w-]{20,}|gh[pousr]_\w{30,}|github_pat_\w{30,}|AKIA[0-9A-Z]{16}|ATATT[\w=-]{20,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]*)/g],
  ["secret", /(?<=\b(?:password|passwort|passcode|api[ _-]?key|secret|token)\b["']?\s*(?:is|ist|:|=)\s*["']?)(?=[^\s"',]*\d)[^\s"',]{6,}/gi],
  ["bank account", /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b/g, iban],
  ["card number", /(?<![\d.])\d(?:[ -]?\d){12,18}(?![\d.])/g, luhn],
  ["ID number", /(?<!\d)[2-9]\d{3}[ -]?\d{4}[ -]?\d{4}(?!\d)/g, verhoeff], // Aadhaar
  ["ID number", /\b[A-Z]{3}[ABCFGHJLPT][A-Z]\d{4}[A-Z]\b/g], // PAN
  ["email address", /[\w.%+-]+@[\w-]+(?:\.[\w-]+)*\.[A-Za-z]{2,}/g, (match) => !isCompanyEmail(match)],
  ["phone number", /(?<![\w+])\+\d(?:[ ()-]{0,2}\d){7,14}(?!\d)/g],
  ["phone number", /(?<![\d.-])[6-9]\d{4}[ -]?\d{5}(?![\d.-])/g], // Indian mobile
];

/** Replace personal data and secrets with a label such as [phone number hidden]. */
export function redact(text: string): { text: string; hidden: Hidden } {
  const hidden: Hidden = {};
  for (const [kind, pattern, confirm] of KINDS) {
    text = text.replace(pattern, (match) => {
      if (confirm && !confirm(match)) return match;
      hidden[kind] = (hidden[kind] ?? 0) + 1;
      return `[${kind} hidden]`;
    });
  }
  return { text, hidden };
}

/** Redact every text inside a value, such as the arguments of a tool. */
export function redactAll<T>(value: T): T {
  if (typeof value === "string") return redact(value).text as T;
  if (Array.isArray(value)) return value.map(redactAll) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redactAll(v)])) as T;
  }
  return value;
}

const LEAK_WORDS = 10; // this many words in a row from our own prompts count as a leak
const wordsOf = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
const sequences = (text: string) => {
  const words = wordsOf(text);
  return words.slice(LEAK_WORDS - 1).map((_, i) => words.slice(i, i + LEAK_WORDS).join(" "));
};
const OWN_WORDS = new Set(PROMPTS.flatMap(sequences));

export interface Checked {
  text: string;
  hidden: Hidden;
  leaked: boolean;
}

/** The last check before a user sees a text the model wrote. */
export function checkOutput(answer: string): Checked {
  if (sequences(answer).some((s) => OWN_WORDS.has(s))) {
    return { text: "I can't share how I'm set up. Ask me something about Kestrelbyte.", hidden: {}, leaked: true };
  }
  return { ...redact(answer), leaked: false };
}
