---
id: product-release-4.3
title: Pulse 4.3 Release Notes
department: product
doc_type: release-notes
version: "4.3"
status: current
effective_date: 2026-11-18
last_updated: 2026-11-18
owner: Product Team
access: all
region: global
---

# Pulse 4.3 Release Notes

Released **18 November 2026**.

## New

- **Alert grouping.** Related alerts that fire within 5 minutes of each other are grouped into one notification, so an outage sends one message instead of fifty. On by default; turn it off per alert rule.
- **Pulse Agent v2.** Lower memory use (about 60% less), automatic retry with back-off, and OpenTelemetry-compatible metric names.

## Agent v2 metric name changes

Agent v2 uses standard metric names. Update dashboards and alert rules that use the old names:

| Old name (agent v1) | New name (agent v2) |
| --- | --- |
| `http.latency.ms` | `http.server.duration` |
| `cpu.percent` | `system.cpu.utilization` |
| `mem.used.bytes` | `system.memory.usage` |

## Deprecated

**Legacy agent v1** is deprecated. It will keep working until **31 March 2027**, when it reaches **end of support**. After that date, v1 agents will still send data, but we will no longer fix bugs in them or help with them in Support. Upgrade with:

```
sudo pulse-agent upgrade --to v2
```

## Fixed

- Rare duplicate alert notifications after a rule was edited.
