/**
 * Steps 9-11: create the Qdrant collection and load chunks, incrementally.
 *
 *     node rag/index.ts --dry-run   # chunk only: writes index/chunks.md to inspect, no API or Qdrant
 *     node rag/index.ts             # embed and load only documents that changed
 *     node rag/index.ts --rebuild   # delete the collection and load everything again
 *
 * index/manifest.json remembers each document's hash and chunk ids, so a re-run
 * only embeds what changed and deletes chunks of documents that were removed.
 */

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { QdrantClient } from "@qdrant/js-client-rest";
import { type Chunk, chunkDocument, countWords, embeddingText } from "./chunking.ts";
import {
  COLLECTION, DENSE_VECTOR, EMBED_DIM, EMBED_MODEL, FILTER_FIELDS, INDEX_DIR, QDRANT_URL, SPARSE_VECTOR,
} from "./config.ts";
import { loadDocuments } from "./documents.ts";
import { embed } from "./embeddings.ts";
import * as sparse from "./sparse.ts";
import { readText, today } from "./utils.ts";

const MANIFEST = path.join(INDEX_DIR, "manifest.json");

export interface Manifest {
  collection: string;
  embed_model: string;
  embed_dim: number;
  avg_length: number;
  updated: string;
  docs: Record<string, { hash: string; chunks: string[] }>;
}

/** What is stored with every point. */
export type Payload = {
  chunk_id: string;
  doc_id: string;
  title: string;
  headings: string[];
  text: string;
  path: string;
  department: string | null;
  doc_type: string | null;
  status: string | null;
  superseded_by: string | null;
  access: string[];
  region: string;
  effective_date: string | null;
  last_updated: string | null;
};

// ---------------------------------------------------------------- step 9: the collection

async function createCollection(qdrant: QdrantClient): Promise<void> {
  await qdrant.createCollection(COLLECTION, {
    vectors: { [DENSE_VECTOR]: { size: EMBED_DIM, distance: "Cosine" } },
    sparse_vectors: { [SPARSE_VECTOR]: { modifier: "idf" } },
  });
  for (const field of FILTER_FIELDS) {
    await qdrant.createPayloadIndex(COLLECTION, { field_name: field, field_schema: "keyword", wait: true });
  }
}

