---
id: security-data-classification
title: Data Classification Policy
department: security
doc_type: policy
version: 2
status: current
effective_date: 2025-06-01
last_updated: 2025-05-22
owner: Security Team
access: all
region: global
---

# Data Classification Policy

All company information falls into one of four classes. When unsure, pick the higher class.

| Class | Meaning | Examples | Where it may live |
| --- | --- | --- | --- |
| **Public** | Anyone may see it | Website, public docs, published blog posts, press releases | Anywhere |
| **Internal** | Any team member may see it | This handbook, all-hands notes, the company roadmap | Google Workspace, Slack, approved tools |
| **Confidential** | Only the people who need it | Contracts, financial reports, unreleased product plans, leadership notes, support tickets | Approved tools, shared only with named people or groups |
| **Restricted** | Serious harm if leaked | Customer log data, credentials and API keys, salaries and compensation bands, health data, government ID numbers | Only in systems approved for Restricted data; never in Slack, email, AI tools or personal devices |

## Handling rules

- **Never share credentials** (passwords, API keys, ingest tokens) in Slack, email or tickets. Use the company password manager's sharing feature.
- **Customer log data** is Restricted. Support engineers may view it only inside Pulse's admin console, with the customer's permission recorded in the ticket.
- When sending Confidential documents outside the company, use a shared link with an expiry date, never an attachment.
- Delete Restricted data from your laptop as soon as you no longer need it.

## If something leaks

Report it immediately as a security incident (see Reporting Security Incidents).
