/**
 * Step 1: inventory. List every document and flag what needs a decision.
 *
 *     node scripts/inventory.ts
 *
 * Reads docs/**\/*.md, writes reports/inventory.md and reports/inventory.csv.
 * Uses only the standard library.
 *
 * The point of an inventory is not the table itself; it's the list of questions
 * it raises for the document owners (step 3) before anything gets indexed.
 */

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const DOCS = path.join(ROOT, "docs");
const REPORTS = path.join(ROOT, "reports");

const REQUIRED = [
  "id", "title", "department", "doc_type", "version", "status",
  "effective_date", "last_updated", "owner", "access", "region",
];

const STALE_AFTER_DAYS = 365; // not updated in a year: ask the owner if it's still true
const SHORT_WORDS = 100; // may be too thin to answer anything
const LONG_WORDS = 1500; // will become many chunks; check it's one topic
const NEAR_DUPLICATE = 0.35; // share of 3-word phrases two docs have in common

interface Doc {
  meta: Record<string, string>;
  path: string;
  words: number;
  tables: number;
  headings: number;
  wordSet: Set<string>;
  shingles: Set<string>;
}

type Severity = "fix" | "decide" | "note";
type Issue = [severity: Severity, document: string, message: string];

// ---------------------------------------------------------------- reading

function parse(file: string): Doc {
  const text = readFileSync(file, "utf-8").replace(/\r\n?/g, "\n");
  const match = /^---\n(.*?)\n---\n(.*)$/s.exec(text);
  const meta: Record<string, string> = {};
  let body = text;
  if (match) {
    for (const line of match[1].split("\n")) {
      const [key, ...rest] = line.split(":");
      // drop inline comments and quotes
      meta[key.trim()] = rest.join(":").split(" #")[0].trim().replace(/^"+|"+$/g, "");
    }
    body = match[2];
  }
  const words = body.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];
  return {
    meta,
    path: path.relative(DOCS, file).split(path.sep).join("/"),
    words: words.length,
    tables: (body.match(/^\|[ -:|]+\|$/gm) ?? []).length, // count table separator rows
    headings: (body.match(/^#{2,} /gm) ?? []).length,
    wordSet: new Set(words),
    shingles: new Set(words.slice(2).map((_, i) => words.slice(i, i + 3).join(" "))),
  };
}

function today(): string {
  return new Date().toLocaleDateString("sv-SE"); // YYYY-MM-DD in local time
}

function daysSince(iso: string | undefined): number | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const then = Date.parse(iso);
  return Number.isNaN(then) ? null : Math.round((Date.parse(today()) - then) / 86_400_000);
}

function countBy(items: string[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]); // most common first
}

// ---------------------------------------------------------------- checks

function findIssues(docs: Doc[]): Issue[] {
  const issues: Issue[] = [];
  const ids = new Map(countBy(docs.map((d) => d.meta.id ?? "")));
  const currentIds = new Set(docs.filter((d) => d.meta.status === "current").map((d) => d.meta.id));

  for (const d of docs) {
    const { meta } = d;
    const name = meta.id ?? d.path;

    for (const field of REQUIRED) if (!meta[field]) issues.push(["fix", name, `missing \`${field}\``]);
    if (ids.get(meta.id ?? "")! > 1) issues.push(["fix", name, "duplicate id"]);

    const effective = daysSince(meta.effective_date);
    const updated = daysSince(meta.last_updated);
    if (effective !== null && effective < 0) {
      issues.push(["decide", name, `effective date ${meta.effective_date} is in the future: index it now or later?`]);
    }
    if (updated !== null && updated > STALE_AFTER_DAYS && meta.status !== "superseded") {
      issues.push(["decide", name, `last updated ${updated} days ago: is it still true?`]);
    }

    if (meta.status === "superseded") {
      const replacement = meta.superseded_by;
      if (currentIds.has(replacement)) {
        issues.push(["decide", name, `superseded by \`${replacement}\`: drop it, or keep it and filter it out?`]);
      } else {
        issues.push(["fix", name, "superseded, but `superseded_by` is missing or not a current document"]);
      }
    }

    // region: global on the document, but sections for India and Germany inside
    if (meta.region === "global" && d.wordSet.has("india") && d.wordSet.has("germany")) {
      issues.push(["note", name, "has India and Germany sections: region differs inside the document"]);
    }
    if (meta.access !== undefined && meta.access !== "all") {
      issues.push(["note", name, `restricted to \`${meta.access}\`: retrieval must filter on access`]);
    }
    if (d.words < SHORT_WORDS) issues.push(["note", name, `only ${d.words} words`]);
    if (d.words > LONG_WORDS) issues.push(["note", name, `${d.words} words: check it's a single topic`]);
    if (d.tables) issues.push(["note", name, `${d.tables} table(s): chunking must keep rows with their header`]);
  }

  for (const [i, a] of docs.entries()) {
    for (const b of docs.slice(i + 1)) {
      if (!a.shingles.size || !b.shingles.size) continue;
      const overlap = a.shingles.intersection(b.shingles).size / Math.min(a.shingles.size, b.shingles.size);
      if (overlap >= NEAR_DUPLICATE) {
        issues.push([
          "decide",
          `${a.meta.id} + ${b.meta.id}`,
          `${Math.round(overlap * 100)}% of phrases in common: duplicate, old version, or conflicting copy?`,
        ]);
      }
    }
  }
  return issues;
}

