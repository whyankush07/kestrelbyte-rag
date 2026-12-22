/** Small helpers that Python gave us for free. */

import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";

/** UTF-8 text with every line ending as "\n", so Windows checkouts hash and chunk the same. */
export function readText(file: string): string {
  return readFileSync(file, "utf-8").replace(/\r\n?/g, "\n");
}

/** Every *.md file under `dir`, sorted folder by folder. */
export function markdownFiles(dir: string): string[] {
  const relative = readdirSync(dir, { recursive: true, encoding: "utf-8" })
    .filter((name) => name.endsWith(".md"))
    .map((name) => name.split(path.sep));
  relative.sort((a, b) => {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
    }
    return a.length - b.length;
  });
  return relative.map((parts) => path.join(dir, ...parts));
}

/** Today's date in local time, as YYYY-MM-DD. */
export function today(): string {
  const now = new Date();
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

export function countBy<T>(items: Iterable<T>): Map<T, number> {
  const counts = new Map<T, number>();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return counts;
}

export const words = (text: string): string[] => text.split(/\s+/).filter(Boolean);

export const sleep = (seconds: number) => new Promise<void>((resolve) => setTimeout(resolve, seconds * 1000));

/** Print a usage error and stop, like argparse does. */
export function fail(message: string): never {
  console.error(`error: ${message}`);
  process.exit(2);
}
