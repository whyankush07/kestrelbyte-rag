import { ApiError } from "@google/genai";
import { z } from "zod";
import { ANSWER_MODEL } from "./config.ts";
import { client } from "./embeddings.ts";
import { sleep } from "./utils.ts";

/** Ask Gemini for a reply in the shape of `schema`, waiting and retrying when it's busy. */
export async function askJson<T extends z.ZodType>(schema: T, system: string, prompt: string): Promise<z.infer<T>> {
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await client().models.generateContent({
        model: ANSWER_MODEL,
        contents: prompt,
        config: {
          systemInstruction: system,
          temperature: 0,
          responseMimeType: "application/json",
          responseJsonSchema: z.toJSONSchema(schema),
        },
      });
      return schema.parse(JSON.parse(response.text ?? ""));
    } catch (e) {
      if (!(e instanceof ApiError) || ![429, 500, 503].includes(e.status) || attempt === 4) throw e;
      const wait = 15 * (attempt + 1);
      console.log(`    Gemini returned ${e.status}, retrying in ${wait}s`);
      await sleep(wait);
    }
  }
}
