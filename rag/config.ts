/** Settings shared by every pipeline step. Change them here, nowhere else. */

import path from "node:path";
import { config as loadEnv } from "dotenv";

export const ROOT = path.resolve(import.meta.dirname, "..");
loadEnv({ path: path.join(ROOT, ".env"), quiet: true });

export const DOCS_DIR = path.join(ROOT, "docs");
export const INDEX_DIR = path.join(ROOT, "index"); // manifest + chunk preview (generated, not committed)

export const CHUNK_MAX_WORDS = 350; // a chunk never grows past this (except one oversized block)
export const CHUNK_MIN_WORDS = 40; // smaller sections are merged into the next one

export const EMBED_MODEL = "gemini-embedding-001";
export const EMBED_DIM = 768;
export const EMBED_BATCH = 50;

export const QDRANT_URL = process.env.QDRANT_URL ?? "http://localhost:6333";
export const COLLECTION = "kestrelbyte";
export const DENSE_VECTOR = "dense"; // meaning-based search
export const SPARSE_VECTOR = "bm25"; // keyword search (step 11)

// Payload fields we filter on later get an index in Qdrant.
export const FILTER_FIELDS = ["doc_id", "department", "doc_type", "status", "access", "region"] as const;

// ---- Steps 16-19: answering
export const TOP_K = 5; // chunks given to the model
export const CANDIDATES = 30; // per method, before hybrid merging
export const ANSWER_MODEL = process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";

// ---- Step 18: reranking
export const RERANK_MODEL = "Xenova/ms-marco-MiniLM-L-6-v2"; // ONNX copy of the cross-encoder, runs on CPU
export const RERANK_CANDIDATES = 30; // chunks the reranker reads per question
