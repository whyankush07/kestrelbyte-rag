/**
 * Step 11: keyword (BM25) vectors, built by hand so you can see how they work.
 *
 * A sparse vector is a list of (token id, weight) pairs, only for words that occur.
 * - Chunks get BM25 term-frequency weights: a word counts more if it appears often
 *   in the chunk, with diminishing returns, and less in long chunks.
 * - Questions get weight 1 for each distinct word.
 * - Qdrant multiplies in IDF itself (Modifier.IDF on the collection), so rare words
 *   like "kb-4021" score much higher than common ones like "policy".
 *
 * Token ids come from a hash, so no vocabulary file is needed.
 */

import { createHash } from "node:crypto";
import { countBy, words } from "./utils.ts";

const K1 = 1.2; // how fast repeated words stop adding score
const B = 0.75; // how much long chunks are penalised

const STOPWORDS = new Set(
  words(`a an and are as at be by can do does for from has have how i if in is it its
me my no not of on or our so that the their them then there these this to was we what when where
which who why will with you your`),
);

// words, numbers and codes like kb-4021, http.server.duration, 13:30
const TOKEN = /[a-z0-9]+(?:[-_.:][a-z0-9]+)*/g;

export interface SparseVector {
  indices: number[];
  values: number[];
}

export function tokenize(text: string): string[] {
  const tokens: string[] = [];
  for (const token of text.toLowerCase().match(TOKEN) ?? []) {
    if (STOPWORDS.has(token)) continue;
    tokens.push(token);
    const parts = token.split(/[-_.:]/);
    // "kb-4021" also matches "kb" and "4021"
    if (parts.length > 1) tokens.push(...parts.filter((p) => !STOPWORDS.has(p)));
  }
  return tokens;
}

export function tokenId(token: string): number {
  return createHash("md5").update(token).digest().readUInt32LE(0) & 0x7fffffff;
}

function toVector(weights: Map<number, number>): SparseVector {
  const indices = [...weights.keys()].sort((a, b) => a - b);
  return { indices, values: indices.map((i) => weights.get(i)!) };
}

export function documentVector(text: string, avgLength: number): SparseVector {
  const tokens = tokenize(text);
  const lengthNorm = 1 - B + (B * tokens.length) / avgLength;
  const weights = new Map<number, number>();
  for (const [token, tf] of countBy(tokens)) {
    const id = tokenId(token);
    weights.set(id, (weights.get(id) ?? 0) + (tf * (K1 + 1)) / (tf + K1 * lengthNorm));
  }
  return toVector(weights);
}

export function queryVector(text: string): SparseVector {
  return toVector(new Map(tokenize(text).map((t) => [tokenId(t), 1])));
}

export function averageLength(texts: string[]): number {
  return texts.reduce((sum, t) => sum + tokenize(t).length, 0) / Math.max(texts.length, 1);
}
