import assert from "node:assert/strict";
import { test } from "node:test";
import { ApiError } from "@google/genai";
import { retryDelay } from "../rag/llm.ts";

const error = (status: number, message = "") => new ApiError({ status, message });

test("waits as long as Gemini asks", () => assert.equal(retryDelay(error(429, "Please retry in 7.2s."), 0), 9));
test("waits longer each time", () => assert.deepEqual([0, 1].map((n) => retryDelay(error(503), n)), [15, 30]));
test("gives up on a used up daily limit", () => assert.equal(retryDelay(error(429, "Quota: GenerateRequestsPerDayPerProject"), 0), null));
test("gives up on a bad request", () => assert.equal(retryDelay(error(400), 0), null));
test("gives up after five tries", () => assert.equal(retryDelay(error(503), 4), null));
test("retries a dropped connection", () => assert.equal(retryDelay(new TypeError("fetch failed"), 0), 2));
