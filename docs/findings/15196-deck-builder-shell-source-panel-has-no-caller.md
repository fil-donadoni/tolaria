---
title: DeckBuilderShell still carries the source panel and its dock, which nothing supplies any more
discoveredBy: 15196
status: draft
confidence: high
---

**What is wrong.** The Constructed editor left `DeckBuilderShell` (ADR 0193). It
was the only caller that passed a `sourcePanel`, so the shell's source branch,
the dock and its resize logic are unreachable, and so is a drag payload of
`kind: "result"`.

**Evidence.** `src/components/deckbuilder/deck-builder-shell.tsx` (`sourcePanel`),
`src/components/deckbuilder/deck-source-dock.tsx`, `useDeckSourceDock`, and the
`"result"` rows of `src/components/deckbuilder/deckZoneDrag.ts`. The only
renderer left is `pool-deck-builder-form.tsx`, which passes none.

**Why it may not deserve its own issue.** Dead code, no behaviour. Issue #15196
left it because it asks for the Limited builder's tests to pass unchanged, and
several of them drive the shell with a source panel. It is one deletion for
whoever next touches the shell.
