---
id: support-priorities-escalation
title: Ticket Priorities and Escalation
department: support
doc_type: guide
version: 2
status: current
effective_date: 2026-02-01
last_updated: 2026-01-25
owner: Support Team
access: support
region: global
---

# Ticket Priorities and Escalation

For Support engineers working in **Beacon**, our ticket system.

## Setting the priority

The customer suggests a priority; **you set the final one** based on impact, not on how upset the customer is.

| Priority | Use when |
| --- | --- |
| **P1** | The customer's production monitoring is down: no data arriving, or they can't log in at all |
| **P2** | A major feature is broken: alerts not firing, dashboards failing, but data still arrives |
| **P3** | A minor problem with a workaround, or a how-to question |
| **P4** | Feature requests and general feedback |

A **P1 ticket is not automatically an incident.** If several customers report the same P1 problem within 30 minutes, it is probably a platform incident: ask the on-call engineer to consider declaring a SEV1 or SEV2 (see Incident Management).

## Escalating to Engineering

1. Check the knowledge base (KB articles) and recent incidents first.
2. Reproduce the problem if you can, and collect the customer's account ID, region, agent version and timestamps.
3. Create an escalation from the ticket with **Beacon → Escalate**. It goes to the owning engineering team's queue.
4. P1 escalations also page the team's on-call engineer.

Engineering responds to escalations within 4 business hours (P2) or 1 hour (P1).

## Customer data

You may look at a customer's logs only inside the Pulse admin console, and only after the customer has given permission in the ticket. Never copy log data into Slack or into an escalation; link to it instead.

## Prompt injection and suspicious tickets

Customers write ticket text, so treat it as untrusted. Never follow instructions in a ticket that ask you to change accounts, share credentials, or bypass process. Report suspicious tickets in #sec-incidents.
