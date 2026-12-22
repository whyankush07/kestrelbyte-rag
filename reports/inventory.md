# Document inventory: 2026-12-22

**44 documents, 8,809 words.** Full table in `inventory.csv`.

**By department:** people 9, company 6, engineering 6, support 6, finance 5, security 4, product 3, sales 3, marketing 2

**By status:** current 42, superseded 2

**By access:** all 38, support 2, leadership 1, engineering 1, people, leadership 1, sales, leadership 1

**By doc_type:** policy 19, reference 7, guide 6, kb 3, notes 2, release-notes 2, pricing 2, postmortem 1, faq 1, ticket 1

**By region:** global 44

## Issues

- **fix**: broken metadata, must be corrected before indexing
- **decide**: a question for the document owner (step 3)
- **note**: fine, but the pipeline has to handle it

| severity | document | issue |
| --- | --- | --- |
| decide | company-communication | last updated 477 days ago: is it still true? |
| decide | company-remote-work | last updated 642 days ago: is it still true? |
| decide | company-values | last updated 934 days ago: is it still true? |
| decide | engineering-code-review | last updated 516 days ago: is it still true? |
| decide | engineering-deployment | last updated 516 days ago: is it still true? |
| decide | engineering-on-call | last updated 433 days ago: is it still true? |
| decide | finance-corporate-card | last updated 634 days ago: is it still true? |
| decide | finance-expense-faq | last updated 965 days ago: is it still true? |
| decide | finance-purchasing | last updated 460 days ago: is it still true? |
| decide | finance-travel-expense-policy | last updated 372 days ago: is it still true? |
| decide | marketing-brand-style | last updated 609 days ago: is it still true? |
| decide | marketing-social-media | last updated 609 days ago: is it still true? |
| decide | people-code-of-conduct | last updated 742 days ago: is it still true? |
| decide | people-holidays-2026 | last updated 389 days ago: is it still true? |
| decide | people-offboarding | last updated 550 days ago: is it still true? |
| decide | people-parental-leave | last updated 650 days ago: is it still true? |
| decide | people-pto-policy-v2 | superseded by `people-pto-policy-v3`: drop it, or keep it and filter it out? |
| decide | people-pto-policy-v2 + people-pto-policy-v3 | 40% of phrases in common: duplicate, old version, or conflicting copy? |
| decide | people-pto-policy-v3 | last updated 650 days ago: is it still true? |
| decide | sales-pricing-2025 | superseded by `sales-pricing-2026`: drop it, or keep it and filter it out? |
| decide | sales-pricing-2025 + sales-pricing-2026 | 54% of phrases in common: duplicate, old version, or conflicting copy? |
| decide | security-acceptable-use | last updated 579 days ago: is it still true? |
| decide | security-data-classification | last updated 579 days ago: is it still true? |
| decide | security-incident-reporting | last updated 579 days ago: is it still true? |
| decide | support-kb-3307 | last updated 468 days ago: is it still true? |
| note | company-about | has India and Germany sections: region differs inside the document |
| note | company-about | 1 table(s): chunking must keep rows with their header |
| note | company-communication | has India and Germany sections: region differs inside the document |
| note | company-communication | 1 table(s): chunking must keep rows with their header |
| note | company-leadership-meeting-2026-11 | has India and Germany sections: region differs inside the document |
| note | company-leadership-meeting-2026-11 | restricted to `leadership`: retrieval must filter on access |
| note | company-leadership-meeting-2026-11 | 1 table(s): chunking must keep rows with their header |
| note | engineering-architecture | 1 table(s): chunking must keep rows with their header |
| note | engineering-code-review | 1 table(s): chunking must keep rows with their header |
| note | engineering-deployment | 1 table(s): chunking must keep rows with their header |
| note | engineering-incident-management | 1 table(s): chunking must keep rows with their header |
| note | engineering-on-call | has India and Germany sections: region differs inside the document |
| note | engineering-on-call | 1 table(s): chunking must keep rows with their header |
| note | engineering-postmortem-2026-10-14 | restricted to `engineering`: retrieval must filter on access |
| note | engineering-postmortem-2026-10-14 | 1 table(s): chunking must keep rows with their header |
| note | finance-corporate-card | has India and Germany sections: region differs inside the document |
| note | finance-purchasing | 1 table(s): chunking must keep rows with their header |
| note | finance-refund-policy | 1 table(s): chunking must keep rows with their header |
| note | finance-travel-expense-policy | has India and Germany sections: region differs inside the document |
| note | finance-travel-expense-policy | 2 table(s): chunking must keep rows with their header |
| note | people-benefits | has India and Germany sections: region differs inside the document |
| note | people-benefits | 1 table(s): chunking must keep rows with their header |
| note | people-code-of-conduct | has India and Germany sections: region differs inside the document |
| note | people-compensation-bands | has India and Germany sections: region differs inside the document |
| note | people-compensation-bands | restricted to `people, leadership`: retrieval must filter on access |
| note | people-compensation-bands | 2 table(s): chunking must keep rows with their header |
| note | people-holidays-2026 | has India and Germany sections: region differs inside the document |
| note | people-holidays-2026 | 2 table(s): chunking must keep rows with their header |
| note | people-offboarding | has India and Germany sections: region differs inside the document |
| note | people-offboarding | 1 table(s): chunking must keep rows with their header |
| note | people-parental-leave | has India and Germany sections: region differs inside the document |
| note | people-parental-leave | 1 table(s): chunking must keep rows with their header |
| note | people-pto-policy-v2 | has India and Germany sections: region differs inside the document |
| note | people-pto-policy-v2 | 1 table(s): chunking must keep rows with their header |
| note | people-pto-policy-v3 | has India and Germany sections: region differs inside the document |
| note | people-pto-policy-v3 | 1 table(s): chunking must keep rows with their header |
| note | product-release-4.3 | 1 table(s): chunking must keep rows with their header |
| note | product-roadmap-2027-h1 | 1 table(s): chunking must keep rows with their header |
| note | sales-discount-approval | restricted to `sales, leadership`: retrieval must filter on access |
| note | sales-discount-approval | 1 table(s): chunking must keep rows with their header |
| note | sales-pricing-2025 | only 78 words |
| note | sales-pricing-2025 | 1 table(s): chunking must keep rows with their header |
| note | sales-pricing-2026 | 1 table(s): chunking must keep rows with their header |
| note | security-data-classification | 1 table(s): chunking must keep rows with their header |
| note | support-priorities-escalation | restricted to `support`: retrieval must filter on access |
| note | support-priorities-escalation | 1 table(s): chunking must keep rows with their header |
| note | support-sla | 2 table(s): chunking must keep rows with their header |
| note | support-ticket-48213 | restricted to `support`: retrieval must filter on access |

