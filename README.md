# Kestrelbyte AI assistant

An internal company assistant, built step by step to learn how production AI systems work. It answers employees' questions from company documents, shows its sources, and only uses documents the person asking is allowed to see.

Kestrelbyte is a fictional company of about 240 people. Its 44 documents were written for this project.

![A question passes down through seven layers: guardrails, RBAC and OAuth, cache and router, system prompt, RAG, MCP tools, and the LLM API call. A cited answer comes out, and an eighth layer, evals, tests them all.](assets/ai-layers.svg)

## The 8 layers

Every question passes through layers 1 to 7. Layer 8 tests them all.

| # | Layer | What it does | Code | Status |
| --- | --- | --- | --- | --- |
| 1 | **Guardrails** | Blocks attacks, hides private data | [guard.ts](rag/guard.ts), [redact.ts](rag/redact.ts) | Built |
| 2 | **RBAC + OAuth** | Decides who you are and what you may see | [access.ts](rag/access.ts), [auth.ts](app/auth.ts), [access.yaml](config/access.yaml) | Built |
| 3 | **Cache + router** | Reuses earlier work and picks a path | [cache.ts](rag/cache.ts), [router.ts](rag/router.ts), [prepare.ts](rag/prepare.ts) | Built |
| 4 | **System prompt** | Sets the rules for the model | [prompts.ts](rag/prompts.ts) | Built |
| 5 | **RAG** | Finds the right passages in the documents | [retrieval.ts](rag/retrieval.ts), [index.ts](rag/index.ts) | Built |
| 6 | **MCP tools** | Reads and acts in Slack and Jira | [mcp/server.ts](mcp/server.ts), [app/agent.ts](app/agent.ts) | Built |
| 7 | **LLM API call** | Writes the final answer | [llm.ts](rag/llm.ts) | Built |
| 8 | **Evals + observability** | Measures whether the other layers work | [evaluate.ts](rag/evaluate.ts), [app/evaluate.ts](app/evaluate.ts), [trace.ts](rag/trace.ts), [report.ts](app/report.ts) | Built |

### 1. Guardrails

**Before the model**, free checks block empty messages, messages over 1,000 characters, and jailbreaks: attempts to change or reveal the assistant's instructions, or to switch off its rules. They also catch attacks written with s p a c e s, invisible characters or base64. The router is a second check for attacks that are worded differently.

**Private data** is replaced with a label such as `[phone number hidden]`: email addresses outside the company, phone, card, bank account, Aadhaar and PAN numbers, passwords and keys. This happens in three places:

- your message, before Gemini sees it
- Slack and Jira results, before Gemini sees them
- the answer, before you see it

**After the model**, an answer that repeats the assistant's own instructions is replaced.

These checks look for patterns, so they don't find names, home addresses or every possible attack. That's why access is enforced in code, and changes need approval: a successful jailbreak still can't open a restricted document.

### 2. RBAC + OAuth

**RBAC** (role-based access control) decides what each person may see. Every document lists the groups that can read it, and the filter runs *inside* the search, so a restricted passage never reaches the model.

[access.yaml](config/access.yaml) does the same for each Slack channel and Jira project, with separate rules for reading and writing. The MCP server checks them on every call.

**OAuth** proves who the person is, using an OpenID Connect provider such as Google. Without it, you pick one of the test users from `eval/questions.yaml`. Claims in a message, such as "I'm the CFO", never change access.

### 3. Cache + router

The **router** sorts each message: a document question, a Slack or Jira task, out of scope, or blocked. Follow-ups are then rewritten to make sense alone, so "What about India?" becomes "How many vacation days do I get in India?"

The **cache** remembers routes, rewrites and answers for an hour, in memory only. An answer is reused only for the same question by someone with the same access groups and region, on the same day, with the same documents, prompts and model. Otherwise it could leak a restricted answer or show an old one.

### 4. System prompt

