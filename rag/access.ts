import path from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { ROOT } from "./config.ts";
import type { User } from "./users.ts";
import { readText } from "./utils.ts";

const Groups = z.array(z.string());
const Person = z.object({ access: Groups.min(1), region: z.string().nullable().default(null) });
const Rules = z.record(z.string(), z.object({ read: Groups, write: Groups })).nullish().transform((v) => v ?? {});
const Policy = z.object({
  users: z.record(z.string(), Person).nullish().transform((v) => v ?? {}),
  domains: z.record(z.string(), Person).nullish().transform((v) => v ?? {}),
  slack: Rules,
  jira: Rules,
});
export type Policy = z.infer<typeof Policy>;

/** The channels and projects one person may use. Sent along with every tool call. */
export interface Scope {
  channels: { read: string[]; write: string[] };
  projects: { read: string[]; write: string[] };
}

export function loadPolicy(file = path.join(ROOT, "config", "access.yaml")): Policy {
  const result = Policy.safeParse(parse(readText(file)));
  if (!result.success) throw new Error(`config/access.yaml isn't valid:\n${z.prettifyError(result.error)}`);
  return result.data;
}

export function scopeFor(user: User, policy: Policy): Scope {
  const open = (rules: Policy["slack"], action: "read" | "write") =>
    Object.keys(rules).filter((name) => rules[name][action].some((group) => user.access.includes(group)));
  return {
    channels: { read: open(policy.slack, "read"), write: open(policy.slack, "write") },
    projects: { read: open(policy.jira, "read"), write: open(policy.jira, "write") },
  };
}

/** Why this person may not make a change, or null if they may. The MCP server checks again when it runs. */
export function whyNotAllowed(args: Record<string, unknown>, { channels, projects }: Scope): string | null {
  const channel = String(args.channel ?? "").replace(/^#/, "").toLowerCase();
  const project = String(args.project ?? String(args.key ?? "").split("-")[0]).toUpperCase();
  if (channel && !channels.write.includes(channel)) return `This user may not post in #${channel}`;
  if (project && !projects.write.includes(project)) return `This user may not change ${project} in Jira`;
  return null;
}

/** Turn a verified email address into a user, or null if this person may not come in. */
export function userForEmail(email: string, policy: Policy): User | null {
  const address = email.trim().toLowerCase();
  const lookup = (rules: Policy["users"], name: string) =>
    Object.entries(rules).find(([key]) => key.toLowerCase() === name)?.[1];
  const person = lookup(policy.users, address) ?? lookup(policy.domains, address.split("@").at(-1)!);
  return person ? { name: address, access: person.access, region: person.region } : null;
}
