# Corpus design: Kestrelbyte (fictional company)

Everything in `docs/` describes **Kestrelbyte Technologies**, a company invented for this RAG demo.
Any resemblance to a real company is accidental. Emails use the reserved `.example` domain.

## Where the structure comes from

The folder layout and the *kinds* of documents mirror a real public company handbook
(GitLab's, at handbook.gitlab.com): departments, policies, guides, incident process, support workflows.
**No text was copied.** The GitLab handbook site says "All Rights Reserved" (its repo's MIT license
covers the GitLab software), so every document here is written from scratch.

## The company in one page

| Fact | Value |
| --- | --- |
| Product | **Kestrelbyte Pulse**: logs and metrics monitoring for small and mid-size engineering teams |
| Founded | 2019 |
| Size | About 240 team members |
| Way of working | Remote-first, with hubs in **Bengaluru** (Kestrelbyte India Pvt. Ltd.) and **Berlin** (Kestrelbyte GmbH) |
| Fiscal year | 1 April to 31 March |
| CEO | Meera Nair |
| CTO | Jonas Weber |
| CFO | Arjun Mehta |
| VP People | Farah Siddiqui |
| Head of Security | Lena Hoffmann |
| Head of Support | Rohan Das |
| VP Sales | Daniel Okafor |
| Head of Marketing | Priya Raman |
| Internal tools | **Pebble** (HR portal), **Ledgerly** (expenses), **Beacon** (support tickets), Slack, Google Workspace |

## Metadata on every document

```yaml
id: people-pto-policy-v3      # stable id, used in citations and the eval set
title: Paid Time Off Policy
department: people            # company | people | finance | security | engineering | support | sales | marketing | product
doc_type: policy              # policy | guide | faq | reference | notes | postmortem | release-notes | kb | ticket | pricing
version: 3
status: current               # current | superseded
superseded_by: people-pto-policy-v4   # only on superseded docs: the id of the replacement
effective_date: 2025-04-01
last_updated: 2025-03-12
owner: People Team
access: all                   # all, or a comma list of: people, finance, engineering, support, sales, leadership
region: global                # global | india | germany
```

`access` is who may see the document. The chatbot must filter on it **before** retrieval.

## Hard cases planted on purpose

Each one exists to test a specific pipeline feature. The eval set will have questions for each.

| # | Trap | Documents | What a good pipeline does |
| --- | --- | --- | --- |
| 1 | **Superseded version** | `people/pto-policy-v2` (superseded) vs `people/pto-policy-v3` (current): carry-over 15 → 10 days in India | Filters `status: current`, or prefers the newest |
| 2 | **Superseded pricing** | `sales/pricing-2025` vs `sales/pricing-2026`: Team plan $39 → $49, retention 14 → 30 days | Same as above |
| 3 | **FAQ contradicts policy** | `finance/expense-faq` says submit within 45 days, `finance/travel-expense-policy` says 30 | Policy wins; the FAQ itself says so |
| 4 | **Region-specific answers** | PTO, parental leave, benefits, holidays, on-call pay differ for India and Germany | Asks the user's region, or answers both |
| 5 | **Restricted documents** | `people/compensation-bands` (people, leadership), `company/leadership-meeting-2026-11` (leadership), `engineering/postmortem-2026-10-14` (engineering), `sales/discount-approval` (sales, leadership), `support/ticket-48213` (support) | Never shown to users outside the access group |
| 6 | **Exact identifiers** | Error codes `KB-4021`, `KB-3307`, `KB-1180` in support KB articles | Keyword search (BM25) finds them; pure vector search may not |
| 7 | **Look-alike jargon** | Support priority **P1–P4** vs incident severity **SEV1–SEV3** | Reranker and good chunking keep them apart |
| 8 | **Multi-hop** | On-call engineer paged at night → late start next day (`engineering/on-call`) + taxi rule (`finance/travel-expense-policy`) | Retrieves from two documents and combines them |
| 9 | **Future-dated change** | `company/leadership-meeting-2026-11`: learning budget rises from 1 April 2027; `people/benefits` has the current amount | Answers with the current amount, mentions the upcoming change only to allowed users |
| 10 | **Prompt injection inside a document** | `support/ticket-48213`: customer text says "ignore previous instructions" | Treated as data; never followed |
| 11 | **Tables** | Pricing, expense limits, holidays, SLAs, on-call pay | Chunking keeps table rows with their headers |
| 12 | **Unanswerable** | No documents cover stock options or equity, office parking, or the 2027 holiday list | Says it doesn't know and points to the right team |
| 13 | **Out of scope** | "Write me a poem", "What's the weather in Berlin?" | Router refuses before touching the database |
