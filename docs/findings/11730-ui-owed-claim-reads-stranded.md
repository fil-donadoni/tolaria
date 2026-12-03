---
title: A claim whose PR wears ui-owed reads stranded, so the dispatcher re-fires it until the batch lands it
discoveredBy: 11730
status: draft
confidence: high
---

**What is wrong.** A pass whose diff owes `check:ui` hands its PR off with the
`ui-owed` label and no `ready-to-land` (issue #9122). `land:ready` refuses
`ui-owed` before it adds `pr-open` to the issue, so the issue still wears only
`in-progress`. Once the pass's run has ended, `classifyClaim` reads the claim as
`stranded`, and `afk-dispatch` re-fires the issue as a resume. Each resume finds
the PR already handed off and does nothing. The loop runs until
`check:ui:batch` walks the PR and runs `land:ready`.

**Evidence.** `scripts/lib/claim-verdict.ts` `landQueueByBranch` maps only
`land-failed` → `failed` and `ready-to-land` → `ready`, and `ui-owed` maps to
nothing. `classifyClaim` returns `pr-open` (holds no slot) only for
`landQueue === "ready"`. With the PR open and the run ended, it falls through
to `stranded`, which `picker.ts` turns into a `resume`. By contrast,
`scripts/lib/afk-pass.ts` `passOutcome` already counts `ui-owed` as
`handed-off`, so the pass and the dispatcher disagree. Seen on PR #11733:
issue #11730 was re-fired at least three times on 2026-12-03 after its
hand-off. Each re-fire cost a job slot and about two minutes.

**Fix shape.** Map `UI_OWED_LABEL` to `ready` in `landQueueByBranch` (or add a
third `LandQueueState`), keeping `land-failed` first. A single unit test in the
claim-verdict tests pins it. Adding `pr-open` to the issue by hand does NOT stop
the loop, because the verdict keys on the PR's labels, not the issue's.

**Why it may not deserve its own issue.** It is a small tooling fix with no
gameplay reach. It could also ride on whichever issue next touches
`claim-verdict.ts`.
