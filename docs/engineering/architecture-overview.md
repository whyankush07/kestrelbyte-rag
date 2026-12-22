---
id: engineering-architecture
title: Pulse Architecture Overview
department: engineering
doc_type: reference
version: 5
status: current
effective_date: 2026-11-18
last_updated: 2026-11-18
owner: Engineering
access: all
region: global
---

# Pulse Architecture Overview

How data flows through Kestrelbyte Pulse, from a customer's server to a dashboard.

## Main components

| Component | What it does |
| --- | --- |
| **Pulse Agent** | Runs on customer servers. Collects logs and metrics and sends them to us. Version 2 is current; legacy agent v1 is deprecated (see release notes 4.3). |
| **Ingest Gateway** | Receives data from agents over HTTPS, checks the customer's **ingest token**, and puts the data on the queue. |
| **Queue** | Buffers incoming data so short storage problems don't lose data. Holds up to 6 hours of data. |
| **Strata** | Our storage engine for logs and metrics, split by customer and by day. |
| **Query Service** | Runs searches and dashboard queries against Strata. |
| **Alert Engine** | Evaluates alert rules every 30 seconds and sends notifications (email, Slack, PagerDuty, webhooks). |
| **Web App** | The Pulse user interface and public API. |

## Data flow

Agent → Ingest Gateway → Queue → Strata → Query Service → Web App and Alert Engine.

## Regions

Customers choose a data region when they sign up: **EU (Frankfurt)** or **US (Virginia)**. Data never leaves its region. An India region is being evaluated for 2027.

## Retention

How long data is kept depends on the customer's plan (see Pricing). Data older than the retention period is deleted every night.

## Who owns what

- Ingest Gateway and Queue: Ingest team
- Strata and Query Service: Storage team
- Alert Engine: Alerting team
- Web App: Frontend team
- Pulse Agent: Integrations team