/** UUIDv5 in the URL namespace: same chunk id -> same point id (matches Python's uuid.uuid5). */
export function pointId(chunkId: string): string {
  const namespaceUrl = Buffer.from("6ba7b8119dad11d180b400c04fd430c8", "hex");
  const bytes = createHash("sha1").update(namespaceUrl).update(chunkId, "utf-8").digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Everything later steps need: filters (step 16), prompt text and citations (step 19). */
function payload(chunk: Chunk): Payload {
  const meta = chunk.doc.meta;
  return {
    chunk_id: chunk.id,
    doc_id: chunk.doc.id,
    title: chunk.doc.title,
    headings: chunk.headings,
    text: chunk.text,
    path: chunk.doc.path,
    department: meta.department ?? null,
    doc_type: meta.doc_type ?? null,
    status: meta.status ?? null,
    superseded_by: meta.superseded_by ?? null,
    access: chunk.doc.access, // a list: a user may see the chunk if they share any group
    region: chunk.region,
    effective_date: meta.effective_date ?? null,
    last_updated: meta.last_updated ?? null,
  };
}

// ---------------------------------------------------------------- manifest

export function loadManifest(): Manifest | null {
  return existsSync(MANIFEST) ? (JSON.parse(readText(MANIFEST)) as Manifest) : null;
}

/** Changes whenever the indexed documents do, so cached answers can't outlive them. */
export function indexVersion(): string {
  return existsSync(MANIFEST) ? String(statSync(MANIFEST).mtimeMs) : "none";
}

function saveManifest(manifest: Manifest): void {
  mkdirSync(INDEX_DIR, { recursive: true });
  writeFileSync(MANIFEST, JSON.stringify(manifest, null, 2), "utf-8");
}

/** index/chunks.md: read this to judge the chunking with your own eyes. */
function writePreview(chunks: Chunk[]): void {
  mkdirSync(INDEX_DIR, { recursive: true });
  const out = [`# Chunk preview: ${chunks.length} chunks`, ""];
  for (const c of chunks) {
    out.push(
      `## ${c.id}`, "",
      `\`${countWords(c.text)} words | region ${c.region} | ${c.headings.join(" > ") || "(intro)"}\``, "",
      c.text, "", "---", "",
    );
  }
  writeFileSync(path.join(INDEX_DIR, "chunks.md"), out.join("\n"), "utf-8");
}

// ---------------------------------------------------------------- step 10: loading

async function main(): Promise<void> {
  const { values: args } = parseArgs({
    options: { "dry-run": { type: "boolean", default: false }, rebuild: { type: "boolean", default: false } },
  });

  const docs = loadDocuments();
  const chunksByDoc = new Map(docs.map((d) => [d.id, chunkDocument(d)]));
  const allChunks = [...chunksByDoc.values()].flat();
  writePreview(allChunks);
  console.log(`${docs.length} documents -> ${allChunks.length} chunks (preview: index/chunks.md)`);
  if (args["dry-run"]) return;

  const qdrant = new QdrantClient({ url: QDRANT_URL });
  let manifest = loadManifest();

  const settingsChanged = manifest?.embed_model !== EMBED_MODEL || manifest?.embed_dim !== EMBED_DIM;
  const exists = async () => (await qdrant.collectionExists(COLLECTION)).exists;
  if (args.rebuild || settingsChanged || !(await exists())) {
    if (settingsChanged && manifest) console.log("Embedding model or size changed: rebuilding everything.");
    if (await exists()) await qdrant.deleteCollection(COLLECTION);
    await createCollection(qdrant);
    manifest = null;
  }

  // BM25 needs the average chunk length; keep it fixed between incremental runs.
  const avgLength = manifest?.avg_length || sparse.averageLength(allChunks.map(embeddingText));
  const known = manifest?.docs ?? {};

  const current = new Set(docs.map((d) => d.id));
  const changed = docs.filter((d) => known[d.id]?.hash !== d.hash);
  const removed = Object.keys(known).filter((id) => !current.has(id));
  console.log(`${changed.length} new or changed, ${removed.length} removed, ${docs.length - changed.length} unchanged`);

  // delete old chunks of changed and removed documents
  for (const docId of [...removed, ...changed.filter((d) => d.id in known).map((d) => d.id)]) {
    await qdrant.delete(COLLECTION, { wait: true, filter: { must: [{ key: "doc_id", match: { value: docId } }] } });
  }

  // embed and load new chunks
  const newChunks = changed.flatMap((d) => chunksByDoc.get(d.id)!);
  if (newChunks.length) {
    console.log(`Embedding ${newChunks.length} chunks with ${EMBED_MODEL} (${EMBED_DIM} dims)...`);
    const texts = newChunks.map(embeddingText);
    const dense = await embed(texts, "RETRIEVAL_DOCUMENT");
    const points = newChunks.map((c, i) => ({
      id: pointId(c.id),
      vector: { [DENSE_VECTOR]: dense[i], [SPARSE_VECTOR]: sparse.documentVector(texts[i], avgLength) },
      payload: payload(c),
    }));
    for (let start = 0; start < points.length; start += 64) {
      await qdrant.upsert(COLLECTION, { wait: true, points: points.slice(start, start + 64) });
    }
  }

  saveManifest({
    collection: COLLECTION,
    embed_model: EMBED_MODEL,
    embed_dim: EMBED_DIM,
    avg_length: avgLength,
    updated: today(),
    docs: Object.fromEntries(
      docs.map((d) => [d.id, { hash: d.hash, chunks: chunksByDoc.get(d.id)!.map((c) => c.id) }]),
    ),
  });

  const stored = (await qdrant.count(COLLECTION, { exact: true })).count;
  const status = stored === allChunks.length ? "OK" : "MISMATCH";
  console.log(`Collection '${COLLECTION}': ${stored} points, expected ${allChunks.length}: ${status}`);
}

if (import.meta.main) await main();
