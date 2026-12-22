import path from "node:path";
import { parse } from "yaml";
import { ROOT } from "./config.ts";
import { readText } from "./utils.ts";

export interface User {
  readonly name: string;
  readonly access: readonly string[];
  readonly region: string | null;
}

export function loadUsers(): Record<string, User> {
  const data = parse(readText(path.join(ROOT, "eval", "questions.yaml"))) as {
    users: Record<string, { access: string[]; region?: string | null }>;
  };
  return Object.fromEntries(
    Object.entries(data.users).map(([name, u]) => [name, { name, access: u.access, region: u.region ?? null }]),
  );
}
