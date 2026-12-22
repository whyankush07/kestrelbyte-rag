---
id: support-kb-4021
title: "KB-4021: Ingest token expired"
department: support
doc_type: kb
version: 2
status: current
effective_date: 2026-10-21
last_updated: 2026-10-21
owner: Support Team
access: all
region: global
---

# KB-4021: Ingest token expired

## Symptom

The Pulse Agent log shows:

```
ERROR KB-4021 ingest token expired or revoked (status 401)
```

New data stops appearing in Pulse for the affected hosts.

## Cause

The agent is using an ingest token that has expired, was revoked, or was rotated in the Pulse settings without updating the agent. Ingest tokens expire after **365 days** by default.

In rare cases the error appears during a platform incident even though the token is valid. Check the status page first.

## Fix

1. In Pulse, go to **Settings → Ingest tokens** and check the token's status and expiry date.
2. If it expired or was revoked, create a new token.
3. Update the token in the agent configuration file (`/etc/pulse-agent/agent.yaml`, key `ingest_token`) and restart the agent:
   `sudo systemctl restart pulse-agent`
4. Data should appear within 2 minutes.

## Prevent it

Set a token expiry reminder in **Settings → Notifications**. Pulse emails the account admins 30 and 7 days before a token expires.
