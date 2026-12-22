/** Step 8: dense embeddings with Gemini (model and size pinned in config.ts). */

import { ApiError, GoogleGenAI } from "@google/genai";
import { EMBED_BATCH, EMBED_DIM, EMBED_MODEL } from "./config.ts";
import { sleep } from "./utils.ts";

let instance: GoogleGenAI | undefined;

export function client(): GoogleGenAI {
  instance ??= new GoogleGenAI({ apiKey: process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY });
  return instance;
}

export type TaskType = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

/** taskType: RETRIEVAL_DOCUMENT for chunks, RETRIEVAL_QUERY for questions. */
export async function embed(texts: string[], taskType: TaskType): Promise<number[][]> {
  const vectors: number[][] = [];
  for (let start = 0; start < texts.length; start += EMBED_BATCH) {
    const batch = texts.slice(start, start + EMBED_BATCH);
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await client().models.embedContent({
          model: EMBED_MODEL,
          contents: batch,
          config: { taskType, outputDimensionality: EMBED_DIM },
        });
        vectors.push(...result.embeddings!.map((embedding) => embedding.values!));
        break;
      } catch (e) {
        if (!(e instanceof ApiError) || e.status !== 429 || attempt === 5) throw e;
        const wait = 15 * (attempt + 1);
        console.log(`    rate limited, retrying in ${wait}s`);
        await sleep(wait);
      }
    }
  }
  return vectors;
}
