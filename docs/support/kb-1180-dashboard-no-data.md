---
id: support-kb-1180
title: "KB-1180: Dashboard shows \"No data\""
department: support
doc_type: kb
version: 3
status: current
effective_date: 2026-05-02
last_updated: 2026-05-02
owner: Support Team
access: all
region: global
---

# KB-1180: Dashboard shows "No data"

## Symptom

A dashboard panel shows **"No data"** with the code **KB-1180**, but the customer expects data.

## Checklist

Work through these in order; most cases are solved by the first three.

1. **Time range.** Is the dashboard set to a range where data exists? The default is the last 1 hour.
2. **Retention.** Is the time range older than the plan's retention period? Starter keeps 7 days, Team 30 days, Enterprise 400 days (see Pricing). Older data is deleted and cannot be restored.
3. **Filters.** Check dashboard variables and filters, for example an environment filter set to `staging` instead of `production`.
4. **Is data arriving at all?** Open **Explore** and search the last 15 minutes. If nothing arrives, the problem is the agent: check the agent log for KB-4021 (token) or KB-3307 (clock skew).
5. **Metric name changed.** After upgrading the agent to v2, some metric names changed. See the migration guide in release notes 4.3.

## Still stuck?

Escalate to the Frontend team with the dashboard URL, the panel name and a screenshot.
