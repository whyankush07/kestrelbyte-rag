# company-rag (TypeScript)

A TypeScript port of the Python app in `../company-rag`. It runs directly on Node 26 or Bun: there is no build step.

## Setup

```powershell
bun install
```

```powershell
docker compose up -d
```

Copy `.env.example` to `.env` and set `GEMINI_API_KEY`.

`docker-compose.yml` keeps Qdrant's data in this folder. If the Qdrant from `../company-rag` is already running, keep using it: it can serve both apps, and the ports would clash. This app has its own collection, `kestrelbyte_ts`, so the two never overwrite each other.

## Commands

Replace `node` with `bun` to run on Bun.

| Python | TypeScript |
| --- | --- |
| `python scripts/inventory.py` | `node scripts/inventory.ts` |
| `python -m rag.index [--dry-run] [--rebuild]` | `node rag/index.ts [--dry-run] [--rebuild]` |
| `python -m rag.verify_index` | `node rag/verify_index.ts` |
| `python -m rag.answer "..." --as employee_in` | `node rag/answer.ts "..." --as employee_in` |
| `python -m rag.evaluate --mode hybrid` | `node rag/evaluate.ts --mode hybrid` |

Type-check with `bun run typecheck`.

Ask a follow-up by passing the earlier messages, oldest first:

```powershell
node rag/answer.ts "What about India?" --history "How many vacation days do I get in Germany?" --history "28 working days."
```

## What happens to a question

1. `guard.ts` blocks empty, very long and prompt-injection messages. It makes no model call.
2. `router.ts` asks Gemini whether it's a `doc_question`, `out_of_scope` or `blocked`. Only a `doc_question` continues.
3. `rewrite.ts` turns a follow-up into a standalone question. It's skipped when there is no history.
4. `retrieval.ts` searches the chunks this user may see, and `rerank.ts` can re-order them.
5. `answer.ts` writes the answer with citations.

`prepare.ts` runs 1 to 3. The Python app doesn't have those steps.

## Libraries

| Python | TypeScript |
| --- | --- |
| google-genai | @google/genai |
| qdrant-client | @qdrant/js-client-rest |
| sentence-transformers | @huggingface/transformers (ONNX copy of the same model) |
| python-dotenv | dotenv |
| pyyaml | yaml |
| pydantic | zod |

## Differences from Python

- `rag/utils.ts` is new. It holds small helpers that Python's standard library provided.
- The reranker downloads its own ONNX model on first use. It does not share the Python model cache.
- Hybrid search can return tied chunks in a different order from one run to the next. Qdrant does this, so scores for `--mode hybrid` (MRR especially) move slightly between runs.