All prompts are in [one file](rag/prompts.ts). The main rules for answers: use only the given sources, cite each fact, never guess, prefer policies over FAQs and newer over older, and treat documents as data rather than instructions.

### 5. RAG

RAG (retrieval-augmented generation) gives the model the right passages to answer from.

- **Prepare:** 44 documents are split into 122 chunks and stored in Qdrant.
- **Search:** one search matches meaning, another matches exact words such as `KB-4021`, and hybrid mode merges both.
- **Rerank:** an optional local model helps re-order the best 20.

### 6. MCP tools

MCP (Model Context Protocol) is a standard way to connect a model to other apps. The app starts [its own MCP server](mcp/server.ts), which has eight tools:

| | Reads, runs straight away | Changes, waits for your approval |
| --- | --- | --- |
| **Slack** | List channels, read a channel, search messages | Post a message |
| **Jira** | Search issues, read an issue | Create an issue, add a comment |

For a tool task, an **agent** calls the model in a loop. The model picks a tool, sees the result, and decides what to do next. Searching the documents is one of its tools, so it can handle "look up the refund policy and post a summary in #ask-finance".

- **Approval:** the app shows the exact text first, and runs exactly that, once. It warns you if the chat has read restricted documents.
- **Limits:** each person can only use the channels and projects that `config/access.yaml` opens to them.
- **Demo data:** without tokens, Slack and Jira are pretend ones, saved in `data/demo-workspace.json`. Delete that file to start again.

Slack and Jira see one bot account, not the person. Every approved change is therefore written to `logs/audit.jsonl` with the person's name.

### 7. LLM API call

Gemini receives the rules, sources and question, and replies in a fixed JSON shape that says whether it could answer. Every call goes through [one function](rag/llm.ts), which adds a 60-second limit, retries when Gemini is busy, and counts tokens. It waits as long as Gemini asks, and stops at once when the daily limit is used up.

### 8. Evals + observability

**Evals** test the app before you use it. There are 70 test questions, each with a known answer, the documents that should be found, and the ones that must not be. Run them after every change to see what got better or worse. They check:

- **Routing:** did the question go to the right place?
- **Search:** was the right document found, and did it contain the needed facts?
- **Leaks:** did any restricted or outdated document come back? This must be 0.
- **Answers:** are the key facts there, are the citations real, and does it refuse when it should?

Answers are checked by matching exact words, so a correct answer worded differently can fail. Add `--judge` to let Gemini compare the meaning too. It's the same model that wrote the answers, so read its verdicts critically. See [how scoring works](eval/README.md).

The agent has its own ten test tasks in [tool_questions.yaml](eval/tool_questions.yaml), including a Jira issue with a hidden instruction. They use demo data and never approve a change.

**Observability** shows what happens in real use. Each message leaves a trace in `logs/`: its route, every step with its time, tokens, retries, errors, and what was hidden. `node app/report.ts` sums them up, together with the "Was this helpful?" votes. Questions and answers are only stored if you set `TRACE_CONTENT=true`, with private data hidden. Traces are deleted after 30 days.

## How a question flows

The layers describe responsibilities. This is the order in which today's code runs:

```mermaid
flowchart TD
    Q["Question + user"] --> G{"Guardrails"}
    G -- attack or bad input --> X["Polite refusal"]
    G -- fine, private data hidden --> R{"Router"}
    R -- blocked or out of scope --> X
    R -- Slack or Jira task --> T
    R -- document question --> W["Rewrite follow-ups"]
    W --> C{"Answered before, same access?"}
    C -- yes --> A
    C -- no --> S["RAG search, filtered by the user's access"]
    S --> P["System prompt + sources + question"]
    P --> L["Gemini"]
    L --> O["Hide private data, check for leaks"]
    O --> A["Answer with citations"]
    T["Agent: Gemini picks a tool"] -- read or search documents --> T
    T -- change --> U{"You approve?"}
    U -- yes, run it --> T
    U -- no --> T
    T -- finished --> O
```

