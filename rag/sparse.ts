/**
 * Keyword (BM25) vectors. Chunks get term-frequency weights, questions get weight 1 per
 * distinct word, and Qdrant multiplies in IDF. Token ids come from a hash.
 */

import { createHash } from "node:crypto";
import { countBy, words } from "./utils.ts";

const K1 = 1.2;
const B = 0.75;

const STOPWORDS = new Set(
  words(`a an and are as at be by can do does for from has have how i if in is it its
me my no not of on or our so that the their them then there these this to was we what when where
which who why will with you your`),
);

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
