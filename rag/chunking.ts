/**
 * Step 7: chunk by structure.
 *
 * 1. Split each document at its ## and ### headings into sections.
 * 2. Split each section into blocks: paragraphs, tables, code blocks.
 *    Tables and code blocks are never cut in half.
 * 3. Pack blocks into chunks of at most CHUNK_MAX_WORDS. A table that is too big
 *    on its own is split by rows, repeating its header row in every piece.
 * 4. Merge sections smaller than CHUNK_MIN_WORDS into the next section
 *    (e.g. a "## Rules" heading whose content is all in ### subsections).
 * 5. Give each chunk a region: a section under a heading like "India" or
 *    "Germany" gets that region, everything else inherits the document's.
 */

import { CHUNK_MAX_WORDS, CHUNK_MIN_WORDS } from "./config.ts";
import type { Document } from "./documents.ts";
import { words } from "./utils.ts";

const HEADING = /^(#{1,6}) +(.*)$/;

export interface Chunk {
  id: string; // "people-pto-policy-v3#2": stable, used for citations and point ids
  doc: Document;
  index: number;
  headings: string[]; // e.g. ["Carrying days over"]
  text: string; // the Markdown shown to the model and the user
  region: string;
}

type Section = [headings: string[], text: string];
type Block = [kind: "text" | "table" | "code", text: string];

export const countWords = (text: string): number => words(text).length;

/** What we embed: title and heading path first, so the chunk carries its context. */
export function embeddingText(chunk: Chunk): string {
  const path = chunk.headings.join(" > ");
  return path ? `${chunk.doc.title}\n${path}\n\n${chunk.text}` : `${chunk.doc.title}\n\n${chunk.text}`;
}

// ---------------------------------------------------------------- 1. sections

/** Return [headingPath, sectionText]. The # title line is dropped (we add the title ourselves). */
export function splitSections(body: string): Section[] {
  const sections: Section[] = [];
  let lines: string[] = [];
  let path: string[] = [];
  let inCode = false;

  const flush = () => {
    if (lines.some((line) => line.trim())) sections.push([[...path], lines.join("\n").trim()]);
  };

  for (const line of body.split("\n")) {
    if (line.startsWith("```")) inCode = !inCode;
    const match = inCode ? null : HEADING.exec(line);
    const level = match ? match[1].length : 0;
    if (level === 1) continue; // document title
    if (level === 2 || level === 3) {
      flush();
      path = [...path.slice(0, level - 2), match![2].trim()];
      lines = [line]; // keep the heading inside the chunk text
    } else {
      lines.push(line);
    }
  }
  flush();
  return sections;
}

// ---------------------------------------------------------------- 2. blocks

export function splitBlocks(text: string): Block[] {
  const lines = text.split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    let j = i;
    if (!line.trim()) {
      i++;
    } else if (line.startsWith("```")) {
      j = i + 1;
      while (j < lines.length && !lines[j].startsWith("```")) j++;
      blocks.push(["code", lines.slice(i, j + 1).join("\n")]);
      i = j + 1;
    } else if (line.startsWith("|")) {
      while (j < lines.length && lines[j].startsWith("|")) j++;
      blocks.push(["table", lines.slice(i, j).join("\n")]);
      i = j;
    } else {
      while (j < lines.length && lines[j].trim() && !lines[j].startsWith("|") && !lines[j].startsWith("```")) j++;
      blocks.push(["text", lines.slice(i, j).join("\n")]);
      i = j;
    }
  }
  return blocks;
}

/** Split a big table into pieces, each starting with the header and separator rows. */
export function splitTable(table: string, maxWords: number): string[] {
  const rows = table.split("\n");
  const header = rows.slice(0, 2);
  const pieces: string[] = [];
  let current: string[] = [];
  for (const row of rows.slice(2)) {
    if (current.length && countWords([...header, ...current, row].join("\n")) > maxWords) {
      pieces.push([...header, ...current].join("\n"));
      current = [];
    }
    current.push(row);
  }
  if (current.length) pieces.push([...header, ...current].join("\n"));
  return pieces;
}

// ---------------------------------------------------------------- 3. packing

export function pack(blocks: Block[], maxWords: number): string[] {
  const pieces = blocks.flatMap(([kind, text]) =>
    kind === "table" && countWords(text) > maxWords ? splitTable(text, maxWords) : [text],
  );
  const chunks: string[] = [];
  let current: string[] = [];
  for (const piece of pieces) {
    if (current.length && countWords([...current, piece].join("\n\n")) > maxWords) {
      chunks.push(current.join("\n\n"));
      current = [];
    }
    current.push(piece);
  }
  if (current.length) chunks.push(current.join("\n\n"));
  return chunks;
}

// ---------------------------------------------------------------- 4 + 5. putting it together

export function regionFor(headings: string[], fallback: string): string {
  const path = headings.join(" ").toLowerCase();
  if (path.includes("india") && !path.includes("germany")) return "india";
  if (path.includes("germany") && !path.includes("india")) return "germany";
  return fallback;
}

const joinHeadings = (first: string[], second: string[]) => [...first, ...second.filter((h) => !first.includes(h))];

export function chunkDocument(doc: Document): Chunk[] {
  // sections -> [headings, text] pieces no bigger than the max
  const pieces: Section[] = splitSections(doc.body).flatMap(([headings, text]) =>
    pack(splitBlocks(text), CHUNK_MAX_WORDS).map((part): Section => [headings, part]),
  );

  // merge small pieces forward
  const merged: Section[] = [];
  let carry: Section | null = null;
  for (let [headings, text] of pieces) {
    if (carry) {
      const combined: string = `${carry[1]}\n\n${text}`;
      if (countWords(combined) <= CHUNK_MAX_WORDS) {
        headings = joinHeadings(carry[0], headings);
        text = combined;
      } else {
        merged.push(carry);
      }
      carry = null;
    }
    if (countWords(text) < CHUNK_MIN_WORDS) carry = [headings, text];
    else merged.push([headings, text]);
  }
  if (carry) {
    // a small piece at the very end: attach it to the previous chunk if it fits
    const last = merged.at(-1);
    if (last && countWords(`${last[1]}\n\n${carry[1]}`) <= CHUNK_MAX_WORDS) {
      merged[merged.length - 1] = [joinHeadings(last[0], carry[0]), `${last[1]}\n\n${carry[1]}`];
    } else {
      merged.push(carry);
    }
  }

  const defaultRegion = doc.meta.region ?? "global";
  return merged.map(([headings, text], i) => ({
    id: `${doc.id}#${i}`,
    doc,
    index: i,
    headings,
    text,
    region: regionFor(headings, defaultRegion),
  }));
}
