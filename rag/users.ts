import path from "node:path";
import { parse } from "yaml";
import { ROOT } from "./config.ts";
import { readText } from "./utils.ts";

export interface User {
  readonly name: string;
  readonly access: readonly string[]; // groups, e.g. ["all", "engineering"]
  readonly region: string | null; // "india", "germany" or null if unknown
}

export function loadUsers(): Record<string, User> {
  const data = parse(readText(path.join(ROOT, "eval", "questions.yaml"))) as {
    users: Record<string, { access: string[]; region?: string | null }>;
  };
  return Object.fromEntries(
    Object.entries(data.users).map(([name, u]) => [name, { name, access: u.access, region: u.region ?? null }]),
  );
}
