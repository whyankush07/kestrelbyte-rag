---
id: engineering-incident-management
title: Incident Management and Severity Levels
department: engineering
doc_type: policy
version: 4
status: current
effective_date: 2026-03-01
last_updated: 2026-02-18
owner: Engineering
access: all
region: global
---

# Incident Management and Severity Levels

An **incident** is any unplanned problem that hurts Pulse for customers. Incident severity (**SEV**) describes the impact on the whole service. It is different from a support ticket's **priority** (P1–P4), which describes one customer's request.

## Severity levels

| Severity | Meaning | Examples | Response |
| --- | --- | --- | --- |
| **SEV1** | Pulse is down or losing data for many customers | Ingestion stopped, dashboards unavailable for all customers, data loss | Page on-call immediately; status page update within **15 minutes**; updates every 30 minutes |
| **SEV2** | A major feature is broken or badly degraded for some customers | Alerts delayed by more than 10 minutes, one region slow | Page on-call; status page within **30 minutes** |
| **SEV3** | Minor problem with a workaround | One chart type broken, slow exports | Ticket for the owning team, fixed within 5 business days |

## Roles in a SEV1 or SEV2

- **Incident Commander (IC):** runs the response and makes decisions. The on-call engineer is IC until they hand over.
- **Communications lead:** updates the status page and the Support team. Usually the on-call Support Team Lead.
- **Subject experts:** engineers pulled in by the IC.

## How to declare an incident

Type `/incident declare` in Slack. It creates a channel, pages the on-call engineer and posts in **#incidents**. If in doubt, declare; downgrading is easy.

## After the incident

- A **postmortem** is required for every SEV1 and SEV2, written within **5 business days**.
- Postmortems are blameless: focus on systems and processes, not people.
- Follow-up actions get owners and due dates and are reviewed in the weekly engineering meeting.
