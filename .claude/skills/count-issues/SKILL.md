---
name: count-issues
description: "Open-issue counts by label family (area, model, type, status), or for one family or label. Owner-invoked."
argument-hint: "[area|model|type|status|<label>]"
disable-model-invocation: true
---

# /count-issues — open issues by label

Run ONE command, the argument passed through:

```bash
bun run issues:count $ARGUMENTS
```

- no argument — every family: `area:*`, `model:*` (routing by area still
  applies to the unlabelled), type (`bug`, `enhancement`, `prd`, …), status (triage roles,
  `needs-triage`, `in-progress`, …); each family closes on the issues wearing
  none of its labels.
- a family (`area`, `model`, `type`, `status`) — that family alone.
- a label (`bug`, `area:game-bot`, or the shorthand `game-bot`, `opus`) —
  one number.

Show the output as a compact markdown table per family (label, count), the
open total on top. Exit 2 = unknown argument: say so with the families it
accepts. Nothing else: no analysis, no other command.
