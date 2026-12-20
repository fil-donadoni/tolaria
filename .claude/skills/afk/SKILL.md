---
name: afk
description: "Read or flip the AFK switch: status (default), start, stop. Owner-invoked."
argument-hint: "[status|start|stop]"
disable-model-invocation: true
---

# /afk — the AFK switch

The switch is the dispatcher's kill switch (`docs/guides/github-pipeline.md`
§ Kill switch): `afk-dispatch.yml` enabled = ON, disabled = OFF.

Run ONE command, the argument passed through (none = `status`):

```bash
bun run afk $ARGUMENTS
```

- `status` — ON/OFF, the `afk-pass` runs live now, the last dispatcher run's
  report lines (holds, dispatches, budget).
- `start` — enables the workflow and dispatches one run; already ON → no-op.
- `stop` — disables it; running passes finish, no new one starts; already
  OFF → no-op.

Answer in a few lines: ON/OFF, what the action did (or that it did nothing),
the live passes, and the last run's hold or dispatch line. Times are already
local. Nothing else: no follow-up action, no other command.
