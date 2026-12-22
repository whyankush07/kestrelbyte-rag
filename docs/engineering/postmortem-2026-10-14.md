---
id: engineering-postmortem-2026-10-14
title: "Postmortem: Ingestion Outage, 14 October 2026"
department: engineering
doc_type: postmortem
version: 1
status: current
effective_date: 2026-10-20
last_updated: 2026-10-20
owner: Ingest Team
access: engineering
region: global
---

# Postmortem: Ingestion Outage, 14 October 2026

**Severity:** SEV1
**Duration:** 2 hours 47 minutes (09:12 to 11:59 CEST)
**Incident Commander:** Ananya Rao (Ingest team)
**Region affected:** EU (Frankfurt)

## Summary

A configuration change to the Ingest Gateway shortened how long ingest tokens were cached. Under normal morning load, the gateway sent far more token checks to the authentication database than it could handle. The database slowed down, token checks timed out, and the gateway rejected valid data with error **KB-4021** ("ingest token expired"). About **38%** of EU customers had no new data during the incident. The queue did not help, because data was rejected before it reached the queue.

## Timeline (CEST)

- **09:05** Config change deployed (passed review and staging; staging traffic was too low to show the problem).
- **09:12** Error rate alerts fire. On-call engineer paged.
- **09:27** SEV1 declared. Status page updated at 09:31.
- **10:40** Root cause found: token cache time-to-live set to 5 seconds instead of 5 minutes.
- **10:52** Config rolled back. Errors drop but the database is still overloaded.
- **11:59** Database recovered; ingestion normal.

## What went well

- Support had a customer macro ready within 20 minutes.
- Automatic rollback of the deploy pipeline worked, once triggered.

## What went wrong

- The staged rollout watched error rates on the web app, not on the gateway, so it did not roll back automatically.
- Customer agents kept retrying immediately, which added load. Agent v2 backs off; legacy agent v1 does not.

## Follow-up actions

| Action | Owner | Status |
| --- | --- | --- |
| Add gateway error rate to deploy rollback checks | Ingest team | Done |
| Load test config changes in staging with production-like traffic | Ingest team | In progress, due 15 Jan 2027 |
| Deprecate legacy agent v1 | Integrations team | Announced in Pulse 4.3 |
| Customer credits for affected monthly customers (25%, per refund policy) | Support | Done |
