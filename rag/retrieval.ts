/**
 * Search only what the user may see, then optionally rerank.
 *
 * Search modes:
 *     dense    meaning only (the baseline)
 *     sparse   keywords only
 *     hybrid   both, merged by rank (Reciprocal Rank Fusion)
 *     rerank   hybrid finds 20 candidates, a cross-encoder helps pick the best k
 */

import { QdrantClient, type Schemas } from "@qdrant/js-client-rest";
import {
  CANDIDATES, COLLECTION, DEFAULT_MODE, DENSE_VECTOR, QDRANT_URL, RERANK_CANDIDATES, SPARSE_VECTOR, TOP_K,
} from "./config.ts";
import { embed } from "./embeddings.ts";
import type { Payload } from "./index.ts";
import * as sparse from "./sparse.ts";
import { span } from "./trace.ts";
import type { User } from "./users.ts";

export const MODES = ["dense", "sparse", "hybrid", "rerank"] as const;
export type Mode = (typeof MODES)[number];
export const isMode = (value: string): value is Mode => (MODES as readonly string[]).includes(value);

export type Hit = Payload & { score: number; search_score?: number; rerank_score?: number };

let instance: QdrantClient | undefined;

function database(): QdrantClient {
  instance ??= new QdrantClient({ url: QDRANT_URL });
  return instance;
}

/**
 * Limits a search to current documents the user may see. Qdrant applies it during the search.
 * Region isn't filtered: it goes into the prompt instead.
 */
function accessFilter(user: User): Schemas["Filter"] {
  return {
    must: [
      { key: "access", match: { any: [...user.access] } },
      { key: "status", match: { value: "current" } },
    ],
  };
}

/**
 * Return the k best chunks as payloads plus 'score'.
 * `vector` lets the eval embed all its questions in one batch.
 */
export async function search(
  question: string,
  user: User,
  mode: Mode = DEFAULT_MODE,
  k: number = TOP_K,
  vector?: number[],
): Promise<Hit[]> {
  if (!isMode(mode)) throw new Error(`mode must be one of ${MODES.join(", ")}`);
  if (mode === "rerank") {
    const { rerank } = await import("./rerank.ts");
    return rerank(question, await search(question, user, "hybrid", RERANK_CANDIDATES, vector), k);
  }
  if (mode !== "sparse" && !vector) [vector] = await embed([question], "RETRIEVAL_QUERY");
  const allowed = accessFilter(user);

  let request: Schemas["QueryRequest"];
  if (mode === "hybrid") {
    request = {
      prefetch: [
        { query: vector!, using: DENSE_VECTOR, filter: allowed, limit: CANDIDATES },
        { query: sparse.queryVector(question), using: SPARSE_VECTOR, filter: allowed, limit: CANDIDATES },
      ],
      query: { fusion: "rrf" },
      limit: k,
    };
  } else {
    request = {
      query: mode === "dense" ? vector! : sparse.queryVector(question),
      using: mode === "dense" ? DENSE_VECTOR : SPARSE_VECTOR,
      filter: allowed,
      limit: k,
    };
  }
  return span("search", async (details) => {
    const result = await database().query(COLLECTION, { ...request, with_payload: true });
    const hits = result.points.map((point) => ({ ...(point.payload as unknown as Payload), score: point.score }));
    Object.assign(details, { mode, chunks: hits.map((h) => h.chunk_id) });
    return hits;
  });
}