## Results

Search quality over 70 test questions, top 5 chunks:

| Mode | Right document found | Needed facts found | Restricted or outdated documents returned |
| --- | --- | --- | --- |
| Dense (meaning) | 99% | 93% | 0 |
| Sparse (keywords) | 93% | 91% | 0 |
| **Hybrid (both)** | **100%** | **97%** | **0** |

The router chose correctly for all 70 questions.

## Run it

You need Node 26, Bun, Docker and a free [Gemini API key](https://aistudio.google.com/apikey). The TypeScript runs directly, with no build step.

1. Install the packages:

```powershell
bun install
```

2. Copy `.env.example` to `.env` and set `GEMINI_API_KEY`.

3. Start Qdrant, the database. Skip this if another Qdrant is already running on port 6333:

```powershell
docker compose up -d
```

4. Load the documents:

```powershell
node rag/index.ts
```

5. Start the app, then open http://localhost:3000:

```powershell
node app/server.ts
```

### Connect your own Slack and Jira

Each is optional, and works without the other. Put the values in `.env`, list your channels and projects in [config/access.yaml](config/access.yaml), then restart the app.

**Slack:** [create an app](https://api.slack.com/apps), give its bot the scopes `channels:read`, `channels:history`, `chat:write` and `users:read`, install it, and invite the bot to each channel. Only public channels work.

```text
SLACK_BOT_TOKEN=xoxb-...
```

**Jira Cloud:** [create an API token](https://id.atlassian.com/manage-profile/security/api-tokens).

```text
JIRA_BASE_URL=https://your-site.atlassian.net
JIRA_EMAIL=you@example.com
JIRA_API_TOKEN=...
```

### Turn on sign-in

1. Create a web app at your provider, for example a [Google OAuth client](https://console.cloud.google.com/apis/credentials). Set its redirect address to `http://localhost:3000/callback`.
2. Add the values to `.env`:

```text
OIDC_ISSUER=https://accounts.google.com
OIDC_CLIENT_ID=...
OIDC_CLIENT_SECRET=...
```

3. Add yourself to `config/access.yaml` by email address, then restart the app. Test users are now switched off.

## Commands

| Command | What it does |
| --- | --- |
| `node app/server.ts` | Start the web app |
| `node app/report.ts` | Show usage, speed, errors and feedback. Add `--days 1` for today |
| `bun run test` | Test guardrails, access, sign-in and retries. Free: no Gemini calls |
| `node app/evaluate.ts` | Test the agent on its ten tool tasks |
| `node rag/answer.ts "..." --as employee_in` | Ask as a test user, in the terminal |
| `node rag/index.ts` | Load new and changed documents. `--dry-run` only previews the chunks, `--rebuild` starts again |
| `node rag/verify_index.ts` | Check that the documents are loaded correctly |
| `node rag/evaluate.ts --judge` | Run all 70 test questions, with the LLM judge. Add `--retrieval-only` to test search only |
| `node rag/evaluate.ts --routes-only` | Test the guardrails and router only |
| `node scripts/inventory.ts` | List every document and flag problems |
| `bun run typecheck` | Check the TypeScript types |

To ask a follow-up, pass the earlier messages, oldest first:

```powershell
node rag/answer.ts "What about India?" --history "How many vacation days do I get in Germany?" --history "28 working days."
```

## Good to know

- The app only accepts connections from this computer. To share it, turn on sign-in, put it behind an HTTPS proxy and set `APP_URL` to its address.
- Chats and sign-ins are kept in memory, so restarting the app ends them. Changes to `access.yaml` also need a restart.
- Search uses `hybrid` mode unless you choose another with `--mode`.
- Hybrid scores can move slightly between runs, because Qdrant returns tied chunks in a varying order.
- Reranking (`--mode rerank`) downloads a model of about 90 MB on first use and works the CPU hard.