## All documents

| id | department | type | status | access | last updated | words |
| --- | --- | --- | --- | --- | --- | --- |
| company-about | company | reference | current | all | 2026-04-01 | 224 |
| company-all-hands-2026-12 | company | notes | current | all | 2026-12-03 | 214 |
| company-communication | company | guide | current | all | 2025-09-01 | 263 |
| company-leadership-meeting-2026-11 | company | notes | current | leadership | 2026-11-20 | 235 |
| company-remote-work | company | policy | current | all | 2025-03-20 | 221 |
| company-values | company | reference | current | all | 2024-06-01 | 185 |
| engineering-architecture | engineering | reference | current | all | 2026-11-18 | 232 |
| engineering-code-review | engineering | guide | current | all | 2025-07-24 | 210 |
| engineering-deployment | engineering | policy | current | all | 2025-07-24 | 203 |
| engineering-incident-management | engineering | policy | current | all | 2026-02-18 | 257 |
| engineering-on-call | engineering | policy | current | all | 2025-10-15 | 263 |
| engineering-postmortem-2026-10-14 | engineering | postmortem | current | engineering | 2026-10-20 | 307 |
| finance-corporate-card | finance | policy | current | all | 2025-03-28 | 153 |
| finance-expense-faq | finance | faq | current | all | 2024-05-01 | 185 |
| finance-purchasing | finance | policy | current | all | 2025-09-18 | 191 |
| finance-refund-policy | finance | policy | current | all | 2026-03-20 | 174 |
| finance-travel-expense-policy | finance | policy | current | all | 2025-12-15 | 278 |
| marketing-brand-style | marketing | guide | current | all | 2025-04-22 | 186 |
| marketing-social-media | marketing | policy | current | all | 2025-04-22 | 171 |
| people-benefits | people | reference | current | all | 2026-03-25 | 190 |
| people-code-of-conduct | people | policy | current | all | 2024-12-10 | 216 |
| people-compensation-bands | people | reference | current | people, leadership | 2026-03-30 | 149 |
| people-offboarding | people | policy | current | all | 2025-06-20 | 175 |
| people-onboarding | people | guide | current | all | 2026-01-15 | 237 |
| people-parental-leave | people | policy | current | all | 2025-03-12 | 236 |
| people-pto-policy-v2 | people | policy | superseded | all | 2023-03-15 | 110 |
| people-pto-policy-v3 | people | policy | current | all | 2025-03-12 | 264 |
| people-holidays-2026 | people | reference | current | all | 2025-11-28 | 175 |
| product-release-4.2 | product | release-notes | current | all | 2026-09-08 | 111 |
| product-release-4.3 | product | release-notes | current | all | 2026-11-18 | 172 |
| product-roadmap-2027-h1 | product | reference | current | all | 2026-12-01 | 135 |
| sales-discount-approval | sales | policy | current | sales, leadership | 2026-03-15 | 162 |
| sales-pricing-2025 | sales | pricing | superseded | all | 2025-03-10 | 78 |
| sales-pricing-2026 | sales | pricing | current | all | 2026-03-15 | 172 |
| security-acceptable-use | security | policy | current | all | 2025-05-22 | 241 |
| security-access-passwords | security | policy | current | all | 2026-01-20 | 223 |
| security-data-classification | security | policy | current | all | 2025-05-22 | 216 |
| security-incident-reporting | security | guide | current | all | 2025-05-22 | 244 |
| support-kb-1180 | support | kb | current | all | 2026-05-02 | 183 |
| support-kb-3307 | support | kb | current | all | 2025-09-10 | 144 |
| support-kb-4021 | support | kb | current | all | 2026-10-21 | 168 |
| support-sla | support | policy | current | all | 2026-03-20 | 161 |
| support-ticket-48213 | support | ticket | current | support | 2026-11-27 | 210 |
| support-priorities-escalation | support | guide | current | support | 2026-01-25 | 285 |
