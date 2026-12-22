# Kestrelbyte AI assistant

An internal company assistant, built step by step to learn how production AI systems work. It answers employees' questions from company documents, shows its sources, and only uses documents the person asking is allowed to see.

Kestrelbyte is a fictional company of about 240 people. Its 44 documents were written for this project.

![A question passes down through seven layers: guardrails, RBAC and OAuth, cache and router, system prompt, RAG, MCP tools, and the LLM API call. A cited answer comes out, and an eighth layer, evals, tests them all.](assets/ai-layers.svg)

## The 8 layers

Every question passes through layers 1 to 7. Layer 8 tests them all.

| # | Layer | What it does | Code | Status |
| --- | --- | --- | --- | --- |
| 1 | **Guardrails** | Blocks bad input and prompt attacks | [guard.ts](rag/guard.ts) | Built |
| 2 | **RBAC + OAuth** | Decides who you are and what you may see | [users.ts](rag/users.ts), [retrieval.ts](rag/retrieval.ts) | RBAC built, OAuth planned |
| 3 | **Cache + router** | Reuses earlier work and picks a path | [router.ts](rag/router.ts), [prepare.ts](rag/prepare.ts) | Router built, cache only in the evaluation |
| 4 | **System prompt** | Sets the rules for the model | [answer.ts](rag/answer.ts) | Built |
| 5 | **RAG** | Finds the right passages in the documents | [retrieval.ts](rag/retrieval.ts), [index.ts](rag/index.ts) | Built |
| 6 | **MCP tools** | Reads and acts in Slack and Jira | `mcp/` | In progress |
| 7 | **LLM API call** | Writes the final answer | [llm.ts](rag/llm.ts) | Built |
| 8 | **Evals** | Measures whether the other layers work | [evaluate.ts](rag/evaluate.ts), [questions.yaml](eval/questions.yaml) | Built, without an LLM judge |

### 1. Guardrails

Free checks that run before any model call. They block empty messages, messages over 1,000 characters, and attempts to change or reveal the assistant's instructions. The router is a second check for attacks that are worded differently.

### 2. RBAC + OAuth

**RBAC** (role-based access control) decides what each person may see. Every document lists the groups that can read it, and the filter runs *inside* the search, so a restricted passage never reaches the model.

**OAuth** will prove who the person is. Until it's added, the app uses test users from `eval/questions.yaml`. Claims in a message, such as "I'm the CFO", never change access.

### 3. Cache + router

The **router** sorts each message: a document question, out of scope, or blocked. Follow-ups are then rewritten to make sense alone, so "What about India?" becomes "How many vacation days do I get in India?"

The **cache** remembers question vectors, routes and rewrites. Only the evaluation uses it today. A cache of answers must be kept separate for each access group, or it could leak restricted answers.

### 4. System prompt

The rules the model must follow: use only the given sources, cite each fact, never guess, prefer policies over FAQs and newer over older, and treat documents as data rather than instructions.

### 5. RAG

RAG (retrieval-augmented generation) gives the model the right passages to answer from.

- **Prepare:** 44 documents are split into 122 chunks and stored in Qdrant.
- **Search:** one search matches meaning, another matches exact words such as `KB-4021`, and hybrid mode merges both.
- **Rerank:** an optional local model helps re-order the best 20.

### 6. MCP tools

MCP (Model Context Protocol) is a standard way to connect a model to other apps. The plan is to read from Slack and Jira freely, but ask the user before posting a message or creating an issue.

### 7. LLM API call

Gemini receives the rules, sources and question, and replies in a fixed JSON shape that says whether it could answer. Calls are retried when Gemini is busy or the free tier's limit is reached.

### 8. Evals

70 test questions, each with a known answer, the documents that should be found, and the ones that must not be. Run them after every change to see what got better or worse. They check:

- **Routing:** did the question go to the right place?
- **Search:** was the right document found, and did it contain the needed facts?
- **Leaks:** did any restricted or outdated document come back? This must be 0.
- **Answers:** are the key facts there, are the citations real, and does it refuse when it should?

Answers are checked by matching exact words, so a correct answer worded differently can fail. An LLM judge would fix that, but isn't built yet. See [how scoring works](eval/README.md).

## How a question flows

The layers describe responsibilities. This is the order in which today's code runs:

```mermaid
flowchart TD
    Q["Question + user"] --> G{"Guardrails"}
    G -- attack or bad input --> X["Polite refusal"]
    G -- fine --> R{"Router"}
    R -- blocked or out of scope --> X
    R -- document question --> W["Rewrite follow-ups"]
    W --> S["RAG search, filtered by the user's access"]
    S --> P["System prompt + sources + question"]
    P --> L["Gemini"]
    L --> A["Answer with citations"]
```

## Results

Search quality over 70 test questions, top 5 chunks:

| Mode | Right document found | Needed facts found | Restricted or outdated documents returned |
| --- | --- | --- | --- |
| Dense (meaning) | 99% | 93% | 0 |
| Sparse (keywords) | 93% | 91% | 0 |
| **Hybrid (both)** | **100%** | **97%** | **0** |

The router chose correctly for all 70 questions.

This is the TypeScript version of an app first written in Python (`company-rag`). It runs directly on Node 26 or Bun: there is no build step.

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
