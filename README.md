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