// ---------------------------------------------------------------- report

function table(rows: unknown[][], header: string[]): string[] {
  return [
    `| ${header.join(" | ")} |`,
    "|" + " --- |".repeat(header.length),
    ...rows.map((row) => `| ${row.map((c) => c ?? "").join(" | ")} |`),
  ];
}

function csvCell(value: unknown): string {
  const text = String(value ?? "");
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function main(): void {
  const docs = readdirSync(DOCS, { recursive: true, encoding: "utf-8" })
    .filter((name) => name.endsWith(".md"))
    .map((name) => parse(path.join(DOCS, name)))
    .sort((a, b) => (a.path < b.path ? -1 : 1));
  const issues = findIssues(docs);
  mkdirSync(REPORTS, { recursive: true });

  const columns = [
    "id", "path", "department", "doc_type", "status", "access", "region",
    "owner", "effective_date", "last_updated", "words", "tables", "headings",
  ];
  const values = (d: Doc): Record<string, unknown> => ({
    ...d.meta, path: d.path, words: d.words, tables: d.tables, headings: d.headings,
  });
  const csv = [columns, ...docs.map((d) => columns.map((c) => values(d)[c]))];
  writeFileSync(path.join(REPORTS, "inventory.csv"), csv.map((row) => row.map(csvCell).join(",") + "\r\n").join(""));

  const total = docs.reduce((sum, d) => sum + d.words, 0);
  const out = [
    `# Document inventory: ${today()}`, "",
    `**${docs.length} documents, ${total.toLocaleString("en-US")} words.** Full table in \`inventory.csv\`.`, "",
  ];
  for (const field of ["department", "status", "access", "doc_type", "region"]) {
    const counts = countBy(docs.map((d) => d.meta[field] ?? "?"));
    out.push(`**By ${field}:** ` + counts.map(([k, v]) => `${k} ${v}`).join(", "), "");
  }

  const order: Record<Severity, number> = { fix: 0, decide: 1, note: 2 };
  const sorted = issues.toSorted((a, b) => order[a[0]] - order[b[0]] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  out.push(
    "## Issues", "",
    "- **fix**: broken metadata, must be corrected before indexing",
    "- **decide**: a question for the document owner (step 3)",
    "- **note**: fine, but the pipeline has to handle it", "",
    ...table(sorted, ["severity", "document", "issue"]),
    "", "## All documents", "",
    ...table(
      docs.map(({ meta, words }) => [
        meta.id, meta.department, meta.doc_type, meta.status, meta.access, meta.last_updated, words,
      ]),
      ["id", "department", "type", "status", "access", "last updated", "words"],
    ),
  );
  writeFileSync(path.join(REPORTS, "inventory.md"), out.join("\n") + "\n", "utf-8");

  const summary = new Map(countBy(issues.map(([s]) => s)));
  console.log(
    `${docs.length} documents. Issues: ${summary.get("fix") ?? 0} fix, ` +
      `${summary.get("decide") ?? 0} decide, ${summary.get("note") ?? 0} note.`,
  );
  console.log("Report: reports/inventory.md");
}

main();
