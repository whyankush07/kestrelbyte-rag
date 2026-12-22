/**
 * Step 18: rerank. Read each candidate next to the question and re-score it.
 *
 * Search compares two vectors that were made separately: the chunk was embedded
 * long before anyone asked the question. A cross-encoder reads the question and the
 * chunk TOGETHER, so it can tell "mentions laptops" from "says what to do when you
 * lose one". That is more accurate but too slow for a whole collection, so search
 * picks RERANK_CANDIDATES chunks first and the reranker only orders those.
 *
 * The final order combines both rankings. On our eval set the reranker alone lost
 * "Who is the CFO?" (it doesn't link CFO to "Chief Financial Officer" in a table),
 * which hybrid search had found. Combined, a chunk both agree on wins, and one
 * strong vote is enough to stay in.
 *
 * The model runs locally: no API key, no quota. The first run downloads it (~90 MB).
 */

import { AutoModelForSequenceClassification, AutoTokenizer } from "@huggingface/transformers";
import { RERANK_MODEL } from "./config.ts";
import type { Hit } from "./retrieval.ts";

const BATCH = 32;
const RANK_CONSTANT = 10; // lower = first places count more

async function load() {
  const [tokenizer, model] = await Promise.all([
    AutoTokenizer.from_pretrained(RERANK_MODEL),
    AutoModelForSequenceClassification.from_pretrained(RERANK_MODEL, { dtype: "fp32" }),
  ]);
  return { tokenizer, model };
}

let loaded: ReturnType<typeof load> | undefined;

/** Return the k best of `chunks`, which must arrive in search order (best first). */
export async function rerank(question: string, chunks: Hit[], k: number): Promise<Hit[]> {
  if (!chunks.length) return [];
  const { tokenizer, model } = await (loaded ??= load());
  const passages = chunks.map((c) => [c.title, c.headings.join(" > "), c.text].join("\n"));
  const scores: number[] = [];
  for (let start = 0; start < passages.length; start += BATCH) {
    const batch = passages.slice(start, start + BATCH);
    const inputs = tokenizer(Array(batch.length).fill(question), { text_pair: batch, padding: true, truncation: true });
    const { logits } = await model(inputs);
    scores.push(...Array.from(logits.data as Float32Array, Number)); // one raw score per pair
  }
  return combine(chunks, scores, k);
}

/** Merge the search order with the reranker's order. */
export function combine(chunks: Hit[], scores: number[], k: number): Hit[] {
  const byScore = chunks.map((_, i) => i).sort((a, b) => scores[b] - scores[a]);
  const rerankPlace = new Map(byScore.map((i, place) => [i, place]));
  return chunks
    .map((c, i) => ({
      ...c,
      search_score: c.score,
      rerank_score: scores[i],
      score: 1 / (RANK_CONSTANT + i) + 1 / (RANK_CONSTANT + rerankPlace.get(i)!),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}
