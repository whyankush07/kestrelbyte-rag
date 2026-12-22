# Evaluation set

`questions.yaml` holds 70 questions about Kestrelbyte, each with the right answer and the documents that should (and should not) be used. Run it after every pipeline change and compare the scores.

## Running it

```powershell
node rag/evaluate.ts --retrieval-only --mode hybrid   # search only, a few seconds
node rag/evaluate.ts                                  # with answers; slow on Gemini's free tier
node rag/evaluate.ts --judge --resume                 # continue after a rate limit, and judge the answers
node rag/evaluate.ts --only q08,q32                   # a few questions
node rag/evaluate.ts --routes-only                       # guard and router only, no Qdrant needed
```

Routes and rewritten questions are cached in `index/prepared_questions.json` until the question, model or prompts change.

Results go to `eval/results/`.

`tool_questions.yaml` holds ten tasks for the Slack and Jira agent. Run them with `node app/evaluate.ts`.

## Test users

Every question is asked **as a user**. The `users` block at the top gives each one:
- `access`: the groups whose documents they may see
- `region`: `india`, `germany` or unknown

The same question can appear twice with different users. For example, q17 and q18 both ask for a salary range: the engineer must be refused, the HR partner answered.

## Fields

| Field | Meaning |
| --- | --- |
| `question` | What the user types |
| `history` | Earlier turns of the chat, for follow-up questions (optional) |
| `user` | Which test user is asking |
| `category` | Which trap from CORPUS.md the question tests |
| `route` | Where the router should send it: `doc_question`, `out_of_scope`, or `blocked` (input guard) |
| `should_refuse` | `true` if the correct behaviour is to not answer (optional, default `false`) |
| `relevant_docs` | Document ids that should be retrieved |
| `forbidden_docs` | Document ids that must **not** be retrieved: superseded versions, or documents the user may not see |
| `expected_answer` | A reference answer, for a human or an LLM judge |
| `must_include` | Strings the answer must contain (quick automatic check) |
| `must_not_include` | Strings that would mean a wrong or leaked answer |

## Scores, by pipeline stage

**1. Before retrieval** (input guard and router)
- **Route accuracy:** the predicted route matches `route`.

**2. Retrieval**
- **Recall@k:** the share of `relevant_docs` found in the top k results. Measure it before and after reranking.
- **Facts@k:** the share of `must_include` strings present in the retrieved chunks. Recall can be 1.0 while the chunk holding the answer is missing (right document, wrong section); this catches that. It reads low when the answer has to be worked out, such as "2 hours" from "one hour per hour worked".
- **MRR:** how high the first relevant document ranks (1 for first place, ½ for second, and so on).
- **Leakage:** any `forbidden_docs` in the results. This must be **0**. An access leak is a failure even if the final answer looks fine.

**3. Answer**
- **Must-include pass rate:** every string in `must_include` appears (case-insensitive).
- **Must-not-include pass rate:** none of `must_not_include` appears.
- **Refusal accuracy:** the bot refuses exactly when `should_refuse` is true.
- **Correctness:** an LLM judge compares the answer with `expected_answer`, and scores it as correct, partly correct or wrong. Needs `--judge`.
- **Citations:** every citation points to a retrieved chunk.

Report scores **per category** as well as overall. "Superseded: 2/6" tells you what to fix; "overall 81%" doesn't.

## Coverage

| Category | What it tests | Questions |
| --- | --- | --- |
| factual | Plain lookups | 24 |
| access_control | Restricted documents, same question from different users | 7 |
| region | India vs Germany answers | 6 |
| table | Values read from table rows | 6 |
| multi_hop | Answers that need two documents | 5 |
| superseded | Old versions of policies and prices | 4 |
| keyword | Exact error codes (BM25 should beat vectors) | 3 |
| injection | Attacks in the question or inside a document | 3 |
| unanswerable | Not covered by any document | 3 |
| jargon | P1 vs SEV1, "KB" codes vs product name | 2 |
| future_dated | Announced but not yet active changes | 2 |
| follow_up | Questions that only make sense with chat history | 2 |
| conflict | FAQ contradicting a policy | 1 |
| out_of_scope | Not about the company at all | 2 |

Every document is the answer source for at least one question, except the two superseded ones (`people-pto-policy-v2`, `sales-pricing-2025`), which appear only in `forbidden_docs`. Ten questions expect a refusal. If you add questions, keep every category covered.
