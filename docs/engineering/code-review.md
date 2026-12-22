---
id: engineering-code-review
title: Code Review Guidelines
department: engineering
doc_type: guide
version: 3
status: current
effective_date: 2025-08-01
last_updated: 2025-07-24
owner: Engineering
access: all
region: global
---

# Code Review Guidelines

Every change to production code goes through a pull request and a review.

## Approvals needed

| Change | Approvals |
| --- | --- |
| Most changes | **1** approval from an engineer on the owning team |
| Infrastructure, authentication, billing or anything touching customer data | **2** approvals, one from a Senior Engineer or above |
| Changes to the security tooling or access control | 2 approvals, one from the Security team |

You can't approve your own pull request, and CI must pass before merging.

## For authors

- Keep pull requests **under 400 changed lines**. Split bigger work into a series of smaller PRs (we "ship small").
- Write a description: what changed, why, how you tested it, and how to roll it back.
- Add screenshots for UI changes.
- Self-review your diff before asking anyone else.

## For reviewers

- Give a first review within **1 business day**. If you can't, say so and suggest someone else.
- Label comments clearly: **blocking** (must change), **suggestion** (author decides), or **question**.
- Review the code, not the person. "This function is hard to follow" rather than "you wrote this badly".
- Approve once remaining comments are only suggestions.

## Merging

The author merges after approval. Merges go to the main branch and deploy automatically within about 20 minutes; see the Deployment Policy for windows and freezes.
