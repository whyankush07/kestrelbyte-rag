---
id: engineering-deployment
title: Deployment Policy
department: engineering
doc_type: policy
version: 2
status: current
effective_date: 2025-08-01
last_updated: 2025-07-24
owner: Engineering
access: all
region: global
---

# Deployment Policy

## How deployment works

Merging to the main branch deploys automatically. The pipeline runs tests, deploys to **staging**, runs smoke tests, then rolls out to production in stages: **5%** of traffic, then **50%**, then **100%**, about 20 minutes in total. If error rates rise at any stage, it rolls back automatically.

## When you may deploy

| Time | Rule |
| --- | --- |
| Monday to Thursday | Deploy any time |
| Friday | Until **14:00** local time; after that only hotfixes |
| Weekends and public holidays | Hotfixes only |
| Deployment freeze | Hotfixes for SEV1 or SEV2 incidents only, with CTO or on-call engineering manager approval |

The yearly **end-of-year freeze** usually runs from **20 December to 2 January**. Exact dates are announced at the December all-hands.

## Hotfixes

A hotfix fixes an active incident or a security vulnerability. Label the pull request `hotfix`; it still needs one approval, but reviewers drop other work to review it.

## Feature flags

Ship unfinished features behind a feature flag, switched off. Turn them on for internal users first, then a few customers, then everyone. Remove the flag within 30 days of full rollout.

## Rolling back

Anyone on the owning team can roll back with `/deploy rollback <service>` in Slack. Roll back first, investigate second.
