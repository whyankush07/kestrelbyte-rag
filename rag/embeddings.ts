import { EMBED_BATCH, EMBED_DIM, EMBED_MODEL } from "./config.ts";
import { client, withRetry } from "./llm.ts";
import { span } from "./trace.ts";

export type TaskType = "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY";

/** taskType: RETRIEVAL_DOCUMENT for chunks, RETRIEVAL_QUERY for questions. */
export async function embed(texts: string[], taskType: TaskType): Promise<number[][]> {
  return span("embed", async (details) => {
    details.texts = texts.length;
    const vectors: number[][] = [];
    for (let start = 0; start < texts.length; start += EMBED_BATCH) {
      const batch = texts.slice(start, start + EMBED_BATCH);
      const result = await withRetry(() => client().models.embedContent({
        model: EMBED_MODEL,
        contents: batch,
        config: { taskType, outputDimensionality: EMBED_DIM },
      }), details);
      vectors.push(...result.embeddings!.map((embedding) => embedding.values!));
    }
    if (vectors.length !== texts.length) throw new Error(`Got ${vectors.length} embeddings for ${texts.length} texts`);
    return vectors;
  });
}
