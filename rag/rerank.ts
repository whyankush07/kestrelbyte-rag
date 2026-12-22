/**
 * Rerank: a cross-encoder reads each candidate together with the question and re-scores it.
 * The final order combines the search ranking and the reranker's ranking.
 *
 * The model runs locally: no API key, no quota. The first run downloads it (~90 MB).
 */

import { AutoModelForSequenceClassification, AutoTokenizer } from "@huggingface/transformers";
import { RERANK_MODEL } from "./config.ts";
import type { Hit } from "./retrieval.ts";

const BATCH = 32;
const RANK_CONSTANT = 10;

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
    scores.push(...Array.from(logits.data as Float32Array, Number));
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
