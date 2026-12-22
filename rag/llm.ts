import { ApiError, FinishReason, type GenerateContentParameters, type GenerateContentResponse, GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { ANSWER_MODEL } from "./config.ts";
import { reportWait, span } from "./trace.ts";
import { sleep } from "./utils.ts";

const ATTEMPTS = 5;
const TIMEOUT_MS = 60_000;
const MAX_OUTPUT_TOKENS = 4096;

let instance: GoogleGenAI | undefined;

export function client(): GoogleGenAI {
  instance ??= new GoogleGenAI({
    apiKey: process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY,
    httpOptions: { timeout: TIMEOUT_MS },
  });
  return instance;
}

export const isDailyLimit = (e: unknown) => e instanceof ApiError && e.status === 429 && /per\s?day/i.test(e.message);

/** Seconds to wait before trying again, or null if trying again won't help. */
export function retryDelay(e: unknown, attempt: number): number | null {
  if (attempt >= ATTEMPTS - 1 || isDailyLimit(e)) return null;
  if (e instanceof ApiError) {
    if (![429, 500, 503].includes(e.status)) return null;
    const asked = Number(/retry in ([\d.]+)s/i.exec(e.message)?.[1]); // Gemini often says how long
    return Math.min(60, asked ? Math.ceil(asked) + 1 : 15 * (attempt + 1));
  }
  const { name = "", message = "" } = e as Error;
  const dropped = name === "AbortError" || name === "TimeoutError" || message.includes("fetch failed");
  return dropped ? 2 * (attempt + 1) : null;
}

/** Run a Gemini call, waiting and retrying when it's busy. */
export async function withRetry<T>(call: () => Promise<T>, details: Record<string, unknown> = {}): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await call();
    } catch (e) {
      const wait = retryDelay(e, attempt);
      if (wait === null) throw e;
      details.retries = attempt + 1;
      details.waited = Number(details.waited ?? 0) + wait;
      console.log(`    Gemini ${e instanceof ApiError ? `returned ${e.status}` : "connection dropped"}, retrying in ${wait}s`);
      reportWait(wait);
      await sleep(wait);
    }
  }
}

export class ReplyError extends Error {
  override name = "ReplyError";
}

/** The one way to call the model: retries, a time limit, and token counts in the trace. */
export async function generate(purpose: string, request: Omit<GenerateContentParameters, "model">): Promise<GenerateContentResponse> {
  return span(`llm ${purpose}`, async (details) => {
    const response = await withRetry(() => client().models.generateContent({
      ...request,
      model: ANSWER_MODEL,
      config: { temperature: 0, maxOutputTokens: MAX_OUTPUT_TOKENS, ...request.config },
    }), details);
    const usage = response.usageMetadata;
    details.tokensIn = usage?.promptTokenCount ?? 0;
    details.tokensOut = (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0);
    const reason = response.promptFeedback?.blockReason ?? response.candidates?.[0]?.finishReason;
    if (reason && reason !== FinishReason.STOP) {
      details.finish = reason;
      throw new ReplyError(`Gemini stopped early: ${reason}`);
    }
    return response;
  });
}

/** Ask Gemini for a reply in the shape of `schema`. */
export async function askJson<T extends z.ZodType>(purpose: string, schema: T, system: string, prompt: string): Promise<z.infer<T>> {
  for (let attempt = 0; ; attempt++) {
    const response = await generate(purpose, {
      contents: prompt,
      config: { systemInstruction: system, responseMimeType: "application/json", responseJsonSchema: z.toJSONSchema(schema) },
    });
    try {
      return schema.parse(JSON.parse(response.text ?? ""));
    } catch {
      if (attempt) throw new ReplyError("Gemini's reply didn't have the expected shape");
    }
  }
}
