import path from "node:path";
import { config as loadEnv } from "dotenv";

export const ROOT = path.resolve(import.meta.dirname, "..");
loadEnv({ path: path.join(ROOT, ".env"), quiet: true });

export const DOCS_DIR = path.join(ROOT, "docs");
export const INDEX_DIR = path.join(ROOT, "index");

export const LOG_DIR = path.join(ROOT, "logs");

export const CHUNK_MAX_WORDS = 350;
export const CHUNK_MIN_WORDS = 40;

export const EMBED_MODEL = "gemini-embedding-001";
export const EMBED_DIM = 768;
export const EMBED_BATCH = 50;

export const QDRANT_URL = process.env.QDRANT_URL ?? "http://localhost:6333";
export const COLLECTION = "kestrelbyte_ts";
export const DENSE_VECTOR = "dense";
export const SPARSE_VECTOR = "bm25";

export const FILTER_FIELDS = ["doc_id", "department", "doc_type", "status", "access", "region"] as const;

export const MAX_QUESTION_CHARS = 1000;
export const HISTORY_MESSAGES = 6;

/** Addresses at these domains are shown. All others count as personal data. */
export const COMPANY_EMAIL_DOMAINS = ["kestrelbyte.example"];

export const DEFAULT_MODE = "hybrid";
export const TOP_K = 5;
export const CANDIDATES = 30;
export const ANSWER_MODEL = process.env.GEMINI_MODEL ?? "gemini-3.5-flash-lite";

export const RERANK_MODEL = "Xenova/ms-marco-MiniLM-L-6-v2";
export const RERANK_CANDIDATES = 20;
