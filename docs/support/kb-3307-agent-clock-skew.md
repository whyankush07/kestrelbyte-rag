---
id: support-kb-3307
title: "KB-3307: Agent clock skew"
department: support
doc_type: kb
version: 1
status: current
effective_date: 2025-09-10
last_updated: 2025-09-10
owner: Support Team
access: all
region: global
---

# KB-3307: Agent clock skew

## Symptom

The agent log shows:

```
WARN KB-3307 clock skew detected: host time differs from server time by 412s
```

Data arrives, but it shows up at the wrong time in charts, or alerts fire late.

## Cause

The server's system clock is wrong. Pulse uses the timestamp from the host, so a clock that is off by more than **60 seconds** puts data in the wrong place. Above **15 minutes** of skew, Pulse rejects the data entirely.

## Fix

1. Check the time on the host: `timedatectl status`
2. Turn on time synchronisation: `sudo timedatectl set-ntp true`
3. For containers, fix the clock on the host machine, not inside the container.
4. The warning disappears within a few minutes once the clock is correct.

## Note

Data that was rejected because of skew larger than 15 minutes cannot be recovered.
