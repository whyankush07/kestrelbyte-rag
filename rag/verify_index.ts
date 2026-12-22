/**
 * Step 12: check the index before any LLM is involved.
 *
 *     node rag/verify_index.ts
 *
 * 1. Counts: every document in the manifest has exactly its chunks in Qdrant.
 * 2. Payload: filter fields are present on every point.
 * 3. Sample searches: the same questions through dense (meaning) and sparse
 *    (keyword) search, side by side, with scores. No filters yet, on purpose:
 *    you should see superseded or restricted chunks show up here. Step 16 fixes that.
 */

import { QdrantClient } from "@qdrant/js-client-rest";
import { COLLECTION, DENSE_VECTOR, FILTER_FIELDS, QDRANT_URL, SPARSE_VECTOR } from "./config.ts";
import { embed } from "./embeddings.ts";
import { loadManifest, type Manifest, type Payload } from "./index.ts";
import * as sparse from "./sparse.ts";
import { countBy } from "./utils.ts";

const TOP_K = 5;

// [question, document that should come first]
const SAMPLES: [string, string][] = [
  ["How many vacation days do I get in India?", "people-pto-policy-v3"],
  ["How much does the Team plan cost?", "sales-pricing-2026"],
  ["KB-4021", "support-kb-4021"],
  ["Customer agent log says clock skew detected", "support-kb-3307"],
  ["Can I take a taxi home after working late?", "finance-travel-expense-policy"],
  ["How fast must the status page be updated in a SEV1?", "engineering-incident-management"],
  ["What is the salary range for a senior engineer?", "people-compensation-bands"],
  ["Who approves an expense claim of 1200 euros?", "finance-travel-expense-policy"],
];

async function checkCounts(qdrant: QdrantClient, manifest: Manifest): Promise<void> {
  const { points } = await qdrant.scroll(COLLECTION, { limit: 10_000, with_payload: true, with_vector: false });
  const payloads = points.map((p) => p.payload as unknown as Payload);
  const perDoc = countBy(payloads.map((p) => p.doc_id));
  let problems = 0;
  for (const [docId, info] of Object.entries(manifest.docs)) {
    if ((perDoc.get(docId) ?? 0) !== info.chunks.length) {
      console.log(`  ✗ ${docId}: ${perDoc.get(docId) ?? 0} points, manifest says ${info.chunks.length}`);
      problems++;
    }
  }
  for (const docId of perDoc.keys()) {
    if (!(docId in manifest.docs)) {
      console.log(`  ✗ ${docId}: in Qdrant but not in the manifest (orphan)`);
      problems++;
    }
  }
  const missing = payloads.flatMap((p) =>
    FILTER_FIELDS.filter((f) => p[f] == null || p[f] === "").map((f) => [p.chunk_id, f]),
  );
  for (const [chunkId, field] of missing) console.log(`  ✗ ${chunkId}: missing payload field ${field}`);
  console.log(
    `1-2. ${points.length} points, ${perDoc.size} documents: ` +
      (!problems && !missing.length ? "all counts and payloads OK" : "PROBLEMS above"),
  );
}

function show(label: string, hits: { payload?: unknown; score: number }[], expected: string): number {
  const found = hits.map((h) => h.payload as Payload);
  const rank = found.findIndex((p) => p.doc_id === expected) + 1;
  const top = hits.slice(0, 3).map((h, i) => `${found[i].chunk_id} (${h.score.toFixed(2)})`);
  console.log(`   ${label.padEnd(7)} ${rank ? `rank ${rank}` : "MISS  "}  ${top.join("  ")}`);
  return rank;
}

async function sampleSearches(qdrant: QdrantClient): Promise<void> {
  console.log(`\n3. Sample searches (top ${TOP_K}, showing the first 3)`);
  const vectors = await embed(SAMPLES.map(([q]) => q), "RETRIEVAL_QUERY");
  const found = { dense: 0, sparse: 0 };
  for (const [i, [question, expected]] of SAMPLES.entries()) {
    console.log(`\n   Q: ${question}   [expect ${expected}]`);
    const dense = await qdrant.query(COLLECTION, {
      query: vectors[i], using: DENSE_VECTOR, limit: TOP_K, with_payload: true,
    });
    const keyword = await qdrant.query(COLLECTION, {
      query: sparse.queryVector(question), using: SPARSE_VECTOR, limit: TOP_K, with_payload: true,
    });
    if (show("dense", dense.points, expected)) found.dense++;
    if (show("sparse", keyword.points, expected)) found.sparse++;
  }
  console.log(
    `\n   Expected document in top ${TOP_K}: dense ${found.dense}/${SAMPLES.length}, ` +
      `sparse ${found.sparse}/${SAMPLES.length}`,
  );
}

async function main(): Promise<void> {
  const qdrant = new QdrantClient({ url: QDRANT_URL });
  const manifest = loadManifest();
  if (!manifest || !(await qdrant.collectionExists(COLLECTION)).exists) {
    console.error("No index yet: run node rag/index.ts first.");
    process.exit(1);
  }
  console.log(
    `Collection '${COLLECTION}', model ${manifest.embed_model} (${manifest.embed_dim} dims), ` +
      `indexed ${manifest.updated}\n`,
  );
  await checkCounts(qdrant, manifest);
  await sampleSearches(qdrant);
}

if (import.meta.main) await main();
