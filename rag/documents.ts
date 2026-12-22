/** Load docs/**\/*.md into Document objects (metadata header + body). */

import { createHash } from "node:crypto";
import path from "node:path";
import { DOCS_DIR } from "./config.ts";
import { markdownFiles, readText } from "./utils.ts";

export type Meta = Record<string, string>;

export interface Document {
  id: string;
  title: string;
  path: string; // relative to docs/, e.g. "people/pto-policy-v3.md"
  body: string;
  hash: string; // sha256 of the whole file: changes when anything in it changes
  meta: Meta;
  access: string[];
}

export function parseFrontMatter(text: string): { meta: Meta; body: string } {
  const match = /^---\n(.*?)\n---\n(.*)$/s.exec(text);
  if (!match) return { meta: {}, body: text };
  const meta: Meta = {};
  for (const line of match[1].split("\n")) {
    const colon = line.indexOf(":");
    const key = colon === -1 ? line : line.slice(0, colon);
    const value = colon === -1 ? "" : line.slice(colon + 1);
    meta[key.trim()] = value.split(" #")[0].trim().replace(/^"+|"+$/g, "");
  }
  return { meta, body: match[2] };
}

export function loadDocuments(docsDir: string = DOCS_DIR): Document[] {
  return markdownFiles(docsDir).map((file) => {
    const text = readText(file);
    const { meta, body } = parseFrontMatter(text);
    if (!("id" in meta)) throw new Error(`${file} has no id in its header`);
    return {
      id: meta.id,
      title: meta.title ?? path.basename(file, ".md"),
      path: path.relative(docsDir, file).split(path.sep).join("/"),
      body: body.trim(),
      hash: createHash("sha256").update(text, "utf-8").digest("hex"),
      meta,
      access: (meta.access ?? "all").split(",").map((a) => a.trim()),
    };
  });
}
